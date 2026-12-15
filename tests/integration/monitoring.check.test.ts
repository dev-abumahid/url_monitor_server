import type { ServerResponse } from 'node:http';
import { afterAll, describe, expect, it } from 'vitest';
import { checkProject } from '../../src/app/modules/monitoring/monitoring.service.js';
import { mockDns } from '../helpers/dns.js';
import { LOCAL_SSRF, startServer } from '../helpers/http-server.js';
import {
  checksOf,
  cleanDatabase,
  createProject,
  hasTestDatabase,
  reloadProject,
} from './helpers.js';

const options = { ssrf: LOCAL_SSRF };

const respond =
  (status: number, delayMs = 0) =>
  (_req: unknown, res: ServerResponse) => {
    setTimeout(() => {
      res.statusCode = status;
      res.end();
    }, delayMs);
  };

const expectScheduledFrom = (project: { lastCheckedAt: Date | null; nextCheckAt: Date | null }) => {
  expect(project.lastCheckedAt).toBeInstanceOf(Date);
  expect(project.nextCheckAt?.getTime()).toBe(
    (project.lastCheckedAt as Date).getTime() + 20 * 60_000,
  );
};

describe.skipIf(!hasTestDatabase)('checkProject end to end (T-BE-04)', () => {
  afterAll(cleanDatabase);

  it('records UP when the expected status comes back (AC-05)', async () => {
    const server = await startServer(respond(200));
    const project = await createProject({ healthCheckUrl: server.url('/health') });

    const result = await checkProject(project.id, 'SCHEDULED', options);

    expect(result).toMatchObject({ skipped: false, projectStatus: 'UP' });
    const saved = await reloadProject(project.id);
    expect(saved).toMatchObject({
      status: 'UP',
      lastStatusCode: 200,
      totalChecks: 1,
      successfulChecks: 1,
      failedChecks: 0,
      consecutiveFailures: 0,
    });
    expect(saved.responseTimeMs).toBeGreaterThanOrEqual(0);
    expect(saved.lastUpAt).toEqual(saved.lastCheckedAt);
    expectScheduledFrom(saved);
    expect(await checksOf(project.id)).toMatchObject([
      { status: 'UP', statusCode: 200, trigger: 'SCHEDULED' },
    ]);
  });

  it('records DOWN with UNEXPECTED_STATUS for a 500 (AC-07)', async () => {
    const server = await startServer(respond(500));
    const project = await createProject({ healthCheckUrl: server.url('/health') });

    await checkProject(project.id, 'SCHEDULED', options);

    const saved = await reloadProject(project.id);
    expect(saved).toMatchObject({
      status: 'DOWN',
      lastStatusCode: 500,
      lastErrorMessage: 'Expected 200, received 500 Internal Server Error',
      totalChecks: 1,
      failedChecks: 1,
      consecutiveFailures: 1,
    });
    expect(saved.lastDownAt).toEqual(saved.lastCheckedAt);
    expectScheduledFrom(saved);
    expect(await checksOf(project.id)).toMatchObject([
      { status: 'DOWN', statusCode: 500, errorType: 'UNEXPECTED_STATUS' },
    ]);
  });

  it('records DOWN with TIMEOUT when the target is too slow (AC-06)', async () => {
    const server = await startServer(respond(200, 3000));
    const project = await createProject({ healthCheckUrl: server.url('/slow'), timeoutMs: 1000 });

    const started = performance.now();
    await checkProject(project.id, 'SCHEDULED', options);

    expect(performance.now() - started).toBeLessThan(2000);
    const saved = await reloadProject(project.id);
    expect(saved).toMatchObject({
      status: 'DOWN',
      lastStatusCode: null,
      responseTimeMs: null,
      lastErrorMessage: 'No response within 1 s',
      failedChecks: 1,
      consecutiveFailures: 1,
    });
    expectScheduledFrom(saved);
    expect(await checksOf(project.id)).toMatchObject([{ errorType: 'TIMEOUT', statusCode: null }]);
  });

  it('records DOWN with DNS for an unknown host', async () => {
    mockDns({});
    const project = await createProject({ healthCheckUrl: 'https://no-such-host.example/health' });

    await checkProject(project.id, 'SCHEDULED', options);

    const saved = await reloadProject(project.id);
    expect(saved).toMatchObject({ status: 'DOWN', failedChecks: 1, consecutiveFailures: 1 });
    expectScheduledFrom(saved);
    expect(await checksOf(project.id)).toMatchObject([{ errorType: 'DNS' }]);
  });

  it('records DOWN with CONNECTION_REFUSED for a closed port', async () => {
    const project = await createProject({ healthCheckUrl: 'http://127.0.0.1:1/health' });

    await checkProject(project.id, 'SCHEDULED', options);

    const saved = await reloadProject(project.id);
    expect(saved).toMatchObject({ status: 'DOWN', failedChecks: 1 });
    expectScheduledFrom(saved);
    expect(await checksOf(project.id)).toMatchObject([
      {
        errorType: 'CONNECTION_REFUSED',
        errorMessage: 'Connection was refused or reset (ECONNREFUSED)',
      },
    ]);
  });

  it('records DOWN with BLOCKED_TARGET for a redirect to a private address', async () => {
    const internal = await startServer(respond(200), '127.0.0.2');
    mockDns({ 'internal.example': [{ address: '127.0.0.2', family: 4 }] });
    const origin = await startServer((_req, res) => {
      res.writeHead(302, { Location: `http://internal.example:${internal.port}/admin` });
      res.end();
    });
    const project = await createProject({ healthCheckUrl: origin.url('/health') });

    await checkProject(project.id, 'SCHEDULED', options);

    expect(internal.connections()).toBe(0);
    const saved = await reloadProject(project.id);
    expect(saved).toMatchObject({
      status: 'DOWN',
      lastErrorMessage: 'Target address is not allowed',
      failedChecks: 1,
    });
    expectScheduledFrom(saved);
    expect(await checksOf(project.id)).toMatchObject([{ errorType: 'BLOCKED_TARGET' }]);
  });

  it('resets consecutive failures when a DOWN project recovers (AC-08)', async () => {
    let status = 503;
    const server = await startServer((_req, res) => {
      res.statusCode = status;
      res.end();
    });
    const project = await createProject({ healthCheckUrl: server.url('/health') });

    await checkProject(project.id, 'SCHEDULED', options);
    await checkProject(project.id, 'SCHEDULED', options);
    expect(await reloadProject(project.id)).toMatchObject({
      status: 'DOWN',
      consecutiveFailures: 2,
    });

    status = 200;
    await checkProject(project.id, 'MANUAL', options);

    const saved = await reloadProject(project.id);
    expect(saved).toMatchObject({
      status: 'UP',
      consecutiveFailures: 0,
      lastErrorMessage: null,
      totalChecks: 3,
      successfulChecks: 1,
      failedChecks: 2,
    });
    expectScheduledFrom(saved);
    expect((await checksOf(project.id)).map((check) => check.status)).toEqual([
      'DOWN',
      'DOWN',
      'UP',
    ]);
  });

  it('skips a project that does not exist', async () => {
    expect(
      await checkProject('00000000-0000-4000-8000-000000000000', 'SCHEDULED', options),
    ).toEqual({
      skipped: true,
      reason: 'PROJECT_NOT_FOUND',
    });
  });
});
