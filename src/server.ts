import type { Server } from 'node:http';
import { configs } from './app/configs/index.js';
import { logger } from './app/lib/logger.js';
import { prisma } from './app/lib/prisma.js';
import { stopBoss } from './app/queues/pg_boss.js';
import { startQueues } from './app/queues/workers.js';

let server: Server | undefined;
let shuttingDown = false;

/** Long enough for a check at the default timeout to finish and be recorded. */
const SHUTDOWN_GRACE_MS = Math.max(15_000, configs.monitor.default_timeout_ms + 5_000);

async function main() {
  const { default: app } = await import('./app.js');

  await prisma.$connect();
  await startQueues();

  server = app.listen(configs.port, '0.0.0.0', () => {
    logger.info(`Server is running on port ${configs.port}`);
  });
}

const shutdown = async (reason: string, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Shutting down (${reason}), grace period ${SHUTDOWN_GRACE_MS} ms...`);

  // Whatever hangs, the process is gone shortly after the grace period.
  setTimeout(() => {
    logger.error('Shutdown grace period exceeded, exiting');
    process.exit(exitCode);
  }, SHUTDOWN_GRACE_MS + 5_000).unref();

  logger.info('Closing the HTTP server');
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
    // Idle keep-alive sockets would otherwise hold the server open.
    server.closeIdleConnections();
  });

  // No new jobs are fetched; running checks finish and are recorded first.
  logger.info('Stopping the job queue and waiting for running jobs');
  await stopBoss(SHUTDOWN_GRACE_MS).catch((error) =>
    logger.error(error, 'Error stopping job queue:'),
  );

  logger.info('Disconnecting from the database');
  await prisma.$disconnect().catch((error) => logger.error(error, 'Error disconnecting prisma:'));

  logger.info('Shutdown complete');
  process.exit(exitCode);
};

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void shutdown(signal));
}

process.on('unhandledRejection', (reason) => {
  logger.error(reason, 'Unhandled rejection:');
  void shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  logger.error(error, 'Uncaught exception:');
  process.exit(1);
});

main().catch((error) => {
  logger.error(error, 'Error in main function:');
  process.exit(1);
});
