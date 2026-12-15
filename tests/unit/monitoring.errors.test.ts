import { describe, expect, it } from 'vitest';
import type { TRawCheckResult } from '../../src/app/modules/monitoring/monitoring.checker.js';
import {
  classifyResult,
  collectErrorCodes,
  MAX_ERROR_MESSAGE_LENGTH,
  safeMessage,
} from '../../src/app/modules/monitoring/monitoring.errors.js';

const options = { expectedStatusCode: 200, timeoutMs: 10000 };

const raw = (partial: Partial<TRawCheckResult>): TRawCheckResult => ({
  statusCode: null,
  responseTimeMs: null,
  body: null,
  redirects: 0,
  error: null,
  ...partial,
});

const networkError = (code: string, wrap = false) => {
  const inner = Object.assign(new Error(`connect ${code} 10.1.2.3:443\n    at stack`), { code });
  return raw({
    error: { kind: 'NETWORK', error: wrap ? new Error('fetch failed', { cause: inner }) : inner },
  });
};

describe('classifyResult', () => {
  it('is UP when the expected status came back', () => {
    expect(classifyResult(raw({ statusCode: 200, responseTimeMs: 12 }), options)).toEqual({
      status: 'UP',
      errorType: null,
      errorMessage: null,
    });
  });

  it('honours a non-200 expected status', () => {
    expect(
      classifyResult(raw({ statusCode: 204 }), { ...options, expectedStatusCode: 204 }).status,
    ).toBe('UP');
  });

  it.each([
    [500, 'Expected 200, received 500 Internal Server Error'],
    [404, 'Expected 200, received 404 Not Found'],
    [302, 'Expected 200, received 302 Found'],
    [299, 'Expected 200, received 299'],
  ])('reports %i as UNEXPECTED_STATUS', (statusCode, message) => {
    expect(classifyResult(raw({ statusCode }), options)).toEqual({
      status: 'DOWN',
      errorType: 'UNEXPECTED_STATUS',
      errorMessage: message,
    });
  });

  it('reports a timeout with the configured budget', () => {
    expect(classifyResult(raw({ error: { kind: 'TIMEOUT' } }), options)).toEqual({
      status: 'DOWN',
      errorType: 'TIMEOUT',
      errorMessage: 'No response within 10 s',
    });
    expect(
      classifyResult(raw({ error: { kind: 'TIMEOUT' } }), { ...options, timeoutMs: 2500 })
        .errorMessage,
    ).toBe('No response within 2.5 s');
  });

  it('reports a DNS failure from the SSRF resolver', () => {
    expect(classifyResult(raw({ error: { kind: 'DNS' } }), options)).toMatchObject({
      errorType: 'DNS',
      errorMessage: 'Host name could not be resolved',
    });
  });

  it('reports a blocked target without revealing any address', () => {
    const outcome = classifyResult(
      raw({ error: { kind: 'BLOCKED', reason: 'BLOCKED_ADDRESS' } }),
      options,
    );

    expect(outcome).toEqual({
      status: 'DOWN',
      errorType: 'BLOCKED_TARGET',
      errorMessage: 'Target address is not allowed',
    });
  });

  it('reports too many redirects as UNKNOWN with a clear message', () => {
    expect(
      classifyResult(raw({ error: { kind: 'TOO_MANY_REDIRECTS', maxRedirects: 3 } }), options),
    ).toMatchObject({ errorType: 'UNKNOWN', errorMessage: 'Too many redirects (more than 3)' });
  });

  it('reports an invalid redirect location as UNKNOWN', () => {
    expect(classifyResult(raw({ error: { kind: 'INVALID_REDIRECT' } }), options)).toMatchObject({
      errorType: 'UNKNOWN',
    });
  });

  it.each([
    ['ENOTFOUND', 'DNS', 'Host name could not be resolved (ENOTFOUND)'],
    ['EAI_AGAIN', 'DNS', 'Host name could not be resolved (EAI_AGAIN)'],
    ['ECONNREFUSED', 'CONNECTION_REFUSED', 'Connection was refused or reset (ECONNREFUSED)'],
    ['ECONNRESET', 'CONNECTION_REFUSED', 'Connection was refused or reset (ECONNRESET)'],
    ['ETIMEDOUT', 'TIMEOUT', 'No response within 10 s'],
    ['CERT_HAS_EXPIRED', 'TLS', 'TLS or certificate error (CERT_HAS_EXPIRED)'],
    [
      'DEPTH_ZERO_SELF_SIGNED_CERT',
      'TLS',
      'TLS or certificate error (DEPTH_ZERO_SELF_SIGNED_CERT)',
    ],
    [
      'ERR_TLS_CERT_ALTNAME_INVALID',
      'TLS',
      'TLS or certificate error (ERR_TLS_CERT_ALTNAME_INVALID)',
    ],
    [
      'ERR_SSL_WRONG_VERSION_NUMBER',
      'TLS',
      'TLS or certificate error (ERR_SSL_WRONG_VERSION_NUMBER)',
    ],
    ['EHOSTUNREACH', 'UNKNOWN', 'Request failed (EHOSTUNREACH)'],
  ])('maps %s to %s', (code, errorType, message) => {
    expect(classifyResult(networkError(code), options)).toEqual({
      status: 'DOWN',
      errorType,
      errorMessage: message,
    });
  });

  it('finds codes nested in the cause chain', () => {
    expect(classifyResult(networkError('ECONNREFUSED', true), options).errorType).toBe(
      'CONNECTION_REFUSED',
    );
  });

  it('maps an error without a code to UNKNOWN', () => {
    expect(
      classifyResult(
        raw({ error: { kind: 'NETWORK', error: new Error('boom at 10.0.0.1') } }),
        options,
      ),
    ).toEqual({ status: 'DOWN', errorType: 'UNKNOWN', errorMessage: 'Request failed' });
  });

  it('never leaks the raw error text, stack or address', () => {
    const { errorMessage } = classifyResult(networkError('ECONNREFUSED'), options);

    expect(errorMessage).not.toContain('10.1.2.3');
    expect(errorMessage).not.toContain('at stack');
    expect(errorMessage).not.toContain('\n');
  });
});

describe('collectErrorCodes', () => {
  it('walks causes and aggregate errors', () => {
    const error = new Error('outer', {
      cause: new AggregateError([
        Object.assign(new Error('a'), { code: 'ECONNREFUSED' }),
        Object.assign(new Error('b'), { code: 'ETIMEDOUT' }),
      ]),
    });

    expect(collectErrorCodes(error)).toEqual(['ECONNREFUSED', 'ETIMEDOUT']);
  });

  it('ignores values that are not errors', () => {
    expect(collectErrorCodes(null)).toEqual([]);
    expect(collectErrorCodes('ECONNREFUSED')).toEqual([]);
  });
});

describe('safeMessage', () => {
  it('flattens whitespace into a single line', () => {
    expect(safeMessage('line one\n  line two\r\n')).toBe('line one line two');
  });

  it(`truncates to ${MAX_ERROR_MESSAGE_LENGTH} characters`, () => {
    const message = safeMessage('x'.repeat(2000));

    expect(message).toHaveLength(MAX_ERROR_MESSAGE_LENGTH);
    expect(message.endsWith('…')).toBe(true);
  });
});
