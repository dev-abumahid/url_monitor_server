import type { CheckErrorType, CheckStatus } from '@prisma/client';
import { STATUS_CODES } from 'node:http';
import type { TCheckFailure, TRawCheckResult } from './monitoring.checker.js';

export const MAX_ERROR_MESSAGE_LENGTH = 500;

export type TCheckOutcome = {
  status: CheckStatus;
  errorType: CheckErrorType | null;
  errorMessage: string | null;
};

const DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'EAI_NODATA', 'EAI_FAIL']);
const CONNECTION_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ECONNABORTED']);
const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT']);
const TLS_CODES = new Set([
  'EPROTO',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'CERT_UNTRUSTED',
  'CERT_REJECTED',
  'HOSTNAME_MISMATCH',
]);

/** Error codes can be wrapped (`error.cause`, `AggregateError.errors`); collect all of them. */
export const collectErrorCodes = (error: unknown, depth = 0): string[] => {
  if (!error || typeof error !== 'object' || depth > 5) return [];
  const { code, cause, errors } = error as { code?: unknown; cause?: unknown; errors?: unknown };

  return [
    ...(typeof code === 'string' ? [code] : []),
    ...collectErrorCodes(cause, depth + 1),
    ...(Array.isArray(errors)
      ? errors.flatMap((inner) => collectErrorCodes(inner, depth + 1))
      : []),
  ];
};

const isTlsCode = (code: string) =>
  TLS_CODES.has(code) || code.startsWith('ERR_TLS_') || code.startsWith('ERR_SSL_');

/** Single line, bounded length. Built only from known phrases and error codes. */
export const safeMessage = (message: string): string => {
  const flat = message.replace(/\s+/g, ' ').trim();
  return flat.length > MAX_ERROR_MESSAGE_LENGTH
    ? `${flat.slice(0, MAX_ERROR_MESSAGE_LENGTH - 1)}…`
    : flat;
};

const formatSeconds = (ms: number) => {
  const seconds = ms / 1000;
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
};

const describeStatus = (statusCode: number) => {
  const text = STATUS_CODES[statusCode];
  return text ? `${statusCode} ${text}` : String(statusCode);
};

const classifyNetworkError = (error: unknown, timeoutMs: number): Omit<TCheckOutcome, 'status'> => {
  const codes = collectErrorCodes(error);
  const code = codes[0];
  const suffix = code ? ` (${code})` : '';

  if (codes.some((item) => DNS_CODES.has(item))) {
    return { errorType: 'DNS', errorMessage: `Host name could not be resolved${suffix}` };
  }
  if (codes.some((item) => CONNECTION_CODES.has(item))) {
    return {
      errorType: 'CONNECTION_REFUSED',
      errorMessage: `Connection was refused or reset${suffix}`,
    };
  }
  if (codes.some((item) => TIMEOUT_CODES.has(item))) {
    return { errorType: 'TIMEOUT', errorMessage: `No response within ${formatSeconds(timeoutMs)}` };
  }
  if (codes.some(isTlsCode)) {
    return { errorType: 'TLS', errorMessage: `TLS or certificate error${suffix}` };
  }
  return { errorType: 'UNKNOWN', errorMessage: `Request failed${suffix}` };
};

const classifyFailure = (
  failure: TCheckFailure,
  timeoutMs: number,
): Omit<TCheckOutcome, 'status'> => {
  switch (failure.kind) {
    case 'TIMEOUT':
      return {
        errorType: 'TIMEOUT',
        errorMessage: `No response within ${formatSeconds(timeoutMs)}`,
      };
    case 'DNS':
      return { errorType: 'DNS', errorMessage: 'Host name could not be resolved' };
    case 'BLOCKED':
      // Never reveals which address the host resolved to.
      return { errorType: 'BLOCKED_TARGET', errorMessage: 'Target address is not allowed' };
    case 'TOO_MANY_REDIRECTS':
      return {
        errorType: 'UNKNOWN',
        errorMessage: `Too many redirects (more than ${failure.maxRedirects})`,
      };
    case 'INVALID_REDIRECT':
      return { errorType: 'UNKNOWN', errorMessage: 'Redirect location is not a valid URL' };
    case 'NETWORK':
      return classifyNetworkError(failure.error, timeoutMs);
  }
};

