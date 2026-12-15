import { beforeEach, vi } from 'vitest';

/**
 * Global test wiring. Only the edges of the app are replaced — Postgres, the
 * job queue and the logger — so every request still runs through the real
 * router, middlewares, validators, controllers and services.
 *
 * `vi.mock` calls in a setup file apply to every test file, which keeps the
 * individual tests free of boilerplate.
 */

vi.mock('../../src/app/lib/prisma.js', async () => {
  const { prismaMock } = await import('../mocks/prisma.mock.js');
  return { prisma: prismaMock };
});

vi.mock('../../src/app/lib/logger.js', async () => {
  const { loggerMock } = await import('../mocks/logger.mock.js');
  return { logger: loggerMock };
});

// Nothing in a route test should be able to reach pg-boss directly.
vi.mock('../../src/app/queues/pg_boss.js', () => ({
  getBoss: vi.fn(async () => {
    throw new Error('pg-boss must not be used in tests');
  }),
  stopBoss: vi.fn(async () => undefined),
}));

beforeEach(async () => {
  const { resetPrismaMock } = await import('../mocks/prisma.mock.js');
  resetPrismaMock();
});
