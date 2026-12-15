import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, runCheck } from '../../src/app/modules/monitoring/monitoring.checker.js';
import { LOCAL_SSRF, startServer } from '../helpers/http-server.js';

describe('runCheck', () => {
  it('reports the status code and a whole-millisecond response time', async () => {
    const server = await startServer((_req, res) => res.end('ok'));

    const result = await runCheck({ url: server.url('/health'), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({ statusCode: 200, body: null, redirects: 0, error: null });
    expect(Number.isInteger(result.responseTimeMs)).toBe(true);
    expect(result.responseTimeMs).toBeGreaterThanOrEqual(0);
    expect(server.requests[0]).toMatchObject({ method: 'GET', url: '/health' });
  });

  it('returns a non-2xx status as-is without an error', async () => {
    const server = await startServer((_req, res) => {
      res.statusCode = 503;
      res.end();
    });

    const result = await runCheck({ url: server.url(), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({ statusCode: 503, error: null });
  });

  it('sends the configured User-Agent and no cookies or credentials', async () => {
    const server = await startServer((_req, res) => res.end());

    await runCheck({ url: server.url(), method: 'GET', ssrf: LOCAL_SSRF });

    const { headers } = server.requests[0];
    expect(headers['user-agent']).toBe('URL-Monitor/1.0');
    expect(headers.cookie).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
    expect(Object.keys(headers).sort()).toEqual(['accept', 'connection', 'host', 'user-agent']);
  });

  it('sends HEAD requests', async () => {
    const server = await startServer((_req, res) => res.end());

    const result = await runCheck({ url: server.url(), method: 'HEAD', ssrf: LOCAL_SSRF });

    expect(result.statusCode).toBe(200);
    expect(server.requests[0].method).toBe('HEAD');
  });

  it('sends POST requests with an empty body', async () => {
    const server = await startServer((_req, res) => res.end());

    const result = await runCheck({ url: server.url(), method: 'POST', ssrf: LOCAL_SSRF });

    expect(result.statusCode).toBe(200);
    expect(server.requests[0]).toMatchObject({ method: 'POST', body: '' });
    expect(server.requests[0].headers['content-length']).toBe('0');
  });

  it('aborts a slow response shortly after the timeout', async () => {
    const server = await startServer((_req, res) => {
      setTimeout(() => res.end('late'), 3000);
    });

    const started = performance.now();
    const result = await runCheck({
      url: server.url(),
      method: 'GET',
      timeoutMs: 1000,
      ssrf: LOCAL_SSRF,
    });
    const took = performance.now() - started;

    expect(result).toMatchObject({ statusCode: null, error: { kind: 'TIMEOUT' } });
    expect(took).toBeGreaterThanOrEqual(990);
    expect(took).toBeLessThan(1200);
  });

  it('times out when the headers arrive but the check budget is spent reading the body', async () => {
    const server = await startServer((_req, res) => {
      res.writeHead(200);
      res.write('partial');
    });

    const result = await runCheck({
      url: server.url(),
      method: 'GET',
      timeoutMs: 1000,
      readBody: true,
      ssrf: LOCAL_SSRF,
    });

    expect(result.error).toEqual({ kind: 'TIMEOUT' });
  });

  it('does not read the body unless asked to', async () => {
    const server = await startServer((_req, res) => res.end('x'.repeat(1024 * 1024)));

    const result = await runCheck({ url: server.url(), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({ statusCode: 200, body: null, error: null });
  });

  it('reads at most 64 KB of the body when asked to', async () => {
    const server = await startServer((_req, res) => res.end('x'.repeat(1024 * 1024)));

    const result = await runCheck({
      url: server.url(),
      method: 'GET',
      readBody: true,
      ssrf: LOCAL_SSRF,
    });

    expect(result.body?.length).toBe(MAX_BODY_BYTES);
  });

  it('reads a small body completely', async () => {
    const server = await startServer((_req, res) => res.end('{"status":"ok"}'));

    const result = await runCheck({
      url: server.url(),
      method: 'GET',
      readBody: true,
      ssrf: LOCAL_SSRF,
    });

    expect(result.body?.toString()).toBe('{"status":"ok"}');
  });

  it('refuses a blocked target without connecting to it', async () => {
    const server = await startServer((_req, res) => res.end());

    const result = await runCheck({ url: server.url(), method: 'GET' });

    expect(result).toEqual({
      statusCode: null,
      responseTimeMs: null,
      body: null,
      redirects: 0,
      error: { kind: 'BLOCKED', reason: 'BLOCKED_ADDRESS' },
    });
    expect(server.connections()).toBe(0);
  });

  it('reports a refused connection as a network error', async () => {
    // Port 1 needs root to bind, so nothing listens there.
    const result = await runCheck({ url: 'http://127.0.0.1:1/', method: 'GET', ssrf: LOCAL_SSRF });

    expect(result.statusCode).toBeNull();
    expect(result.error).toMatchObject({ kind: 'NETWORK', error: { code: 'ECONNREFUSED' } });
  });
});
