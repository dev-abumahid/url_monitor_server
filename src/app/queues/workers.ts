import { configs } from '../configs/index.js';
import { logger } from '../lib/logger.js';
import {
  checkQueue,
  cleanupQueue,
  monitoringQueues,
  registerSchedules,
  tickQueue,
} from '../modules/monitoring/monitoring.jobs.js';
import { notificationQueue } from '../modules/notification/notification.dispatcher.js';
import { getBoss } from './pg_boss.js';

/**
 * Creates every queue, registers the schedules and starts the workers this
 * instance is responsible for. Called once while the server boots.
 *
 * - `MONITOR_ENABLED=false`: no schedules, no tick or cleanup handler here.
 * - `PG_BOSS_RUN_WORKERS=false`: API only, no job is processed here.
 */
export const startQueues = async (): Promise<void> => {
  await getBoss();
  await Promise.all([...monitoringQueues, notificationQueue].map((queue) => queue.ensure()));

  if (configs.monitor.enabled) {
    await registerSchedules();
  } else {
    logger.info('Monitoring is disabled for this process (MONITOR_ENABLED=false)');
  }

  if (!configs.queue.run_workers) {
    logger.info('Workers are disabled for this process, queues only created');
    return;
  }

  await Promise.all([checkQueue.registerWorker(), notificationQueue.registerWorker()]);
  if (configs.monitor.enabled) {
    await Promise.all([tickQueue.registerWorker(), cleanupQueue.registerWorker()]);
  }
  logger.info('All workers are running...');
};
