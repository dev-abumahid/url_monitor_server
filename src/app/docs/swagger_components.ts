/**
 * Shared OpenAPI component schemas. The field names are the Phase 1 API
 * contract (`requirement.md` §8.3); module docs reference them with `ref()`.
 */
const dateTime = (nullable = false) => ({ type: 'string', format: 'date-time', nullable });
const nullableInt = { type: 'integer', nullable: true };

export const ref = (name: keyof typeof swaggerComponentSchemas) => ({
  $ref: `#/components/schemas/${name}`,
});

const Project = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string', example: 'TechZaa API' },
    liveUrl: { type: 'string', format: 'uri', example: 'https://techzaa.tech' },
    healthCheckUrl: {
      type: 'string',
      format: 'uri',
      example: 'https://api.techzaa.tech/health',
    },
    method: { type: 'string', enum: ['GET', 'HEAD', 'POST'], example: 'GET' },
    expectedStatusCode: { type: 'integer', example: 200 },
    intervalMinutes: { type: 'integer', enum: [1, 5, 10, 20, 30, 60], example: 20 },
    timeoutMs: { type: 'integer', example: 10000 },
    expectedResponseField: {
      type: 'string',
      nullable: true,
      example: 'status',
      description: 'Dot path checked in the JSON body (with expectedResponseValue), or null',
    },
    expectedResponseValue: { type: 'string', nullable: true, example: 'ok' },
    monitorLiveUrl: {
      type: 'boolean',
      example: false,
      description: 'Also check liveUrl (its own status; never changes the main status)',
    },
    liveStatus: { type: 'string', enum: ['UP', 'DOWN', 'UNKNOWN'], example: 'UNKNOWN' },
    liveStatusCode: nullableInt,
    liveResponseTimeMs: nullableInt,
    liveLastErrorMessage: { type: 'string', nullable: true },
    liveLastCheckedAt: dateTime(true),
    status: {
      type: 'string',
      enum: ['UP', 'DOWN', 'UNKNOWN', 'DEGRADED'],
      example: 'UNKNOWN',
      description: 'DEGRADED: failed recently, fewer than FAILURE_THRESHOLD times in a row',
    },
    lastStatusCode: nullableInt,
    responseTimeMs: nullableInt,
    lastErrorMessage: { type: 'string', nullable: true },
    lastCheckedAt: dateTime(true),
    nextCheckAt: dateTime(true),
    lastUpAt: dateTime(true),
    lastDownAt: dateTime(true),
    consecutiveFailures: { type: 'integer', example: 0 },
    totalChecks: { type: 'integer', example: 0 },
    successfulChecks: { type: 'integer', example: 0 },
    failedChecks: { type: 'integer', example: 0 },
    isActive: { type: 'boolean', example: true },
    createdAt: dateTime(),
    updatedAt: dateTime(),
  },
};

const MonitoringCheck = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    projectId: { type: 'string', format: 'uuid' },
    status: { type: 'string', enum: ['UP', 'DOWN'], example: 'DOWN' },
    statusCode: { type: 'integer', nullable: true, example: 500 },
    responseTimeMs: { type: 'integer', nullable: true, example: 821 },
    errorType: {
      type: 'string',
      nullable: true,
      enum: [
        'TIMEOUT',
        'DNS',
        'CONNECTION_REFUSED',
        'TLS',
        'UNEXPECTED_STATUS',
        'BODY_MISMATCH',
        'BLOCKED_TARGET',
        'UNKNOWN',
      ],
      example: 'UNEXPECTED_STATUS',
    },
    errorMessage: {
      type: 'string',
      nullable: true,
      example: 'Expected 200, received 500 Internal Server Error',
    },
    trigger: { type: 'string', enum: ['SCHEDULED', 'MANUAL'], example: 'MANUAL' },
    target: { type: 'string', enum: ['HEALTH', 'LIVE'], example: 'HEALTH' },
    checkedAt: dateTime(),
    transition: {
      type: 'string',
      nullable: true,
      enum: ['WENT_DOWN', 'RECOVERED'],
      description: 'Set on the check that made the project DOWN, or brought it back UP',
    },
  },
};

const ProjectListItem = {
  allOf: [
    { $ref: '#/components/schemas/Project' },
    {
      type: 'object',
      properties: {
        uptime24h: {
          type: 'number',
          nullable: true,
          example: 99.31,
          description: 'Uptime % over the last 24 hours (2 decimals), null without checks',
        },
      },
    },
  ],
};