export type TBodyRule = { field: string; value: string };

const MAX_REPORTED_VALUE = 100;

/** Reads `a.b.c` from parsed JSON. Only own properties; arrays accept numeric keys. */
const readPath = (data: unknown, path: string): { found: boolean; value: unknown } => {
  let current: unknown = data;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key)) {
      return { found: false, value: undefined };
    }
    current = (current as Record<string, unknown>)[key];
  }
  return { found: true, value: current };
};

const asText = (value: unknown): string =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));

const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/**
 * Body validation (requirement §6.2): the value at the dot path must equal the
 * expected value as text. The body is untrusted data: it is only parsed as
 * JSON, never evaluated, and at most 100 characters of it reach the message.
 */
export const checkBodyRule = (
  body: Buffer | null,
  truncated: boolean,
  rule: TBodyRule,
): Omit<TCheckOutcome, 'status'> | null => {
  if (truncated) return { errorType: 'BODY_MISMATCH', errorMessage: 'Response body too large' };

  let parsed: unknown;
  try {
    parsed = JSON.parse((body ?? Buffer.alloc(0)).toString('utf8'));
  } catch {
    return { errorType: 'BODY_MISMATCH', errorMessage: 'Response is not valid JSON' };
  }

  const { found, value } = readPath(parsed, rule.field);
  if (!found) {
    return {
      errorType: 'BODY_MISMATCH',
      errorMessage: `Expected ${rule.field} = ${rule.value}, but the field is missing`,
    };
  }

  const received = asText(value);
  if (received === rule.value) return null;
  return {
    errorType: 'BODY_MISMATCH',
    errorMessage: `Expected ${rule.field} = ${rule.value}, got ${truncate(received, MAX_REPORTED_VALUE)}`,
  };
};

/**
 * UP only when the expected status code came back without any error and, when
 * a body rule is set, the body matches it. Every failure gets a machine
 * readable type and a short safe message.
 */
export const classifyResult = (
  result: TRawCheckResult,
  {
    expectedStatusCode,
    timeoutMs,
    bodyRule = null,
  }: { expectedStatusCode: number; timeoutMs: number; bodyRule?: TBodyRule | null },
): TCheckOutcome => {
  if (result.error) {
    const { errorType, errorMessage } = classifyFailure(result.error, timeoutMs);
    return { status: 'DOWN', errorType, errorMessage: safeMessage(errorMessage ?? '') };
  }

  if (result.statusCode === expectedStatusCode) {
    const mismatch = bodyRule ? checkBodyRule(result.body, result.bodyTruncated, bodyRule) : null;
    if (mismatch) {
      return {
        status: 'DOWN',
        errorType: mismatch.errorType,
        errorMessage: safeMessage(mismatch.errorMessage ?? ''),
      };
    }
    return { status: 'UP', errorType: null, errorMessage: null };
  }

  const received = result.statusCode === null ? 'no status' : describeStatus(result.statusCode);
  return {
    status: 'DOWN',
    errorType: 'UNEXPECTED_STATUS',
    errorMessage: safeMessage(`Expected ${expectedStatusCode}, received ${received}`),
  };
};

/**
 * Live URL (D-4): a plain GET that is UP when the final response after
 * redirects is 2xx or 3xx. No body check.
 */
export const classifyLiveResult = (result: TRawCheckResult, timeoutMs: number): TCheckOutcome => {
  if (result.error) return classifyResult(result, { expectedStatusCode: 0, timeoutMs });

  const code = result.statusCode ?? 0;
  if (code >= 200 && code < 400) return { status: 'UP', errorType: null, errorMessage: null };

  return {
    status: 'DOWN',
    errorType: 'UNEXPECTED_STATUS',
    errorMessage: safeMessage(`Expected 2xx or 3xx, received ${describeStatus(code)}`),
  };
};
