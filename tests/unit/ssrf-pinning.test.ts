import dns from 'node:dns';
import { readFileSync } from 'node:fs';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkUrl,
  createPinnedLookup,
  openPinnedRequest,
  type TValidatedTarget,
} from '../../src/app/utils/ssrf.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/tls');
const tlsCert = readFileSync(path.join(fixtures, 'pinned.test.crt'));
const tlsKey = readFileSync(path.join(fixtures, 'pinned.test.key'));

const servers: Array<http.Server | https.Server> = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

const listen = async <T extends http.Server | https.Server>(server: T): Promise<number> => {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
};

const echoHost = (req: IncomingMessage, res: http.ServerResponse) => {
  res.end(req.headers.host ?? '');
};

const send = (request: http.ClientRequest): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    request.on('response', (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    request.on('error', reject);
    request.end();
  });

const localTarget = (url: string): TValidatedTarget => {
  const parsed = new URL(url);
  return {
    allowed: true,
    url: parsed,
    hostname: parsed.hostname,
    addresses: [{ address: '127.0.0.1', family: 4 }],
  };
};

describe('createPinnedLookup', () => {
  it('answers with the validated addresses only', () => {
    const lookup = createPinnedLookup([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1::1', family: 6 },
    ]);
    const single = vi.fn();
    const all = vi.fn();
    const onlyV6 = vi.fn();

    lookup('anything.example', {}, single);
    lookup('anything.example', { all: true }, all);
    lookup('anything.example', { family: 6 }, onlyV6);

    expect(single).toHaveBeenCalledWith(null, '93.184.216.34', 4);
    expect(all).toHaveBeenCalledWith(null, [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1::1', family: 6 },
    ]);
    expect(onlyV6).toHaveBeenCalledWith(null, '2606:2800:220:1::1', 6);
  });

  it('refuses to be created without addresses', () => {
    expect(() => createPinnedLookup([])).toThrow();
  });
});

describe('openPinnedRequest', () => {
  it('connects to the validated address even when DNS later answers differently', async () => {
    const port = await listen(http.createServer(echoHost));
    const lookup = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }] as never)
      .mockResolvedValue([{ address: '203.0.113.99', family: 4 }] as never);
    const osLookup = vi.spyOn(dns, 'lookup');

    const target = await checkUrl(`http://rebind.example:${port}/health`, { allowPrivate: true });
    expect(target.allowed).toBe(true);
    if (!target.allowed) return;

    const res = await send(openPinnedRequest(target));

    expect(res).toEqual({ status: 200, body: `rebind.example:${port}` });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(osLookup).not.toHaveBeenCalled();
  });

  it('never connects to a blocked address', async () => {
    let connections = 0;
    const server = http.createServer(echoHost);
    server.on('connection', () => connections++);
    const port = await listen(server);
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '127.0.0.1', family: 4 },
    ] as never);

    const result = await checkUrl(`http://evil.example:${port}/`);

    expect(result).toEqual({ allowed: false, reason: 'BLOCKED_ADDRESS' });
    expect(connections).toBe(0);
  });

  it('verifies the TLS certificate against the original host name', async () => {
    const port = await listen(https.createServer({ cert: tlsCert, key: tlsKey }, echoHost));

    const res = await send(
      openPinnedRequest(localTarget(`https://pinned.test:${port}/`), { ca: tlsCert }),
    );

    expect(res).toEqual({ status: 200, body: `pinned.test:${port}` });
  });

  it('rejects a certificate that does not match the original host name', async () => {
    const port = await listen(https.createServer({ cert: tlsCert, key: tlsKey }, echoHost));

    await expect(
      send(openPinnedRequest(localTarget(`https://other.test:${port}/`), { ca: tlsCert })),
    ).rejects.toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
  });

  it('rejects an untrusted certificate by default', async () => {
    const port = await listen(https.createServer({ cert: tlsCert, key: tlsKey }, echoHost));

    await expect(
      send(openPinnedRequest(localTarget(`https://pinned.test:${port}/`))),
    ).rejects.toMatchObject({
      code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
    });
  });
});
