import { configs } from '../app/configs/index.js';
import { logger } from '../app/lib/logger.js';
import { prisma } from '../app/lib/prisma.js';

/**
 * Development only: 200 paused projects with 90 days of history (one check
 * every 20 minutes, about 5% DOWN) for the admin account, to measure the read
 * endpoints. Re-running replaces the previous perf data.
 *
 *   npm run seed:perf [-- --projects 200 --days 90]
 */
const NAME_PREFIX = 'Perf ';
const CHECK_INTERVAL_MINUTES = 20;

const argValue = (name: string, fallback: number): number => {
  const index = process.argv.indexOf(`--${name}`);
  const value = index === -1 ? NaN : Number(process.argv[index + 1]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

const main = async () => {
  if (configs.env === 'production') {
    throw new Error('seed:perf must never run with NODE_ENV=production');
  }

  const projectCount = argValue('projects', 200);
  const days = argValue('days', 90);
  const email = configs.admin.email?.trim().toLowerCase();
  if (!email) throw new Error('ADMIN_EMAIL is required (run npm run seed:admin first)');

  const owner = await prisma.account.findUnique({ where: { email }, select: { id: true } });
  if (!owner) throw new Error(`No account for ADMIN_EMAIL, run npm run seed:admin first`);

  const startedAt = performance.now();
  const removed = await prisma.project.deleteMany({
    where: { ownerId: owner.id, name: { startsWith: NAME_PREFIX } },
  });
  logger.info({ removed: removed.count }, 'Removed previous perf projects');

  const now = new Date();
  const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  for (let index = 1; index <= projectCount; index += 1) {
    // Paused, so the scheduler never checks these fake URLs.
    const project = await prisma.project.create({
      data: {
        ownerId: owner.id,
        name: `${NAME_PREFIX}${String(index).padStart(3, '0')}`,
        liveUrl: `https://perf-${index}.example.com`,
        healthCheckUrl: `https://perf-${index}.example.com/health`,
        isActive: false,
      },
      select: { id: true },
    });

    // One set-based insert per project is much faster than batched createMany.
    await prisma.$executeRaw`
      INSERT INTO "MonitoringCheck"
        ("id", "projectId", "status", "statusCode", "responseTimeMs", "errorType", "errorMessage", "trigger", "checkedAt")
      SELECT
        gen_random_uuid()::text,
        ${project.id},
        CASE WHEN r < 0.05 THEN 'DOWN'::"CheckStatus" ELSE 'UP'::"CheckStatus" END,
        CASE WHEN r < 0.03 THEN 500 WHEN r < 0.05 THEN NULL ELSE 200 END,
        CASE WHEN r BETWEEN 0.03 AND 0.05 THEN NULL ELSE (80 + floor(random() * 900))::integer END,
        CASE WHEN r < 0.03 THEN 'UNEXPECTED_STATUS'::"CheckErrorType"
             WHEN r < 0.05 THEN 'TIMEOUT'::"CheckErrorType" END,
        CASE WHEN r < 0.03 THEN 'Expected 200, received 500 Internal Server Error'
             WHEN r < 0.05 THEN 'No response within 10 s' END,
        'SCHEDULED'::"CheckTrigger",
        t
      FROM (
        SELECT t, random() AS r
        FROM generate_series(${from}::timestamptz, ${now}::timestamptz, ${`${CHECK_INTERVAL_MINUTES} minutes`}::interval) AS t
      ) AS series`;

    // Bring the project row in line with the history it now has.
    await prisma.$executeRaw`
      UPDATE "Project" p SET
        "totalChecks" = s.total,
        "successfulChecks" = s.up,
        "failedChecks" = s.total - s.up,
        "lastCheckedAt" = s.last,
        "status" = s.last_status,
        "responseTimeMs" = s.last_ms,
        "lastStatusCode" = s.last_code
      FROM (
        SELECT
          COUNT(*)::integer AS total,
          COUNT(*) FILTER (WHERE "status" = 'UP')::integer AS up,
          MAX("checkedAt") AS last,
          (ARRAY_AGG("status"::text ORDER BY "checkedAt" DESC))[1]::"ProjectStatus" AS last_status,
          (ARRAY_AGG("responseTimeMs" ORDER BY "checkedAt" DESC))[1] AS last_ms,
          (ARRAY_AGG("statusCode" ORDER BY "checkedAt" DESC))[1] AS last_code
        FROM "MonitoringCheck" WHERE "projectId" = ${project.id}
      ) AS s
      WHERE p."id" = ${project.id}`;

    if (index % 20 === 0 || index === projectCount) {
      logger.info({ projects: index, of: projectCount }, 'Seeding perf data');
    }
  }

  await prisma.$executeRawUnsafe('ANALYZE "Project", "MonitoringCheck"');

  const checks = await prisma.monitoringCheck.count({
    where: { project: { ownerId: owner.id, name: { startsWith: NAME_PREFIX } } },
  });
  logger.info(
    { projects: projectCount, checks, durationMs: Math.round(performance.now() - startedAt) },
    'Perf data seeded',
  );
};

main()
  .catch((error) => {
    logger.error({ err: error }, 'seed:perf failed');
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
