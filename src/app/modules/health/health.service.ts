import { configs } from '../../configs/index.js';
import { cronIntervalMs } from '../../utils/cron.js';
import { getSystemState, SYSTEM_STATE_KEYS } from '../monitoring/system_state.service.js';

const DATABASE_TIMEOUT_MS = 2000;
const startedAt = Date.now();

type TDatabaseRead = { reachable: true; lastTickAt: Date | null } | { reachable: false };

/** One small query answers both questions: is the database up, and when did the scheduler tick. */
const readLastTick = async (): Promise<TDatabaseRead> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Database check timed out')), DATABASE_TIMEOUT_MS);
  });

  try {
    const lastTickAt = await Promise.race([
      getSystemState(SYSTEM_STATE_KEYS.SCHEDULER_LAST_TICK_AT),
      timeout,
    ]);
    return { reachable: true, lastTickAt };
  } catch {
    return { reachable: false };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * The scheduler counts as stuck when it missed two tick slots in a row, or when
 * it never ticked although the app has been up longer than one slot.
 */
export const isSchedulerStale = (lastTickAt: Date | null, now = Date.now()): boolean => {
  const interval = cronIntervalMs(configs.monitor.cron, new Date(now));
  if (!lastTickAt) return now - startedAt > interval;
  return now - lastTickAt.getTime() > 2 * interval;
};

const get_health = async () => {
  const database = await readLastTick();
  const timestamp = new Date().toISOString();

  if (!database.reachable) {
    return {
      healthy: false,
      report: {
        status: 'degraded',
        database: 'disconnected',
        schedulerLastTickAt: null as string | null,
        timestamp,
      },
    };
  }

  return {
    // A stuck scheduler is reported, but the API itself still answers (HTTP 200).
    healthy: true,
    report: {
      status: isSchedulerStale(database.lastTickAt) ? 'degraded' : 'ok',
      database: 'connected',
      schedulerLastTickAt: database.lastTickAt?.toISOString() ?? null,
      timestamp,
    },
  };
};

export const health_service = {
  get_health,
};
