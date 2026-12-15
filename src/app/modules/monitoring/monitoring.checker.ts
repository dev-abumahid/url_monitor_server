import type { HttpMethod } from '@prisma/client';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { configs } from '../../configs/index.js';
import {
  checkUrl,
  openPinnedRequest,
  type TSsrfOptions,
  type TSsrfReason,
} from '../../utils/ssrf.js';

export const MAX_BODY_BYTES = 64 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type TCheckRequest = {
  url: string;
  method: HttpMethod;
  timeoutMs?: number;
  /** Phase 2 body validation: read at most `MAX_BODY_BYTES` of the final response. */
  readBody?: boolean;
  maxRedirects?: number;
  ssrf?: TSsrfOptions;
};

export type TCheckFailure =
  | { kind: 'TIMEOUT' }
  | { kind: 'DNS' }
  | { kind: 'BLOCKED'; reason: TSsrfReason }
  | { kind: 'TOO_MANY_REDIRECTS'; maxRedirects: number }
  | { kind: 'INVALID_REDIRECT' }
  | { kind: 'NETWORK'; error: unknown };

export type TRawCheckResult = {
  statusCode: number | null;
  /**
   * Whole milliseconds from sending the first request until the final response
   * headers. Null when no final response arrived (timeout, network error, blocked).
   */
  responseTimeMs: number | null;
  body: Buffer | null;
  /** True when the body was longer than MAX_BODY_BYTES and reading stopped there. */
  bodyTruncated: boolean;
  redirects: number;
  error: TCheckFailure | null;
};

class DeadlineExceeded extends Error {}

type THopResponse = { response: IncomingMessage; request: ClientRequest };

const sendHop = (
  target: Extract<Awaited<ReturnType<typeof checkUrl>>, { allowed: true }>,
  method: HttpMethod,
  signal: AbortSignal,
): Promise<THopResponse> =>
  new Promise((resolve, reject) => {
    const request = openPinnedRequest(target, {
      method,
      signal,
      // Nothing else is sent: no cookies, no credentials, no custom headers.
      headers: {
        'User-Agent': configs.monitor.user_agent,
        Accept: '*/*',
        ...(method === 'POST' && { 'Content-Length': '0' }),
      },
    });

    request.once('response', (response) => {
      // Tearing down after the result is known (abort, destroy) may emit late
      // errors; they must never become uncaught exceptions.
      response.on('error', () => undefined);
      resolve({ response, request });
    });
    request.on('error', reject);
    // POST sends an empty body (decision D-8).
    request.end();
  });

const readBodyCapped = (
  response: IncomingMessage,
  signal: AbortSignal,
): Promise<{ body: Buffer; truncated: boolean }> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let truncated = false;

    const finish = () => {
      response.removeAllListeners('data');
      resolve({ body: Buffer.concat(chunks, size), truncated });
    };

    response.on('data', (chunk: Buffer) => {
      const room = MAX_BODY_BYTES - size;
      if (chunk.length > room) truncated = true;
      chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
      size += Math.min(chunk.length, room);
      if (size >= MAX_BODY_BYTES) {
        // Exactly the limit with nothing more to come is not truncated; anything
        // still arriving means the body is larger than the limit.
        if (!response.readableEnded) truncated = true;
        finish();
        response.destroy();
      }
    });
    response.once('end', finish);
    response.once('error', (error) =>
      signal.aborted ? resolve({ body: Buffer.concat(chunks, size), truncated }) : reject(error),
    );
  });

const nextMethod = (status: number, method: HttpMethod): HttpMethod => {
  if (status === 303) return method === 'HEAD' ? 'HEAD' : 'GET';
  if ((status === 301 || status === 302) && method === 'POST') return 'GET';
  return method;
};

/**
 * Sends one health-check request and reports what happened. Never throws for a
 * target failure and never runs longer than `timeoutMs` (DNS, connect, TLS,
 * headers and every redirect hop share the same budget).
 *
 * Redirects are followed manually: each new location passes the full SSRF
 * check and is connected to through the pinned address, so a public URL cannot
 * bounce the monitor into a private network.
 */
export const runCheck = async ({
  url,
  method,
  timeoutMs = configs.monitor.default_timeout_ms,
  readBody = false,
  maxRedirects = configs.monitor.max_redirects,
  ssrf,
}: TCheckRequest): Promise<TRawCheckResult> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DeadlineExceeded()), timeoutMs);
  const deadline = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => reject(new DeadlineExceeded()), {
      once: true,
    });
  });
  // Keeps an unobserved rejection from being reported when nothing raced it.
  deadline.catch(() => undefined);

  let startedAt: number | null = null;
  let redirects = 0;
  const elapsed = () => (startedAt === null ? null : Math.round(performance.now() - startedAt));
  const result = (partial: Partial<TRawCheckResult>): TRawCheckResult => ({
    statusCode: null,
    responseTimeMs: null,
    body: null,
    bodyTruncated: false,
    redirects,
    error: null,
    ...partial,
  });

  let currentUrl = url;
  let currentMethod = method;

  try {
    for (;;) {
      const target = await Promise.race([checkUrl(currentUrl, ssrf), deadline]);
      if (!target.allowed) {
        return result({
          error:
            target.reason === 'DNS_FAILED'
              ? { kind: 'DNS' }
              : { kind: 'BLOCKED', reason: target.reason },
        });
      }

      startedAt ??= performance.now();
      const { response } = await Promise.race([
        sendHop(target, currentMethod, controller.signal),
        deadline,
      ]);
      const status = response.statusCode ?? 0;
      const location = response.headers.location;

      if (REDIRECT_STATUSES.has(status) && location) {
        response.destroy();

        if (redirects >= maxRedirects) {
          return result({
            statusCode: status,
            error: { kind: 'TOO_MANY_REDIRECTS', maxRedirects },
          });
        }

        let next: URL;
        try {
          next = new URL(location, target.url);
        } catch {
          return result({
            statusCode: status,
            responseTimeMs: elapsed(),
            error: { kind: 'INVALID_REDIRECT' },
          });
        }

        redirects += 1;
        currentUrl = next.toString();
        currentMethod = nextMethod(status, currentMethod);
        continue;
      }

      const responseTimeMs = elapsed();
      if (!readBody || currentMethod === 'HEAD') {
        // Unread bodies are dropped right away so the socket is released.
        response.destroy();
        return result({ statusCode: status, responseTimeMs });
      }

      const { body, truncated } = await Promise.race([
        readBodyCapped(response, controller.signal),
        deadline,
      ]);
      return result({ statusCode: status, responseTimeMs, body, bodyTruncated: truncated });
    }
  } catch (error) {
    if (error instanceof DeadlineExceeded || controller.signal.aborted) {
      return result({ error: { kind: 'TIMEOUT' } });
    }
    return result({ error: { kind: 'NETWORK', error } });
  } finally {
    clearTimeout(timer);
    // Anything still in flight (a hung hop or body) is torn down here.
    controller.abort();
  }
};
