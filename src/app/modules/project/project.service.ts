import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { configs } from '../../configs/index.js';
import { prisma } from '../../lib/prisma.js';
import type { TErrorSources } from '../../types/error.js';
import { AppError } from '../../utils/app_error.js';
import type { JwtPayloadType } from '../../utils/JWT.js';
import { checkUrl, SSRF_REASON_MESSAGES } from '../../utils/ssrf.js';
import { checkProject } from '../monitoring/monitoring.service.js';
import {
  CHECK_PUBLIC_SELECT,
  PROJECT_PUBLIC_SELECT,
  RESPONSE_TIME_POINT_CAP,
  RESPONSE_TIME_RANGES,
  STATS_WINDOW_HOURS,
  TARGET_FIELDS,
  UPTIME_RANGES,
} from './project.constant.js';
import { bodyRuleIssue } from './project.validation.js';
import type {
  TCreateProjectInput,
  TListChecksQuery,
  TListProjectsQuery,
  TResponseTimesQuery,
  TUpdateProjectInput,
  TUptimeQuery,
} from './project.validation.js';

const DUPLICATE_NAME = 'A project with this name already exists';

const ownerOf = (req: Request): string => (req.user as JwtPayloadType).accountId;

const duplicateNameError = () =>
  new AppError(DUPLICATE_NAME, 409, [{ path: 'name', message: DUPLICATE_NAME }]);

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Every URL the server may fetch passes the full SSRF check before it is stored. */
const assertUrlsAllowed = async (urls: Partial<Record<'liveUrl' | 'healthCheckUrl', string>>) => {
  const entries = Object.entries(urls).filter(([, value]) => value !== undefined) as Array<
    [string, string]
  >;
  const results = await Promise.all(entries.map(([, url]) => checkUrl(url)));

  const errorSources: TErrorSources = results.flatMap((result, index) =>
    result.allowed
      ? []
      : [{ path: entries[index][0], message: SSRF_REASON_MESSAGES[result.reason] }],
  );

  if (errorSources.length) {
    throw new AppError('This URL cannot be monitored', 422, errorSources);
  }
};

const assertNameAvailable = async (ownerId: string, name: string, exceptId?: string) => {
  const existing = await prisma.project.findFirst({
    where: { ownerId, name, ...(exceptId && { id: { not: exceptId } }) },
    select: { id: true },
  });
  if (existing) throw duplicateNameError();
};

const findOwnedOrThrow = async (ownerId: string, id: string) => {
  const project = await prisma.project.findFirst({
    where: { id, ownerId },
    select: PROJECT_PUBLIC_SELECT,
  });
  if (!project) throw new AppError('Project not found', 404);
  return project;
};

const create_project_into_db = async (req: Request) => {
  const ownerId = ownerOf(req);
  const payload = req.body as TCreateProjectInput;

  await assertUrlsAllowed({ liveUrl: payload.liveUrl, healthCheckUrl: payload.healthCheckUrl });
  await assertNameAvailable(ownerId, payload.name);

  try {
    return await prisma.project.create({
      data: {
        ...payload,
        ownerId,
        status: 'UNKNOWN',
        nextCheckAt: new Date(),
      },
      select: PROJECT_PUBLIC_SELECT,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateNameError();
    throw error;
  }
};

const NULLABLE_SORT_FIELDS = new Set(['lastCheckedAt', 'responseTimeMs']);

const list_projects_from_db = async (req: Request) => {
  const ownerId = ownerOf(req);
  const { q, status, isActive, sortBy, order, page, limit } =
    req.query as unknown as TListProjectsQuery;

  const where: Prisma.ProjectWhereInput = {
    ownerId,
    ...(status && { status }),
    ...(isActive !== undefined && { isActive }),
    ...(q && {
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { liveUrl: { contains: q, mode: 'insensitive' } },
        { healthCheckUrl: { contains: q, mode: 'insensitive' } },
      ],
    }),
  };

  const orderBy: Prisma.ProjectOrderByWithRelationInput[] = [
    NULLABLE_SORT_FIELDS.has(sortBy)
      ? { [sortBy]: { sort: order, nulls: 'last' } }
      : { [sortBy]: order },
    { id: 'asc' },
  ];

  const [data, total] = await prisma.$transaction([
    prisma.project.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      select: PROJECT_PUBLIC_SELECT,
    }),
    prisma.project.count({ where }),
  ]);

  return { data: await withUptime24h(data), meta: { page, limit, total } };
};

