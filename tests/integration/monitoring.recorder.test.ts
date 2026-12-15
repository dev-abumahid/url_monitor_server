import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/app/lib/prisma.js';
import { recordCheck } from '../../src/app/modules/monitoring/monitoring.recorder.js';
import {
  checksOf,
  cleanDatabase,
  createProject,
  hasTestDatabase,
  reloadProject,
} from './helpers.js';

const up = { status: 'UP', errorType: null, errorMessage: null } as const;
const down = {
  status: 'DOWN',
  errorType: 'UNEXPECTED_STATUS',
  errorMessage: 'Expected 200, received 500 Internal Server Error',
} as const;

describe.skipIf(!hasTestDatabase)('recordCheck (database)', () => {
  afterAll(cleanDatabase);

  it('records an UP check and updates every project field', async () => {
    const project = await createProject({
      lastErrorMessage: 'old failure',
      consecutiveFailures: 2,
    });
    const checkedAt = new Date('2026-09-28T20:00:00.000Z');

    const result = await recordCheck({
      ...up,
      projectId: project.id,
      intervalMinutes: 20,
      trigger: 'SCHEDULED',
      statusCode: 200,
      responseTimeMs: 150,
      checkedAt,
    });

    expect(result.recorded).toBe(true);
    const checks = await checksOf(project.id);
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({
      status: 'UP',
      statusCode: 200,
      responseTimeMs: 150,
      errorType: null,
      errorMessage: null,
      trigger: 'SCHEDULED',
      checkedAt,
    });

    expect(await reloadProject(project.id)).toMatchObject({
      status: 'UP',
      lastStatusCode: 200,
      responseTimeMs: 150,
      lastErrorMessage: null,
      lastCheckedAt: checkedAt,
      lastUpAt: checkedAt,
      lastDownAt: null,
      nextCheckAt: new Date('2026-09-28T20:20:00.000Z'),
      consecutiveFailures: 0,
      totalChecks: 1,
      successfulChecks: 1,
      failedChecks: 0,
    });
  });

  it('records a DOWN check and counts consecutive failures', async () => {
    const project = await createProject();
    const first = new Date('2026-09-28T20:00:00.000Z');
    const second = new Date('2026-09-28T20:20:00.000Z');
    const base = {
      ...down,
      projectId: project.id,
      intervalMinutes: 20,
      trigger: 'SCHEDULED' as const,
    };

    await recordCheck({ ...base, statusCode: 500, responseTimeMs: 80, checkedAt: first });
    await recordCheck({ ...base, statusCode: 500, responseTimeMs: 90, checkedAt: second });

    expect(await reloadProject(project.id)).toMatchObject({
      status: 'DOWN',
      lastStatusCode: 500,
      responseTimeMs: 90,
      lastErrorMessage: down.errorMessage,
      lastCheckedAt: second,
      lastDownAt: second,
      lastUpAt: null,
      nextCheckAt: new Date('2026-09-28T20:40:00.000Z'),
      consecutiveFailures: 2,
      totalChecks: 2,
      successfulChecks: 0,
      failedChecks: 2,
    });
    expect(await checksOf(project.id)).toHaveLength(2);
  });

  it('resets consecutive failures on the next success', async () => {
    const project = await createProject();
    const base = { projectId: project.id, intervalMinutes: 20, trigger: 'SCHEDULED' as const };

    await recordCheck({ ...base, ...down, statusCode: 500, responseTimeMs: 1 });
    await recordCheck({ ...base, ...down, statusCode: 500, responseTimeMs: 1 });
    await recordCheck({ ...base, ...up, statusCode: 200, responseTimeMs: 1 });

    expect(await reloadProject(project.id)).toMatchObject({
      status: 'UP',
      consecutiveFailures: 0,
      lastErrorMessage: null,
      totalChecks: 3,
      successfulChecks: 1,
      failedChecks: 2,
    });
  });

  it('moves the schedule for manual checks too', async () => {
    const project = await createProject({ intervalMinutes: 20 });
    const checkedAt = new Date('2026-09-28T21:05:00.000Z');

    await recordCheck({
      ...up,
      projectId: project.id,
      intervalMinutes: 20,
      trigger: 'MANUAL',
      statusCode: 200,
      responseTimeMs: 10,
      checkedAt,
    });

    expect((await reloadProject(project.id)).nextCheckAt).toEqual(
      new Date('2026-09-28T21:25:00.000Z'),
    );
    expect((await checksOf(project.id))[0].trigger).toBe('MANUAL');
  });

  it('writes nothing when the check insert fails', async () => {
    const project = await createProject();
    await expect(
      recordCheck({
        ...up,
        projectId: project.id,
        intervalMinutes: 20,
        trigger: 'SCHEDULED',
        statusCode: 200,
        responseTimeMs: 10,
        // Longer than the column allows: the insert fails after the project update ran.
        errorMessage: 'x'.repeat(600),
      }),
    ).rejects.toThrow();

    expect(await checksOf(project.id)).toHaveLength(0);
    expect(await reloadProject(project.id)).toMatchObject({
      status: 'UNKNOWN',
      totalChecks: 0,
      lastCheckedAt: null,
    });
  });

  it('skips a project that was deleted', async () => {
    const project = await createProject();
    await prisma.project.delete({ where: { id: project.id } });

    const result = await recordCheck({
      ...up,
      projectId: project.id,
      intervalMinutes: 20,
      trigger: 'SCHEDULED',
      statusCode: 200,
      responseTimeMs: 10,
    });

    expect(result).toEqual({ recorded: false, reason: 'PROJECT_NOT_FOUND' });
    expect(await checksOf(project.id)).toHaveLength(0);
  });
});
