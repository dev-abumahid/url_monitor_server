export const PROJECT_NAME_MIN = 2;
export const PROJECT_NAME_MAX = 100;
export const URL_MAX_LENGTH = 2048;
export const STATUS_CODE_MIN = 100;
export const STATUS_CODE_MAX = 599;
export const TIMEOUT_MS_MIN = 1000;
export const TIMEOUT_MS_MAX = 100000;
/** Check intervals in minutes (Phase 2; Phase 1 allowed only 20, decision D-2). */
export const ALLOWED_INTERVALS = [1, 5, 10, 20, 30, 60] as const;
export const HTTP_METHODS = ['GET', 'HEAD', 'POST'] as const;
export const PROJECT_STATUSES = ['UP', 'DOWN', 'UNKNOWN', 'DEGRADED'] as const;
export const BODY_RULE_MAX_LENGTH = 200;
export const PROJECT_SORT_FIELDS = [
  'name',
  'status',
  'lastCheckedAt',
  'responseTimeMs',
  'createdAt',
] as const;
export const LIST_LIMIT_DEFAULT = 20;
export const LIST_LIMIT_MAX = 100;

/** Changing any of these means earlier results no longer describe the target. */
export const TARGET_FIELDS = [
  'healthCheckUrl',
  'method',
  'expectedStatusCode',
  'expectedResponseField',
  'expectedResponseValue',
] as const;

/** The public shape of a project (`requirement.md` §8.3). */
export const PROJECT_PUBLIC_SELECT = {
  id: true,
  name: true,
  liveUrl: true,
  healthCheckUrl: true,
  method: true,
  expectedStatusCode: true,
  intervalMinutes: true,
  timeoutMs: true,
  expectedResponseField: true,
  expectedResponseValue: true,
  monitorLiveUrl: true,
  liveStatus: true,
  liveStatusCode: true,
  liveResponseTimeMs: true,
  liveLastErrorMessage: true,
  liveLastCheckedAt: true,
  status: true,
  lastStatusCode: true,
  responseTimeMs: true,
  lastErrorMessage: true,
  lastCheckedAt: true,
  nextCheckAt: true,
  lastUpAt: true,
  lastDownAt: true,
  consecutiveFailures: true,
  totalChecks: true,
  successfulChecks: true,
  failedChecks: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** The public shape of a check (`requirement.md` §8.3); `jobId` stays internal. */
export const CHECK_PUBLIC_SELECT = {
  id: true,
  projectId: true,
  status: true,
  statusCode: true,
  responseTimeMs: true,
  errorType: true,
  errorMessage: true,
  trigger: true,
  target: true,
  checkedAt: true,
  event: { select: { transition: true } },
} as const;

export const STATS_WINDOW_HOURS = 24;

const HOUR_MS = 60 * 60 * 1000;

export const UPTIME_RANGES = {
  '24h': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS,
  '30d': 30 * 24 * HOUR_MS,
} as const;
export type TUptimeRange = keyof typeof UPTIME_RANGES;

export const RESPONSE_TIME_RANGES = { '24h': 24 * HOUR_MS, '7d': 7 * 24 * HOUR_MS } as const;
export type TResponseTimeRange = keyof typeof RESPONSE_TIME_RANGES;

/** Most points a response-time series returns. */
export const RESPONSE_TIME_POINT_CAP = 2000;
