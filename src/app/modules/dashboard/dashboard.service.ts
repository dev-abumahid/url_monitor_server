import type { Request } from 'express';
import { configs } from '../../configs/index.js';
import { prisma } from '../../lib/prisma.js';
import type { JwtPayloadType } from '../../utils/JWT.js';
import { getSystemState, SYSTEM_STATE_KEYS } from '../monitoring/system_state.service.js';

type TSummaryRow = {
  total: bigint;
  up: bigint;
  down: bigint;
  unknown: bigint;
  degraded: bigint;
  paused: bigint;
  avgResponseTimeMs: number | null;
};

/**
 * Counters for the dashboard cards, in one aggregate query. A paused project
 * keeps its last status in the database, so it is counted only as paused.
 */
const get_summary_from_db = async (req: Request) => {
  const ownerId = (req.user as JwtPayloadType).accountId;

  const [[row], lastSchedulerRunAt] = await Promise.all([
    prisma.$queryRaw<TSummaryRow[]>`
      SELECT
        COUNT(*) AS "total",
        COUNT(*) FILTER (WHERE "isActive" AND "status" = 'UP') AS "up",
        COUNT(*) FILTER (WHERE "isActive" AND "status" = 'DOWN') AS "down",
        COUNT(*) FILTER (WHERE "isActive" AND "status" = 'UNKNOWN') AS "unknown",
        COUNT(*) FILTER (WHERE "isActive" AND "status" = 'DEGRADED') AS "degraded",
        COUNT(*) FILTER (WHERE NOT "isActive") AS "paused",
        ROUND(AVG("responseTimeMs") FILTER (WHERE "isActive" AND "status" = 'UP'))::integer
          AS "avgResponseTimeMs"
      FROM "Project"
      WHERE "ownerId" = ${ownerId}`,
    getSystemState(SYSTEM_STATE_KEYS.SCHEDULER_LAST_TICK_AT),
  ]);

  return {
    total: Number(row?.total ?? 0),
    up: Number(row?.up ?? 0),
    down: Number(row?.down ?? 0),
    unknown: Number(row?.unknown ?? 0),
    degraded: Number(row?.degraded ?? 0),
    paused: Number(row?.paused ?? 0),
    avgResponseTimeMs: row?.avgResponseTimeMs ?? null,
    lastSchedulerRunAt,
    failureThreshold: configs.monitor.failure_threshold,
  };
};

export const dashboard_services = {
  get_summary_from_db,
};
