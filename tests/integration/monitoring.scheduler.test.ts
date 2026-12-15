import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Workers call checkProject without the test seam, so this file lets the local
// mock server on 127.0.0.1 through, and keeps concurrency small to observe it.
vi.hoisted(() => {
  process.env.SSRF_ALLOW_PRIVATE = 'true';
  process.env.MONITOR_CONCURRENCY = '3';
});
// This file drives the real pg-boss against the test database.
vi.unmock('../../src/app/queues/pg_boss.js');

const { prisma } = await import('../../src/app/lib/prisma.js');
const { getBoss, stopBoss } = await import('../../src/app/queues/pg_boss.js');
const { QUEUE_NAMES } = await import('../../src/app/queues/queue_names.js');
const jobs = await import('../../src/app/modules/monitoring/monitoring.jobs.js');
const { startServer } = await import('../helpers/http-server.js');
const { checksOf, cleanDatabase, createProject, hasTestDatabase } = await import('./helpers.js');

const PAST = new Date(Date.now() - 60_000);
const FUTURE = new Date(Date.now() + 60 * 60_000);

const waitFor = async (condition: () => Promise<boolean>, timeoutMs = 15_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Condition not met in time');
};

/** Jobs are never bulk-deleted (that races pg-boss maintenance); tests look at their own projects only. */
const checkJobsFor = async (projectIds: string[]) => {
  const boss = await getBoss();
  const found = await boss.findJobs<{ projectId: string }>(QUEUE_NAMES.MONITOR_CHECK);
  return found.filter((job) => projectIds.includes(job.data.projectId));
};

describe.skipIf(!hasTestDatabase)('scheduler and worker (T-BE-05)', () => {
  beforeAll(async () => {
    await Promise.all(jobs.monitoringQueues.map((queue) => queue.ensure()));
  });

  beforeEach(async () => {
    // Only the projects of the current test may be due.
    await prisma.project.updateMany({ data: { isActive: false } });
  });

  afterAll(async () => {
    await stopBoss(5000);
    await cleanDatabase();
  });

  it('enqueues due active projects only, and never twice while a job waits', async () => {
    const due = await createProject({ nextCheckAt: PAST });
    // Recorded a few seconds after the last slot: due at this one.
    const dueNow = await createProject({ nextCheckAt: new Date(Date.now() + 30_000) });
    const paused = await createProject({ nextCheckAt: PAST, isActive: false });
    const future = await createProject({ nextCheckAt: FUTURE });

    const first = await jobs.runTick();
    const second = await jobs.runTick();

    expect(first).toMatchObject({ due: 2, enqueued: 2 });
    expect(second).toMatchObject({ due: 2, enqueued: 0 });
    const queued = (await checkJobsFor([due.id, dueNow.id, paused.id, future.id])).filter(
      (job) => job.state === 'created',
    );
    expect(queued.map((job) => job.data.projectId).sort()).toEqual([due.id, dueNow.id].sort());
  });

  it('stores the tick time in the database', async () => {
    const { tickAt } = await jobs.runTick();

    const row = await prisma.systemState.findUniqueOrThrow({
      where: { key: 'schedulerLastTickAt' },
    });
    expect(row.value).toEqual(tickAt);
  });

  it('runs checks in parallel within the concurrency limit, and a slow target does not hold up the rest', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const server = await startServer((req, res) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const delay = req.url === '/slow' ? 8000 : 150;
      setTimeout(() => {
        inFlight -= 1;
        res.end('ok');
      }, delay);
    });

    const slow = await createProject({
      healthCheckUrl: server.url('/slow'),
      timeoutMs: 5000,
      nextCheckAt: PAST,
    });
    const fast = await Promise.all(
      Array.from({ length: 5 }, () =>
        createProject({ healthCheckUrl: server.url('/fast'), nextCheckAt: PAST }),
      ),
    );

    await jobs.runTick();
    await jobs.checkQueue.registerWorker();

    await waitFor(
      async () => (await prisma.monitoringCheck.count({ where: { projectId: slow.id } })) === 1,
    );

    const slowCheck = (await checksOf(slow.id))[0];
    expect(slowCheck).toMatchObject({ status: 'DOWN', errorType: 'TIMEOUT', trigger: 'SCHEDULED' });
    expect(slowCheck.jobId).toEqual(expect.any(String));

    for (const project of fast) {
      const [check] = await checksOf(project.id);
      expect(check).toMatchObject({ status: 'UP', trigger: 'SCHEDULED' });
      expect(check.checkedAt.getTime()).toBeLessThan(slowCheck.checkedAt.getTime());
    }
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBeGreaterThan(1);
  });

  it('retries a failed job once and ends with exactly one check row', async () => {
    const server = await startServer((_req, res) => res.end('ok'));
    const project = await createProject({ healthCheckUrl: server.url('/'), nextCheckAt: PAST });
    const original = prisma.project.findUnique.bind(prisma.project);
    vi.spyOn(prisma.project, 'findUnique')
      .mockRejectedValueOnce(new Error('connection terminated unexpectedly'))
      .mockImplementation(original as never);

    await jobs.runTick();
    await jobs.checkQueue.registerWorker();

    await waitFor(async () => {
      const [job] = await checkJobsFor([project.id]);
      return job?.state === 'completed';
    }, 20_000);

    const [job] = await checkJobsFor([project.id]);
    expect(job.retryCount).toBe(1);
    expect(await checksOf(project.id)).toHaveLength(1);
  });

  it('never records a second row for the same job id', async () => {
    const server = await startServer((_req, res) => res.end('ok'));
    const project = await createProject({ healthCheckUrl: server.url('/') });

    await jobs.processCheckJob({ projectId: project.id }, { id: 'job-duplicate-test' });
    await jobs.processCheckJob({ projectId: project.id }, { id: 'job-duplicate-test' });

    const checks = await checksOf(project.id);
    expect(checks).toHaveLength(1);
    expect(checks[0].jobId).toBe('job-duplicate-test');
    expect(
      (await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).totalChecks,
    ).toBe(1);
  });

  it('writes nothing for a paused or deleted project', async () => {
    const paused = await createProject({ isActive: false });
    const deleted = await createProject();
    await prisma.project.delete({ where: { id: deleted.id } });

    await jobs.processCheckJob({ projectId: paused.id }, { id: 'job-paused' });
    await jobs.processCheckJob({ projectId: deleted.id }, { id: 'job-deleted' });

    expect(
      await prisma.monitoringCheck.count({ where: { projectId: { in: [paused.id, deleted.id] } } }),
    ).toBe(0);
  });
});
