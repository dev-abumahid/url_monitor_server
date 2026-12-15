import type { Project } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/app/lib/prisma.js';

export const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);

/** A fresh owner and project per test, so counters never leak between tests. */
export const createProject = async (overrides: Partial<Project> = {}): Promise<Project> => {
  const owner = await prisma.account.create({
    data: { email: `owner-${randomUUID()}@example.com`, role: 'ADMIN' },
  });

  return prisma.project.create({
    data: {
      ownerId: owner.id,
      name: `Project ${randomUUID()}`,
      liveUrl: 'https://example.com',
      healthCheckUrl: 'https://example.com/health',
      ...overrides,
    },
  });
};

export const reloadProject = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

export const checksOf = (projectId: string) =>
  prisma.monitoringCheck.findMany({ where: { projectId }, orderBy: { checkedAt: 'asc' } });

export const cleanDatabase = async () => {
  await prisma.account.deleteMany({ where: { email: { startsWith: 'owner-' } } });
};