/** Two decimals, or null when nothing was checked in the window. */
const uptimePercent = (successful: number, total: number): number | null =>
  total ? Math.round((successful / total) * 10000) / 100 : null;

/**
 * Adds `uptime24h` to a page of projects with one grouped query for the whole
 * page, never one query per project.
 */
const withUptime24h = async <T extends { id: string }>(projects: T[]) => {
  if (!projects.length) return [];
  const since = new Date(Date.now() - UPTIME_RANGES['24h']);

  const groups = await prisma.monitoringCheck.groupBy({
    by: ['projectId', 'status'],
    where: {
      projectId: { in: projects.map((project) => project.id) },
      target: 'HEALTH',
      checkedAt: { gte: since },
    },
    _count: { _all: true },
  });

  const counts = new Map<string, { total: number; up: number }>();
  for (const group of groups) {
    const entry = counts.get(group.projectId) ?? { total: 0, up: 0 };
    entry.total += group._count._all;
    if (group.status === 'UP') entry.up += group._count._all;
    counts.set(group.projectId, entry);
  }

  return projects.map((project) => {
    const entry = counts.get(project.id);
    return { ...project, uptime24h: entry ? uptimePercent(entry.up, entry.total) : null };
  });
};

const get_project_from_db = async (req: Request) =>
  findOwnedOrThrow(ownerOf(req), req.params.id as string);

