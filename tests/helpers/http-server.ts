import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterEach } from 'vitest';
import { isBlockedAddress, type TSsrfOptions } from '../../src/app/utils/ssrf.js';

export type TRecordedRequest = {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
};

export type TTestServer = {
  port: number;
  host: string;
  url: (path?: string) => string;
  requests: TRecordedRequest[];
  connections: () => number;
};

type THandler = (req: IncomingMessage, res: ServerResponse) => void;

const servers: Array<{ server: http.Server; sockets: Set<Socket> }> = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      ({ server, sockets }) =>
        new Promise<void>((resolve) => {
          for (const socket of sockets) socket.destroy();
          server.close(() => resolve());
        }),
    ),
  );
});

/** A local HTTP server that records every request it receives. Closed after each test. */
export const startServer = async (handler: THandler, host = '127.0.0.1'): Promise<TTestServer> => {
  const requests: TRecordedRequest[] = [];
  const sockets = new Set<Socket>();
  let connectionCount = 0;

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      handler(req, res);
    });
  });
  server.on('connection', (socket) => {
    connectionCount += 1;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  servers.push({ server, sockets });

  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const { port } = server.address() as AddressInfo;

  return {
    port,
    host,
    url: (path = '/') => `http://${host}:${port}${path}`,
    requests,
    connections: () => connectionCount,
  };
};

/**
 * Lets the checker reach the test server on 127.0.0.1 while every other
 * private address (including 127.0.0.2) stays blocked.
 */
export const LOCAL_SSRF: TSsrfOptions = {
  allowPrivate: false,
  isBlocked: (address) => address !== '127.0.0.1' && isBlockedAddress(address),
};
