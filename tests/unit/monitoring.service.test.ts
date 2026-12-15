import type { MonitoringCheck } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runCheck } from '../../src/app/modules/monitoring/monitoring.checker.js';
import { recordCheck } from '../../src/app/modules/monitoring/monitoring.recorder.js';
import { checkProject } from '../../src/app/modules/monitoring/monitoring.service.js';
import { buildProject, PROJECT_ID } from '../helpers/factories.js';
import { loggerMock } from '../mocks/logger.mock.js';
import { prismaMock } from '../mocks/prisma.mock.js';

vi.mock('../../src/app/modules/monitoring/monitoring.checker.js', () => ({ runCheck: vi.fn() }));
vi.mock('../../src/app/modules/monitoring/monitoring.recorder.js', () => ({
  recordCheck: vi.fn(),
}));

const runCheckMock = vi.mocked(runCheck);
const recordCheckMock = vi.mocked(recordCheck);

const project = buildProject({
  healthCheckUrl: 'https://api.techzaa.tech/health?token=secret',
  method: 'HEAD',
  timeoutMs: 5000,
  intervalMinutes: 20,
});

const savedCheck = (overrides: Partial<MonitoringCheck> = {}): MonitoringCheck => ({
  id: 'check-1',
  projectId: PROJECT_ID,
  status: 'UP',
  statusCode: 200,
  responseTimeMs: 120,
  errorType: null,
  errorMessage: null,
  trigger: 'SCHEDULED',
  checkedAt: new Date('2026-09-28T20:00:00.000Z'),
  jobId: null,
  ...overrides,
});

beforeEach(() => {
  loggerMock.info.mockClear();
  prismaMock.project.findUnique.mockResolvedValue(project);
  // recordCheck echoes what it was asked to store.
  recordCheckMock.mockImplementation(async (input) => ({
    recorded: true,
    check: savedCheck({
      status: input.status,
      statusCode: input.statusCode,
      responseTimeMs: input.responseTimeMs,
      errorType: input.errorType,
      errorMessage: input.errorMessage,
      trigger: input.trigger,
    }),
  }));
});

describe('checkProject', () => {
  it('checks the project target and records an UP result', async () => {
    runCheckMock.mockResolvedValue({
      statusCode: 200,
      responseTimeMs: 120,
      body: null,
      redirects: 0,
      error: null,
    });

    const result = await checkProject(PROJECT_ID, 'SCHEDULED');

    expect(runCheckMock).toHaveBeenCalledWith({
      url: project.healthCheckUrl,
      method: 'HEAD',
      timeoutMs: 5000,
      ssrf: undefined,
    });
    expect(recordCheckMock).toHaveBeenCalledWith({
      projectId: PROJECT_ID,
      intervalMinutes: 20,
      trigger: 'SCHEDULED',
      status: 'UP',
      statusCode: 200,
      responseTimeMs: 120,
      errorType: null,
      errorMessage: null,
    });
    expect(result).toMatchObject({ skipped: false, projectStatus: 'UP', check: { status: 'UP' } });
  });

  it('records a failing target as DOWN instead of throwing', async () => {
    runCheckMock.mockResolvedValue({
      statusCode: null,
      responseTimeMs: null,
      body: null,
      redirects: 0,
      error: { kind: 'TIMEOUT' },
    });

    const result = await checkProject(PROJECT_ID, 'MANUAL');

    expect(result).toMatchObject({
      skipped: false,
      projectStatus: 'DOWN',
      check: {
        status: 'DOWN',
        errorType: 'TIMEOUT',
        errorMessage: 'No response within 5 s',
        trigger: 'MANUAL',
      },
    });
  });

  it('skips a project that does not exist without checking or writing', async () => {
    prismaMock.project.findUnique.mockResolvedValue(null);

    const result = await checkProject(PROJECT_ID, 'SCHEDULED');

    expect(result).toEqual({ skipped: true, reason: 'PROJECT_NOT_FOUND' });
    expect(runCheckMock).not.toHaveBeenCalled();
    expect(recordCheckMock).not.toHaveBeenCalled();
  });

  it('skips a project deleted while the check was running', async () => {
    runCheckMock.mockResolvedValue({
      statusCode: 200,
      responseTimeMs: 50,
      body: null,
      redirects: 0,
      error: null,
    });
    recordCheckMock.mockResolvedValue({ recorded: false, reason: 'PROJECT_NOT_FOUND' });

    expect(await checkProject(PROJECT_ID, 'SCHEDULED')).toEqual({
      skipped: true,
      reason: 'PROJECT_NOT_FOUND',
    });
  });

  it('writes one structured log line without the URL', async () => {
    runCheckMock.mockResolvedValue({
      statusCode: 500,
      responseTimeMs: 80,
      body: null,
      redirects: 0,
      error: null,
    });

    await checkProject(PROJECT_ID, 'SCHEDULED');

    const completed = loggerMock.info.mock.calls.filter(
      ([, message]) => message === 'Health check completed',
    );
    expect(completed).toHaveLength(1);
    expect(completed[0][0]).toEqual({
      projectId: PROJECT_ID,
      status: 'DOWN',
      statusCode: 500,
      responseTimeMs: 80,
      errorType: 'UNEXPECTED_STATUS',
      trigger: 'SCHEDULED',
    });
    expect(JSON.stringify(loggerMock.info.mock.calls)).not.toContain('token=secret');
  });

  it('passes the SSRF test seam through to the checker', async () => {
    runCheckMock.mockResolvedValue({
      statusCode: 200,
      responseTimeMs: 1,
      body: null,
      redirects: 0,
      error: null,
    });
    const ssrf = { allowPrivate: true };

    await checkProject(PROJECT_ID, 'SCHEDULED', { ssrf });

    expect(runCheckMock).toHaveBeenCalledWith(expect.objectContaining({ ssrf }));
  });

  it('lets database errors propagate', async () => {
    runCheckMock.mockResolvedValue({
      statusCode: 200,
      responseTimeMs: 1,
      body: null,
      redirects: 0,
      error: null,
    });
    recordCheckMock.mockRejectedValue(new Error('connection lost'));

    await expect(checkProject(PROJECT_ID, 'SCHEDULED')).rejects.toThrow('connection lost');
  });
});