const update_project_into_db = async (req: Request) => {
  const ownerId = ownerOf(req);
  const id = req.params.id as string;
  const payload = req.body as TUpdateProjectInput;
  const current = await findOwnedOrThrow(ownerId, id);

  // Compared with the stored values: sending an unchanged value is not a change.
  const changed = <K extends keyof TUpdateProjectInput>(key: K) =>
    payload[key] !== undefined && payload[key] !== current[key as keyof typeof current];

  await assertUrlsAllowed({
    ...(changed('liveUrl') && { liveUrl: payload.liveUrl }),
    ...(changed('healthCheckUrl') && { healthCheckUrl: payload.healthCheckUrl }),
  });
  if (changed('name')) await assertNameAvailable(ownerId, payload.name as string, id);

  // Both-or-neither is judged on the values the project will end up with.
  const bodyIssue = bodyRuleIssue(
    payload.expectedResponseField !== undefined
      ? payload.expectedResponseField
      : current.expectedResponseField,
    payload.expectedResponseValue !== undefined
      ? payload.expectedResponseValue
      : current.expectedResponseValue,
  );
  if (bodyIssue) {
    throw new AppError('Validation Error', 400, [bodyIssue]);
  }

  const now = new Date();
  const targetChanged = TARGET_FIELDS.some((field) => changed(field));
  const resumed = payload.isActive === true && !current.isActive;
  const liveTurnedOn = payload.monitorLiveUrl === true && !current.monitorLiveUrl;

  // A shorter interval takes effect soon: the next check moves no later than
  // now + the new interval. The status is kept.
  let intervalNextCheckAt: Date | undefined;
  if (changed('intervalMinutes')) {
    const soonest = new Date(now.getTime() + (payload.intervalMinutes as number) * 60_000);
    intervalNextCheckAt =
      current.nextCheckAt && current.nextCheckAt < soonest ? current.nextCheckAt : soonest;
  }

  try {
    return await prisma.project.update({
      where: { id },
      data: {
        ...payload,
        ...(intervalNextCheckAt && { nextCheckAt: intervalNextCheckAt }),
        ...(targetChanged && { status: 'UNKNOWN', consecutiveFailures: 0, nextCheckAt: now }),
        ...(resumed && { nextCheckAt: now }),
        // A newly monitored live URL starts from UNKNOWN, like a new project.
        ...(liveTurnedOn && {
          liveStatus: 'UNKNOWN',
          liveStatusCode: null,
          liveResponseTimeMs: null,
          liveLastErrorMessage: null,
          liveLastCheckedAt: null,
        }),
      },
      select: PROJECT_PUBLIC_SELECT,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateNameError();
    throw error;
  }
};

const delete_project_from_db = async (req: Request) => {
  const ownerId = ownerOf(req);
  const id = req.params.id as string;
  await findOwnedOrThrow(ownerId, id);

  // Check history goes with it through the `onDelete: Cascade` relation.
  await prisma.project.delete({ where: { id } });
  return null;
};

/**
 * "Check now". Rate limited per project from the time of its last manual check,
 * which lives in the database so the cooldown holds across replicas. Works for
 * paused projects without resuming them.
 */
const check_project_now = async (req: Request) => {
  const ownerId = ownerOf(req);
  const id = req.params.id as string;
  await findOwnedOrThrow(ownerId, id);

  const cooldownMs = configs.monitor.manual_check_cooldown_sec * 1000;
  const lastManual = await prisma.monitoringCheck.findFirst({
    where: { projectId: id, trigger: 'MANUAL', target: 'HEALTH' },
    orderBy: { checkedAt: 'desc' },
    select: { checkedAt: true },
  });

  if (lastManual) {
    const remainingMs = lastManual.checkedAt.getTime() + cooldownMs - Date.now();
    if (remainingMs > 0) {
      const seconds = Math.ceil(remainingMs / 1000);
      throw new AppError(
        `This project was checked manually a moment ago. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`,
        429,
      );
    }
  }

  const result = await checkProject(id, 'MANUAL');
  if (result.skipped) throw new AppError('Project not found', 404);

  const {
    id: checkId,
    projectId,
    status,
    statusCode,
    responseTimeMs,
    errorType,
    errorMessage,
    trigger,
    target,
    checkedAt,
  } = result.check;
  const { transition } = result;
  const project = await findOwnedOrThrow(ownerId, id);

  return {
    check: {
      id: checkId,
      projectId,
      status,
      statusCode,
      responseTimeMs,
      errorType,
      errorMessage,
      trigger,
      target,
      checkedAt,
      transition,
    },
    project,
  };
};

/** Check history, newest first. Page and total come from one transaction, so they agree. */
const list_checks_from_db = async (req: Request) => {
  const id = req.params.id as string;
  await findOwnedOrThrow(ownerOf(req), id);
  const { page, limit, status, from, to, target } = req.query as unknown as TListChecksQuery;

  const where: Prisma.MonitoringCheckWhereInput = {
    projectId: id,
    target,
    ...(status && { status }),
    ...((from || to) && { checkedAt: { ...(from && { gte: from }), ...(to && { lte: to }) } }),
  };

  const [data, total] = await prisma.$transaction([
    prisma.monitoringCheck.findMany({
      where,
      // Served by the (projectId, checkedAt DESC) index.
      orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: CHECK_PUBLIC_SELECT,
    }),
    prisma.monitoringCheck.count({ where }),
  ]);

  // `transition` (WENT_DOWN / RECOVERED / null) replaces the nested event.
  return {
    data: data.map(({ event, ...check }) => ({ ...check, transition: event?.transition ?? null })),
    meta: { page, limit, total },
  };
};

type TStatsRow = {
  totalChecks: bigint;
  successfulChecks: bigint;
  failedChecks: bigint;
  avgResponseTimeMs: number | null;
};

/** Last 24 hours, computed by one aggregate query on the (projectId, checkedAt) index. */
const get_project_stats_from_db = async (req: Request) => {
  const id = req.params.id as string;
  await findOwnedOrThrow(ownerOf(req), id);
  const since = new Date(Date.now() - STATS_WINDOW_HOURS * 60 * 60 * 1000);

  const [row] = await prisma.$queryRaw<TStatsRow[]>`
    SELECT
      COUNT(*) AS "totalChecks",
      COUNT(*) FILTER (WHERE "status" = 'UP') AS "successfulChecks",
      COUNT(*) FILTER (WHERE "status" = 'DOWN') AS "failedChecks",
      ROUND(AVG("responseTimeMs") FILTER (WHERE "status" = 'UP'))::integer AS "avgResponseTimeMs"
    FROM "MonitoringCheck"
    WHERE "projectId" = ${id} AND "target" = 'HEALTH' AND "checkedAt" >= ${since}`;

  return {
    windowHours: STATS_WINDOW_HOURS,
    totalChecks: Number(row?.totalChecks ?? 0),
    successfulChecks: Number(row?.successfulChecks ?? 0),
    failedChecks: Number(row?.failedChecks ?? 0),
    avgResponseTimeMs: row?.avgResponseTimeMs ?? null,
  };
};

type TUptimeRow = { totalChecks: bigint; successfulChecks: bigint };

/**
 * Uptime over a window, from the check history (not the lifetime counters on
 * Project, which the retention job does not cut down). One aggregate on the
 * (projectId, checkedAt) index.
 */
const get_project_uptime_from_db = async (req: Request) => {
  const id = req.params.id as string;
  await findOwnedOrThrow(ownerOf(req), id);
  const { range } = req.query as unknown as TUptimeQuery;

  const to = new Date();
  const from = new Date(to.getTime() - UPTIME_RANGES[range]);

  const [row] = await prisma.$queryRaw<TUptimeRow[]>`
    SELECT
      COUNT(*) AS "totalChecks",
      COUNT(*) FILTER (WHERE "status" = 'UP') AS "successfulChecks"
    FROM "MonitoringCheck"
    WHERE "projectId" = ${id} AND "target" = 'HEALTH' AND "checkedAt" >= ${from} AND "checkedAt" <= ${to}`;

  const totalChecks = Number(row?.totalChecks ?? 0);
  const successfulChecks = Number(row?.successfulChecks ?? 0);

  return {
    range,
    from,
    to,
    totalChecks,
    successfulChecks,
    uptimePercent: uptimePercent(successfulChecks, totalChecks),
  };
};

type THourBucketRow = {
  bucketStart: Date;
  avgResponseTimeMs: number | null;
  checks: bigint;
  failedChecks: bigint;
};

/**
 * Points for the response-time chart, oldest first. `bucket=hour` groups them
 * in SQL; either way at most RESPONSE_TIME_POINT_CAP points (the newest) come back.
 */
const get_response_times_from_db = async (req: Request) => {
  const id = req.params.id as string;
  await findOwnedOrThrow(ownerOf(req), id);
  const { range, bucket } = req.query as unknown as TResponseTimesQuery;

  const to = new Date();
  const from = new Date(to.getTime() - RESPONSE_TIME_RANGES[range]);

  if (bucket === 'hour') {
    const rows = await prisma.$queryRaw<THourBucketRow[]>`
      SELECT * FROM (
        SELECT
          date_trunc('hour', "checkedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS "bucketStart",
          ROUND(AVG("responseTimeMs"))::integer AS "avgResponseTimeMs",
          COUNT(*) AS "checks",
          COUNT(*) FILTER (WHERE "status" = 'DOWN') AS "failedChecks"
        FROM "MonitoringCheck"
        WHERE "projectId" = ${id} AND "target" = 'HEALTH' AND "checkedAt" >= ${from} AND "checkedAt" <= ${to}
        GROUP BY 1
        ORDER BY 1 DESC
        LIMIT ${RESPONSE_TIME_POINT_CAP}
      ) AS buckets
      ORDER BY "bucketStart" ASC`;

    return {
      range,
      bucket,
      from,
      to,
      points: rows.map((row) => ({
        bucketStart: row.bucketStart,
        avgResponseTimeMs: row.avgResponseTimeMs,
        checks: Number(row.checks),
        failedChecks: Number(row.failedChecks),
      })),
    };
  }

  const newestFirst = await prisma.monitoringCheck.findMany({
    where: { projectId: id, target: 'HEALTH', checkedAt: { gte: from, lte: to } },
    orderBy: { checkedAt: 'desc' },
    take: RESPONSE_TIME_POINT_CAP,
    select: { checkedAt: true, responseTimeMs: true, status: true, statusCode: true },
  });

  return { range, bucket, from, to, points: newestFirst.reverse() };
};

export const project_services = {
  create_project_into_db,
  list_projects_from_db,
  get_project_from_db,
  update_project_into_db,
  delete_project_from_db,
  check_project_now,
  list_checks_from_db,
  get_project_stats_from_db,
  get_project_uptime_from_db,
  get_response_times_from_db,
};
