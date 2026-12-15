import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLEANUP_BATCH_SIZE,
  checkQueue,
  processCheckJob,
  runCleanup,
  runTick,
} from '../../src/app/modules/monitoring/monitoring.jobs.js';
import { checkProject } from '../../src/app/modules/monitoring/monitoring.service.js';
import { PROJECT_ID } from '../helpers/factories.js';
import { loggerMock } from '../mocks/logger.mock.js';
import { prismaMock } from '../mocks/prisma.mock.js';

vi.mock('../../src/app/modules/monitoring/monitoring.service.js', () => ({
  checkProject: vi.fn(),
}));

const checkProjectMock = vi.mocked(checkProject);

const logged = (message: string) =>
  loggerMock.info.mock.calls.filter(([, text]) => text === message).map(([fields]) => fields);

beforeEach(() => {
  loggerMock.info.mockClear();
});

describe('runTick', () => {
  it('enqueues one check per due project, keyed by project id', async () => {
    prismaMock.project.findMany.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);
    const send = vi.spyOn(checkQueue, 'send').mockResolvedValue('job-id');

    const result = await runTick();

    expect(result).toMatchObject({ due: 2, enqueued: 2 });
    expect(send).toHaveBeenCalledWith({ projectId: 'p1' }, { singletonKey: 'p1' });
    expect(send).toHaveBeenCalledWith({ projectId: 'p2' }, { singletonKey: 'p2' });
  });

  it('selects only ids of active projects that are due (or never scheduled)', async () => {
    prismaMock.project.findMany.mockResolvedValue([]);
    vi.spyOn(checkQueue, 'send');

    const { dueBefore } = await runTick();

    expect(prismaMock.project.findMany).toHaveBeenCalledWith({
      where: { isActive: true, OR: [{ nextCheckAt: { lte: dueBefore } }, { nextCheckAt: null }] },
      select: { id: true },
      orderBy: { nextCheckAt: 'asc' },
    });
  });

  it('rounds to the nearest slot: due up to half a tick interval (10 min) ahead', async () => {
    prismaMock.project.findMany.mockResolvedValue([]);

    const { tickAt, dueBefore } = await runTick();

    expect(dueBefore.getTime() - tickAt.getTime()).toBe(10 * 60_000);
  });

  it('counts a project whose job is still waiting as not enqueued', async () => {
    prismaMock.project.findMany.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);
    vi.spyOn(checkQueue, 'send').mockResolvedValueOnce('job-1').mockResolvedValueOnce(null);

    expect(await runTick()).toMatchObject({ due: 2, enqueued: 1 });
  });

  it('records the tick time even when nothing is due', async () => {
    prismaMock.project.findMany.mockResolvedValue([]);

    const { tickAt } = await runTick();

    expect(prismaMock.systemState.upsert).toHaveBeenCalledWith({
      where: { key: 'schedulerLastTickAt' },
      create: { key: 'schedulerLastTickAt', value: tickAt },
      update: { value: tickAt },
    });
  });

  it('writes one log line with due, enqueued and durationMs', async () => {
    prismaMock.project.findMany.mockResolvedValue([{ id: 'p1' }]);
    vi.spyOn(checkQueue, 'send').mockResolvedValue('job-id');

    await runTick();

    const lines = logged('Scheduler tick');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({
      tickAt: expect.any(Date),
      due: 1,
      enqueued: 1,
      durationMs: expect.any(Number),
    });
  });
});

describe('processCheckJob', () => {
  const job = { id: 'job-1' };

  it('runs a scheduled check with the job id', async () => {
    prismaMock.project.findUnique.mockResolvedValue({ isActive: true });

    await processCheckJob({ projectId: PROJECT_ID }, job);

    expect(checkProjectMock).toHaveBeenCalledWith(PROJECT_ID, 'SCHEDULED', { jobId: 'job-1' });
  });

  it.each([
    ['deleted', null],
    ['paused', { isActive: false }],
  ])('skips a %s project without checking', async (reason, project) => {
    prismaMock.project.findUnique.mockResolvedValue(project);

    await processCheckJob({ projectId: PROJECT_ID }, job);

    expect(checkProjectMock).not.toHaveBeenCalled();
    expect(logged('Scheduled check skipped')).toEqual([
      { projectId: PROJECT_ID, jobId: 'job-1', reason },
    ]);
  });

  it('ignores a retry whose first attempt was already recorded', async () => {
    prismaMock.project.findUnique.mockResolvedValue({ isActive: true });
    prismaMock.monitoringCheck.findUnique.mockResolvedValue({ id: 'check-1' });

    await processCheckJob({ projectId: PROJECT_ID }, job);

    expect(checkProjectMock).not.toHaveBeenCalled();
  });

  it('rethrows unexpected errors so pg-boss can retry', async () => {
    prismaMock.project.findUnique.mockResolvedValue({ isActive: true });
    checkProjectMock.mockRejectedValue(new Error('database gone'));

    await expect(processCheckJob({ projectId: PROJECT_ID }, job)).rejects.toThrow('database gone');
  });
});

describe('runCleanup', () => {
  it('deletes in batches until a partial batch comes back', async () => {
    prismaMock.$executeRaw
      .mockResolvedValueOnce(CLEANUP_BATCH_SIZE)
      .mockResolvedValueOnce(CLEANUP_BATCH_SIZE)
      .mockResolvedValueOnce(12);

    const result = await runCleanup(new Date('2026-09-28T03:00:00.000Z'));

    expect(result).toMatchObject({
      deleted: 2 * CLEANUP_BATCH_SIZE + 12,
      cutoff: new Date('2026-06-30T03:00:00.000Z'),
    });
    expect(prismaMock.$executeRaw).toHaveBeenCalledTimes(3);
    expect(logged('Check history cleanup')).toEqual([
      { cutoff: result.cutoff, deleted: result.deleted, durationMs: expect.any(Number) },
    ]);
  });
});
