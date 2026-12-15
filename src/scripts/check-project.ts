import { logger } from '../app/lib/logger.js';
import { prisma } from '../app/lib/prisma.js';
import { checkProject } from '../app/modules/monitoring/monitoring.service.js';

const projectId = process.argv[2];

const main = async () => {
  if (!projectId) {
    logger.error('Usage: npm run check:url -- <projectId>');
    process.exitCode = 1;
    return;
  }

  const result = await checkProject(projectId, 'MANUAL');

  if (result.skipped) {
    logger.warn({ projectId }, 'Project not found, nothing checked');
    process.exitCode = 1;
    return;
  }

  const { status, statusCode, responseTimeMs, errorType, errorMessage } = result.check;
  logger.info(
    { projectId, status, statusCode, responseTimeMs, errorType, errorMessage },
    'Check result',
  );
};

main()
  .catch((error) => {
    logger.error({ err: error }, 'Check failed');
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
