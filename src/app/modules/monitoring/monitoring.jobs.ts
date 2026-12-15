import type { Job } from 'pg-boss';
import { configs } from '../../configs/index.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { defineQueue } from '../../queues/define_queue.js';
import { cronIntervalMs } from '../../utils/cron.js';
import { getBoss } from '../../queues/pg_boss.js';
import { QUEUE_NAMES } from '../../queues/queue_names.js';
import { checkProject } from './monitoring.service.js';
import { setSystemState, SYSTEM_STATE_KEYS } from './system_state.service.js';

export const CLEANUP_CRON = '0 3 * * *';
export const CLEANUP_BATCH_SIZE = 5000;

export type TCheckJob = { projectId: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One `monitor-check` job per project. The `exclusive` policy with the project
 * id as singleton key allows only one queued-or-active job per project, so a
 * slow project is never enqueued twice by overlapping ticks.
 *
 * At most one retry, and only for our own failures (a thrown error such as a
 * lost database connection). A target that is down is a recorded result, not
 * a job error. Retries stay idempotent through the unique
 * `MonitoringCheck.jobId`: a retry of an already recorded job writes nothing.
 */
export const processCheckJob = async ({ projectId }: TCheckJob, job: Pick<Job, 'id'>) => {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { isActive: true },
  });

  if (!project || !project.isActive) {
    logger.info(
      { projectId, jobId: job.id, reason: project ? 'paused' : 'deleted' },
      'Scheduled check skipped',
    );
    return;
  }

  const alreadyRecorded = await prisma.monitoringCheck.findUnique({
    where: { jobId: job.id },
    select: { id: true },
  });
  if (alreadyRecorded) {
    logger.info({ projectId, jobId: job.id }, 'Scheduled check already recorded, retry ignored');
    return;
  }

  await checkProject(projectId, 'SCHEDULED', { jobId: job.id });
};

export const checkQueue = defineQueue<TCheckJob>({
  name: QUEUE_NAMES.MONITOR_CHECK,
  queueOptions: {
    policy: 'exclusive',
    retryLimit: 1,
    retryDelay: 5,
    // Longest check (30 s timeout) plus database work, with room to spare.
    expireInSeconds: 120,
  },
  // Each worker slot waits one polling interval between jobs, so a short one
  // keeps a tick's backlog draining quickly.
  workOptions: { localConcurrency: configs.monitor.concurrency, pollingIntervalSeconds: 1 },
  handler: processCheckJob,
});

/**
 * The scheduler tick: finds the projects that are due and enqueues one check
 * per project. It never runs checks itself, so one slow target cannot delay
 * the others. Due-based selection means overdue projects are picked up after a
 * restart, and `nextCheckAt` is advanced by the check recorder, not here.
 *
 * A check is recorded a little after its tick (queueing, the request itself),
 * so `nextCheckAt` lands a little after the next slot. Counting everything due
 * before the midpoint to the next tick as due now rounds to the nearest slot;
 * a strict `<= now` would skip every other tick when the interval equals the
 * tick period.
 */
export const runTick = async () => {
  const startedAt = performance.now();
  const tickAt = new Date();
  const dueBefore = new Date(tickAt.getTime() + cronIntervalMs(configs.monitor.cron, tickAt) / 2);

  const due = await prisma.project.findMany({
    where: {
      isActive: true,
      OR: [{ nextCheckAt: { lte: dueBefore } }, { nextCheckAt: null }],
    },
    select: { id: true },
    orderBy: { nextCheckAt: 'asc' },
  });

  const jobIds = await Promise.all(
    due.map(({ id }) => checkQueue.send({ projectId: id }, { singletonKey: id })),
  );
  const enqueued = jobIds.filter(Boolean).length;

  await setSystemState(SYSTEM_STATE_KEYS.SCHEDULER_LAST_TICK_AT, tickAt);

  const durationMs = Math.round(performance.now() - startedAt);
  logger.info({ tickAt, due: due.length, enqueued, durationMs }, 'Scheduler tick');
  return { tickAt, dueBefore, due: due.length, enqueued, durationMs };
};

export const tickQueue = defineQueue<object>({
  name: QUEUE_NAMES.MONITOR_TICK,
  queueOptions: { policy: 'short', retryLimit: 1, retryDelay: 10, expireInSeconds: 300 },
  handler: async () => {
    await runTick();
  },
});

/**
 * Deletes check history older than `CHECK_RETENTION_DAYS`, in batches so no
 * statement holds locks for long. Project counters are lifetime totals and are
 * not touched.
 */
export const runCleanup = async (now = new Date()) => {
  const startedAt = performance.now();
  const cutoff = new Date(now.getTime() - configs.monitor.check_retention_days * DAY_MS);
  let deleted = 0;

  for (;;) {
    const batch = await prisma.$executeRaw`
      DELETE FROM "MonitoringCheck"
      WHERE "id" IN (
        SELECT "id" FROM "MonitoringCheck"
        WHERE "checkedAt" < ${cutoff}
        LIMIT ${CLEANUP_BATCH_SIZE}
      )`;
    deleted += batch;
    if (batch < CLEANUP_BATCH_SIZE) break;
  }

  const durationMs = Math.round(performance.now() - startedAt);
  logger.info({ cutoff, deleted, durationMs }, 'Check history cleanup');
  return { cutoff, deleted, durationMs };
};

export const cleanupQueue = defineQueue<object>({
  name: QUEUE_NAMES.MONITOR_CLEANUP,
  queueOptions: { policy: 'short', retryLimit: 2, retryDelay: 60, expireInSeconds: 900 },
  handler: async () => {
    await runCleanup();
  },
});

export const monitoringQueues = [tickQueue, checkQueue, cleanupQueue];

/**
 * Stored in Postgres by pg-boss. Every instance started with scheduling on
 * competes for one claim per cron pass, so each slot fires once no matter how
 * many replicas run. `missed: 'once'` sends a single catch-up tick after the
 * scheduler was down.
 */
export const registerSchedules = async () => {
  const boss = await getBoss();
  await Promise.all([tickQueue.ensure(), cleanupQueue.ensure()]);
  await boss.schedule(QUEUE_NAMES.MONITOR_TICK, configs.monitor.cron, null, {
    tz: 'UTC',
    missed: 'once',
  });
  await boss.schedule(QUEUE_NAMES.MONITOR_CLEANUP, CLEANUP_CRON, null, { tz: 'UTC' });
  logger.info(
    { tick: configs.monitor.cron, cleanup: CLEANUP_CRON },
    'Monitoring schedules registered',
  );
};
