import { afterAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.CHECK_RETENTION_DAYS = '1';
});

const { prisma } = await import('../../src/app/lib/prisma.js');
const { runCleanup } = await import('../../src/app/modules/monitoring/monitoring.jobs.js');
const { checksOf, cleanDatabase, createProject, hasTestDatabase, reloadProject } =
  await import('./helpers.js');

const HOUR = 60 * 60 * 1000;

describe.skipIf(!hasTestDatabase)('runCleanup (T-BE-07)', () => {
  afterAll(cleanDatabase);

  it('deletes rows older than the retention window and keeps the rest and the counters', async () => {
    const now = new Date();
    const project = await createProject({ totalChecks: 3, successfulChecks: 2, failedChecks: 1 });
    const at = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * HOUR);
    await prisma.monitoringCheck.createMany({
      data: [48, 25, 23, 1].map((hoursAgo) => ({
        projectId: project.id,
        status: 'UP' as const,
        trigger: 'SCHEDULED' as const,
        checkedAt: at(hoursAgo),
      })),
    });

    const result = await runCleanup(now);

    expect(result.deleted).toBeGreaterThanOrEqual(2);
    expect((await checksOf(project.id)).map((check) => check.checkedAt)).toEqual([at(23), at(1)]);
    expect(await reloadProject(project.id)).toMatchObject({
      totalChecks: 3,
      successfulChecks: 2,
      failedChecks: 1,
    });
  });

  it('uses an index instead of scanning the whole table', async () => {
    await prisma.$executeRawUnsafe('SET enable_seqscan = off');
    const plan = await prisma.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(
      `EXPLAIN SELECT "id" FROM "MonitoringCheck" WHERE "checkedAt" < now() - interval '1 day' LIMIT 5000`,
    );
    await prisma.$executeRawUnsafe('SET enable_seqscan = on');

    expect(plan.map((row) => row['QUERY PLAN']).join('\n')).toContain(
      'MonitoringCheck_checkedAt_idx',
    );
  });
});
