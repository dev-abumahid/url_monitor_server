import { describe, expect, it } from 'vitest';
import { runCheck } from '../../src/app/modules/monitoring/monitoring.checker.js';
import { mockDns } from '../helpers/dns.js';
import { LOCAL_SSRF, startServer } from '../helpers/http-server.js';

const redirectTo =
  (location: string, status = 302) =>
  (_req: unknown, res: import('node:http').ServerResponse) => {
    res.writeHead(status, { Location: location });
    res.end();
  };

describe('runCheck redirects', () => {
  it('follows one redirect and reports the final status', async () => {
    const target = await startServer((_req, res) => res.end('ok'));
    const origin = await startServer(redirectTo(target.url('/health')));

    const result = await runCheck({ url: origin.url(), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({ statusCode: 200, redirects: 1, error: null });
    expect(target.requests).toHaveLength(1);
  });

  it('resolves a relative Location against the current URL', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/start') {
        res.writeHead(301, { Location: '/final?x=1' });
        return res.end();
      }
      res.end('ok');
    });

    const result = await runCheck({ url: server.url('/start'), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({ statusCode: 200, redirects: 1 });
    expect(server.requests.map((req) => req.url)).toEqual(['/start', '/final?x=1']);
  });

  it('allows a chain of 3 redirects', async () => {
    const server = await startServer((req, res) => {
      const step = Number(req.url?.slice(1) ?? 0);
      if (step < 3) {
        res.writeHead(302, { Location: `/${step + 1}` });
        return res.end();
      }
      res.end('ok');
    });

    const result = await runCheck({ url: server.url('/0'), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({ statusCode: 200, redirects: 3, error: null });
  });

  it('fails a chain of 4 redirects without following the 4th', async () => {
    const server = await startServer((req, res) => {
      const step = Number(req.url?.slice(1) ?? 0);
      res.writeHead(302, { Location: `/${step + 1}` });
      res.end();
    });

    const result = await runCheck({ url: server.url('/0'), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({
      statusCode: 302,
      redirects: 3,
      error: { kind: 'TOO_MANY_REDIRECTS', maxRedirects: 3 },
    });
    expect(server.requests).toHaveLength(4);
  });

  it('blocks a redirect to a private address before connecting to it', async () => {
    const internal = await startServer((_req, res) => res.end('secret'), '127.0.0.2');
    mockDns({ 'internal.example': [{ address: '127.0.0.2', family: 4 }] });
    const origin = await startServer(redirectTo(`http://internal.example:${internal.port}/`));

    const result = await runCheck({ url: origin.url(), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({
      statusCode: null,
      redirects: 1,
      error: { kind: 'BLOCKED', reason: 'BLOCKED_ADDRESS' },
    });
    expect(internal.connections()).toBe(0);
  });

  it('blocks a redirect to a cloud metadata IP literal', async () => {
    const origin = await startServer(redirectTo('http://169.254.169.254/latest/meta-data/'));

    const result = await runCheck({ url: origin.url(), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result.error).toEqual({ kind: 'BLOCKED', reason: 'BLOCKED_ADDRESS' });
  });

  it('blocks a redirect to a non-http scheme', async () => {
    const origin = await startServer(redirectTo('file:///etc/passwd'));

    const result = await runCheck({ url: origin.url(), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result.error).toEqual({ kind: 'BLOCKED', reason: 'INVALID_SCHEME' });
  });

  it.each([
    [303, 'POST', 'GET'],
    [301, 'POST', 'GET'],
    [302, 'POST', 'GET'],
    [307, 'POST', 'POST'],
    [308, 'POST', 'POST'],
    [302, 'HEAD', 'HEAD'],
    [303, 'HEAD', 'HEAD'],
  ] as const)('after a %i, a %s continues as %s', async (status, method, expected) => {
    const server = await startServer((req, res) => {
      if (req.url === '/start') {
        res.writeHead(status, { Location: '/next' });
        return res.end();
      }
      res.end();
    });

    await runCheck({ url: server.url('/start'), method, ssrf: LOCAL_SSRF });

    expect(server.requests.map((req) => req.method)).toEqual([method, expected]);
  });

  it('treats a 3xx without a Location header as the final response', async () => {
    const server = await startServer((_req, res) => {
      res.statusCode = 304;
      res.end();
    });

    const result = await runCheck({ url: server.url(), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result).toMatchObject({ statusCode: 304, redirects: 0, error: null });
  });

  it('applies one timeout to the whole chain, not to each hop', async () => {
    const server = await startServer((req, res) => {
      // Each hop answers in 400 ms: fine on its own, too slow for three in 1 s.
      setTimeout(() => {
        const step = Number(req.url?.slice(1) ?? 0);
        if (step < 3) {
          res.writeHead(302, { Location: `/${step + 1}` });
          return res.end();
        }
        res.end('ok');
      }, 400);
    });

    const started = performance.now();
    const result = await runCheck({
      url: server.url('/0'),
      method: 'GET',
      timeoutMs: 1000,
      ssrf: LOCAL_SSRF,
    });

    expect(result.error).toEqual({ kind: 'TIMEOUT' });
    expect(performance.now() - started).toBeLessThan(1200);
  });

  it('reports the total response time across the chain', async () => {
    const server = await startServer((req, res) => {
      setTimeout(() => {
        if (req.url === '/start') {
          res.writeHead(302, { Location: '/next' });
          return res.end();
        }
        res.end();
      }, 150);
    });

    const result = await runCheck({ url: server.url('/start'), method: 'GET', ssrf: LOCAL_SSRF });

    expect(result.responseTimeMs).toBeGreaterThanOrEqual(290);
  });
});
