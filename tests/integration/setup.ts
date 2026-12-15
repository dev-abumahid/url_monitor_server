import { afterAll, vi } from 'vitest';

/**
 * Integration tests use the real Prisma client against `TEST_DATABASE_URL`.
 * Only the logger and the job queue are replaced.
 */

vi.mock('../../src/app/lib/logger.js', async () => {
  const { loggerMock } = await import('../mocks/logger.mock.js');
  return { logger: loggerMock };
});

vi.mock('../../src/app/queues/pg_boss.js', () => ({
  getBoss: vi.fn(async () => {
    throw new Error('pg-boss must not be used in tests');
  }),
  stopBoss: vi.fn(async () => undefined),
}));

afterAll(async () => {
  if (!process.env.TEST_DATABASE_URL) return;
  const { prisma } = await import('../../src/app/lib/prisma.js');
  await prisma.$disconnect();
});
