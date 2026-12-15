import {
  Prisma,
  type CheckTrigger,
  type MonitoringCheck,
  type ProjectStatus,
  type StatusTransition,
} from '@prisma/client';
import { configs } from '../../configs/index.js';
import { prisma } from '../../lib/prisma.js';
import type { TCheckOutcome } from './monitoring.errors.js';

export type TRecordCheckInput = TCheckOutcome & {
  projectId: string;
  intervalMinutes: number;
  trigger: CheckTrigger;
  statusCode: number | null;
  responseTimeMs: number | null;
  checkedAt?: Date;
  /** pg-boss job id of a scheduled check (see `MonitoringCheck.jobId`). */
  jobId?: string;
  /** Defaults to `FAILURE_THRESHOLD`. */
  failureThreshold?: number;
};

export type TRecordCheckResult =
  | {
      recorded: true;
      check: MonitoringCheck;
      projectStatus: ProjectStatus;
      transition: StatusTransition | null;
      /** The StatusEvent written for `transition`, if any. */
      eventId: string | null;
      /** False when a retry found the check already saved (nothing new was written). */
      created: boolean;
    }
  | { recorded: false; reason: 'PROJECT_NOT_FOUND' };

type TLockedProject = { status: ProjectStatus; consecutiveFailures: number };

/**
 * The project status after a check (requirement §6.2, decision D-6):
 * - success → UP, failures reset;
 * - failure → DOWN once the failures in a row reach the threshold, or at once
 *   for a project that was never checked (UNKNOWN) or is already DOWN;
 * - otherwise DEGRADED.
 * A threshold of 1 is the Phase 1 behavior: every failure is DOWN.
 */
export const resolveProjectStatus = (
  previous: TLockedProject,
  checkPassed: boolean,
  threshold: number,
): { status: ProjectStatus; consecutiveFailures: number } => {
  if (checkPassed) return { status: 'UP', consecutiveFailures: 0 };

  const consecutiveFailures = previous.consecutiveFailures + 1;
  const down =
    consecutiveFailures >= threshold || previous.status === 'UNKNOWN' || previous.status === 'DOWN';
  return { status: down ? 'DOWN' : 'DEGRADED', consecutiveFailures };
};

/** WENT_DOWN when a project becomes DOWN, RECOVERED when it goes from DOWN to UP. */
export const resolveTransition = (
  from: ProjectStatus,
  to: ProjectStatus,
): StatusTransition | null => {
  if (to === 'DOWN' && from !== 'DOWN') return 'WENT_DOWN';
  if (from === 'DOWN' && to === 'UP') return 'RECOVERED';
  return null;
};

const isJobIdConflict = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002' &&
  JSON.stringify(error.meta ?? {}).includes('jobId');

const isNotFound = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  (error.code === 'P2025' || error.code === 'P2003');

class ProjectGone extends Error {}

/**
 * Writes one check, the matching project update and, on a state change, a
 * StatusEvent, all in a single transaction (§6.3). The project row is locked
 * first, so the previous status is read and replaced atomically and two
 * concurrent checks can never both record a recovery. The same `checkedAt`
 * is used everywhere.
 */
export const recordCheck = async (input: TRecordCheckInput): Promise<TRecordCheckResult> => {
  const checkedAt = input.checkedAt ?? new Date();
  const threshold = input.failureThreshold ?? configs.monitor.failure_threshold;
  const checkPassed = input.status === 'UP';

  try {
    return await prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<TLockedProject[]>`
        SELECT "status", "consecutiveFailures" FROM "Project"
        WHERE "id" = ${input.projectId}
        FOR UPDATE`;
      if (!locked) throw new ProjectGone();

      const next = resolveProjectStatus(locked, checkPassed, threshold);
      const transition = resolveTransition(locked.status, next.status);

      await tx.project.update({
        where: { id: input.projectId },
        data: {
          status: next.status,
          consecutiveFailures: next.consecutiveFailures,
          lastStatusCode: input.statusCode,
          responseTimeMs: input.responseTimeMs,
          lastCheckedAt: checkedAt,
          // Manual checks move the schedule too, which keeps it simple.
          nextCheckAt: new Date(checkedAt.getTime() + input.intervalMinutes * 60_000),
          totalChecks: { increment: 1 },
          ...(checkPassed
            ? { successfulChecks: { increment: 1 }, lastUpAt: checkedAt, lastErrorMessage: null }
            : {
                failedChecks: { increment: 1 },
                lastErrorMessage: input.errorMessage,
                ...(next.status === 'DOWN' && { lastDownAt: checkedAt }),
              }),
        },
        select: { id: true },
      });

      const check = await tx.monitoringCheck.create({
        data: {
          projectId: input.projectId,
          status: input.status,
          statusCode: input.statusCode,
          responseTimeMs: input.responseTimeMs,
          errorType: input.errorType,
          errorMessage: input.errorMessage,
          trigger: input.trigger,
          checkedAt,
          jobId: input.jobId,
        },
      });

      let eventId: string | null = null;
      if (transition) {
        const event = await tx.statusEvent.create({
          data: {
            projectId: input.projectId,
            checkId: check.id,
            transition,
            fromStatus: locked.status,
            toStatus: next.status,
            occurredAt: checkedAt,
          },
          select: { id: true },
        });
        eventId = event.id;
      }

      return {
        recorded: true as const,
        check,
        projectStatus: next.status,
        transition,
        eventId,
        created: true,
      };
    });
  } catch (error) {
    if (error instanceof ProjectGone || isNotFound(error)) {
      return { recorded: false, reason: 'PROJECT_NOT_FOUND' };
    }
    // A retried job whose first attempt was already saved: the unique jobId rolled
    // this attempt back (event included), so the stored rows stay the only ones.
    if (input.jobId && isJobIdConflict(error)) {
      const existing = await prisma.monitoringCheck.findUnique({
        where: { jobId: input.jobId },
        include: {
          project: { select: { status: true } },
          event: { select: { id: true, transition: true } },
        },
      });
      if (existing) {
        const { project, event, ...check } = existing;
        return {
          recorded: true,
          check,
          projectStatus: project.status,
          transition: event?.transition ?? null,
          eventId: event?.id ?? null,
          created: false,
        };
      }
    }
    throw error;
  }
};

export type TRecordLiveCheckInput = TCheckOutcome & {
  projectId: string;
  trigger: CheckTrigger;
  statusCode: number | null;
  responseTimeMs: number | null;
  checkedAt?: Date;
};

/**
 * Stores a live-URL check (target LIVE) and the project's live fields. It never
 * touches the main status, the counters, the schedule or the events (D-4).
 */
export const recordLiveCheck = async (
  input: TRecordLiveCheckInput,
): Promise<MonitoringCheck | null> => {
  const checkedAt = input.checkedAt ?? new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: input.projectId },
        data: {
          liveStatus: input.status,
          liveStatusCode: input.statusCode,
          liveResponseTimeMs: input.responseTimeMs,
          liveLastErrorMessage: input.status === 'UP' ? null : input.errorMessage,
          liveLastCheckedAt: checkedAt,
        },
        select: { id: true },
      });

      return tx.monitoringCheck.create({
        data: {
          projectId: input.projectId,
          target: 'LIVE',
          status: input.status,
          statusCode: input.statusCode,
          responseTimeMs: input.responseTimeMs,
          errorType: input.errorType,
          errorMessage: input.errorMessage,
          trigger: input.trigger,
          checkedAt,
        },
      });
    });
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
};