const ProjectUptime = {
  type: 'object',
  properties: {
    range: { type: 'string', enum: ['24h', '7d', '30d'] },
    from: dateTime(),
    to: dateTime(),
    totalChecks: { type: 'integer', example: 72 },
    successfulChecks: { type: 'integer', example: 71 },
    uptimePercent: { type: 'number', nullable: true, example: 98.61 },
  },
};

const ResponseTimeSeries = {
  type: 'object',
  properties: {
    range: { type: 'string', enum: ['24h', '7d'] },
    bucket: { type: 'string', enum: ['none', 'hour'] },
    from: dateTime(),
    to: dateTime(),
    points: {
      type: 'array',
      maxItems: 2000,
      description:
        'Oldest first, at most 2000. `bucket=none`: checkedAt, responseTimeMs, status, statusCode. `bucket=hour`: bucketStart, avgResponseTimeMs, checks, failedChecks.',
      items: {
        type: 'object',
        properties: {
          checkedAt: dateTime(),
          responseTimeMs: { type: 'integer', nullable: true },
          status: { type: 'string', enum: ['UP', 'DOWN'] },
          statusCode: { type: 'integer', nullable: true },
          bucketStart: dateTime(),
          avgResponseTimeMs: { type: 'integer', nullable: true },
          checks: { type: 'integer' },
          failedChecks: { type: 'integer' },
        },
      },
    },
  },
};

const NotificationChannel = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    type: { type: 'string', enum: ['EMAIL', 'TELEGRAM'] },
    name: { type: 'string', example: 'On-call email' },
    target: {
      type: 'string',
      example: 'admin@example.com',
      description: 'Email address, or Telegram chat id',
    },
    isEnabled: { type: 'boolean', example: true },
    events: {
      type: 'array',
      items: { type: 'string', enum: ['WENT_DOWN', 'RECOVERED'] },
      example: ['WENT_DOWN', 'RECOVERED'],
    },
    lastSentAt: dateTime(true),
    lastError: { type: 'string', nullable: true },
    createdAt: dateTime(),
    updatedAt: dateTime(),
  },
};

const ProjectStats = {
  type: 'object',
  properties: {
    windowHours: { type: 'integer', example: 24 },
    totalChecks: { type: 'integer', example: 72 },
    successfulChecks: { type: 'integer', example: 71 },
    failedChecks: { type: 'integer', example: 1 },
    avgResponseTimeMs: { type: 'integer', nullable: true, example: 284 },
  },
};

const DashboardSummary = {
  type: 'object',
  properties: {
    total: { type: 'integer', example: 12 },
    up: { type: 'integer', example: 9 },
    down: { type: 'integer', example: 1 },
    unknown: { type: 'integer', example: 1 },
    degraded: { type: 'integer', example: 0 },
    paused: { type: 'integer', example: 1 },
    avgResponseTimeMs: { type: 'integer', nullable: true, example: 214 },
    lastSchedulerRunAt: dateTime(true),
    failureThreshold: { type: 'integer', example: 3 },
  },
};

const HealthReport = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['ok', 'degraded'] },
    database: { type: 'string', enum: ['connected', 'disconnected'] },
    schedulerLastTickAt: dateTime(true),
    timestamp: dateTime(),
  },
};

const AccountSummary = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    email: { type: 'string', format: 'email' },
    role: { type: 'string', enum: ['ADMIN'] },
  },
};

const PageMeta = {
  type: 'object',
  properties: {
    page: { type: 'integer', example: 1 },
    limit: { type: 'integer', example: 20 },
    total: { type: 'integer', example: 1 },
  },
};

const ErrorResponse = {
  type: 'object',
  properties: {
    success: { type: 'boolean', example: false },
    message: { type: 'string' },
    errorSources: {
      type: 'array',
      items: {
        type: 'object',
        properties: { path: { type: 'string' }, message: { type: 'string' } },
      },
    },
  },
};

/** The envelope every response uses: `{ success, message, data, meta }`. */
const ResponseEnvelope = {
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    message: { type: 'string' },
    data: { type: 'object', nullable: true },
    meta: {
      type: 'object',
      nullable: true,
      allOf: [{ $ref: '#/components/schemas/PageMeta' }],
    },
  },
};

export const swaggerComponentSchemas = {
  Project,
  ProjectListItem,
  NotificationChannel,
  MonitoringCheck,
  ProjectStats,
  ProjectUptime,
  ResponseTimeSeries,
  DashboardSummary,
  HealthReport,
  AccountSummary,
  PageMeta,
  ErrorResponse,
  ResponseEnvelope,
};
