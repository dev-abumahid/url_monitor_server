import type {
  CheckTrigger,
  MonitoringCheck,
  ProjectStatus,
  StatusTransition,
} from '@prisma/client';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import type { TSsrfOptions } from '../../utils/ssrf.js';
import { runCheck } from './monitoring.checker.js';
import { classifyLiveResult, classifyResult } from './monitoring.errors.js';
import { enqueueNotificationsForEvent } from '../notification/notification.dispatcher.js';
import { recordCheck, recordLiveCheck } from './monitoring.recorder.js';

export type TCheckProjectResult =
  | {
      skipped: false;
      check: MonitoringCheck;
      projectStatus: ProjectStatus;
      transition: StatusTransition | null;
    }
  | { skipped: true; reason: 'PROJECT_NOT_FOUND' };

export type TCheckProjectOptions = {
  /** pg-boss job id for scheduled checks, which makes a retried job idempotent. */
  jobId?: string;
  /** Test seam: passed through to the SSRF check. Never set in application code. */
  ssrf?: TSsrfOptions;
};

/**
 * Runs one health check for a project and records the result.
 *
 * Used by the scheduler worker (`SCHEDULED`) and the manual check endpoint
 * (`MANUAL`). A failing target (timeout, DNS, 5xx, blocked address, ...) is a
 * normal `DOWN` result and never throws; only bugs and database errors do.
 * A project that no longer exists is reported as skipped, with nothing written.
 */
export const checkProject = async (
  projectId: string,
  trigger: CheckTrigger,
  options: TCheckProjectOptions = {},
): Promise<TCheckProjectResult> => {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      healthCheckUrl: true,
      method: true,
      expectedStatusCode: true,
      timeoutMs: true,
      intervalMinutes: true,
      expectedResponseField: true,
      expectedResponseValue: true,
      liveUrl: true,
      monitorLiveUrl: true,
    },
  });

  if (!project) {
    logger.info({ projectId, trigger }, 'Health check skipped: project not found');
    return { skipped: true, reason: 'PROJECT_NOT_FOUND' };
  }

  const bodyRule =
    project.expectedResponseField && project.expectedResponseValue !== null
      ? { field: project.expectedResponseField, value: project.expectedResponseValue }
      : null;

  // The body is only read when a rule needs it.
  const raw = await runCheck({
    url: project.healthCheckUrl,
    method: project.method,
    timeoutMs: project.timeoutMs,
    readBody: Boolean(bodyRule),
    ssrf: options.ssrf,
  });
  const outcome = classifyResult(raw, { ...project, bodyRule });

  const saved = await recordCheck({
    ...outcome,
    projectId,
    intervalMinutes: project.intervalMinutes,
    trigger,
    statusCode: raw.statusCode,
    responseTimeMs: raw.responseTimeMs,
    ...(options.jobId && { jobId: options.jobId }),
  });

  if (!saved.recorded) {
    logger.info({ projectId, trigger }, 'Health check skipped: project deleted during the check');
    return { skipped: true, reason: saved.reason };
  }

  if (project.monitorLiveUrl && saved.created) {
    await checkLiveUrl(project, trigger, options);
  }

  // Only after the transaction committed, and only for a newly saved state
  // change: a retried job or a rolled-back check never notifies.
  if (saved.eventId && saved.created) await enqueueNotificationsForEvent(saved.eventId);

  // No URL in the log: query strings can carry tokens.
  logger.info(
    {
      projectId,
      status: saved.check.status,
      statusCode: saved.check.statusCode,
      responseTimeMs: saved.check.responseTimeMs,
      errorType: saved.check.errorType,
      projectStatus: saved.projectStatus,
      transition: saved.transition,
      trigger,
    },
    'Health check completed',
  );

  return {
    skipped: false,
    check: saved.check,
    projectStatus: saved.projectStatus,
    transition: saved.transition,
  };
};

/**
 * The optional second target (D-4), run in the same job after the health
 * check. Same SSRF guard, timeout and redirect rules; its own status only.
 * A failure here is logged and never affects the health result.
 */
const checkLiveUrl = async (
  project: { id: string; liveUrl: string; timeoutMs: number },
  trigger: CheckTrigger,
  options: TCheckProjectOptions,
) => {
  try {
    const raw = await runCheck({
      url: project.liveUrl,
      method: 'GET',
      timeoutMs: project.timeoutMs,
      ssrf: options.ssrf,
    });
    const outcome = classifyLiveResult(raw, project.timeoutMs);
    const check = await recordLiveCheck({
      ...outcome,
      projectId: project.id,
      trigger,
      statusCode: raw.statusCode,
      responseTimeMs: raw.responseTimeMs,
    });
    if (check) {
      logger.info(
        {
          projectId: project.id,
          target: 'LIVE',
          status: check.status,
          statusCode: check.statusCode,
          responseTimeMs: check.responseTimeMs,
          errorType: check.errorType,
          trigger,
        },
        'Live URL check completed',
      );
    }
  } catch (error) {
    logger.error({ projectId: project.id, err: error }, 'Live URL check failed');
  }
};

export const monitoring_services = {
  checkProject,
};
