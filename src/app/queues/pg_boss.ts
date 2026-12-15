import { PgBoss } from 'pg-boss';
import { configs } from '../configs/index.js';
import { logger } from '../lib/logger.js';

/**
 * pg-boss keeps every job in Postgres, so the app needs no Redis at all.
 * The instance is created lazily and `start()` is memoised, which means the
 * first caller installs the pg-boss schema and everyone else reuses it.
 */
let instance: PgBoss | null = null;
let starting: Promise<PgBoss> | null = null;

const createBoss = (): PgBoss => {
  if (!configs.db_url) {
    throw new Error('DATABASE_URL is required to start the job queue');
  }

  const boss = new PgBoss({
    connectionString: configs.db_url,
    schema: configs.queue.schema,
    max: configs.queue.max_connections,
    // Only instances that run the monitor take part in cron passes.
    schedule: configs.monitor.enabled,
    // Look for due schedules every 10 s instead of 30 s, so a tick fires close
    // to its slot (one tiny query per pass).
    cronMonitorIntervalSeconds: 10,
    ssl: {
      rejectUnauthorized: false,
    },
  });

  // Without a listener pg-boss emits unhandled 'error' events and kills the process.
  boss.on('error', (error) => logger.error(error, 'pg-boss error'));
  boss.on('warning', (warning) => logger.warn(warning, 'pg-boss warning'));

  return boss;
};

export const getBoss = async (): Promise<PgBoss> => {
  if (instance) return instance;

  if (!starting) {
    starting = (async () => {
      const boss = createBoss();
      await boss.start();
      instance = boss;
      logger.info(`Job queue connected (schema: ${configs.queue.schema})`);
      return boss;
    })().catch((error) => {
      // Let the next call retry instead of caching a rejected promise forever.
      starting = null;
      throw error;
    });
  }

  return starting;
};

/**
 * Stops fetching new jobs, waits up to `timeoutMs` for running jobs to finish,
 * then closes the connection pool.
 */
export const stopBoss = async (timeoutMs = 30_000): Promise<void> => {
  if (!instance) return;
  const boss = instance;
  instance = null;
  starting = null;
  await boss.stop({ graceful: true, close: true, timeout: timeoutMs });
  logger.info('Job queue stopped');
};
