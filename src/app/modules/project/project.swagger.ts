import { ref } from '../../docs/swagger_components.js';

const writableFields = {
  name: { type: 'string', minLength: 2, maxLength: 100, example: 'TechZaa API' },
  liveUrl: {
    type: 'string',
    format: 'uri',
    maxLength: 2048,
    example: 'https://techzaa.tech',
  },
  healthCheckUrl: {
    type: 'string',
    format: 'uri',
    maxLength: 2048,
    example: 'https://api.techzaa.tech/health',
  },
  method: { type: 'string', enum: ['GET', 'HEAD', 'POST'], default: 'GET' },
  expectedStatusCode: { type: 'integer', minimum: 100, maximum: 599, default: 200 },
  intervalMinutes: { type: 'integer', enum: [1, 5, 10, 20, 30, 60], default: 20 },
  monitorLiveUrl: {
    type: 'boolean',
    default: false,
    description: 'Also check liveUrl (own status only)',
  },
  timeoutMs: { type: 'integer', minimum: 1000, maximum: 30000, default: 10000 },
  isActive: { type: 'boolean', default: true },
  expectedResponseField: {
    type: 'string',
    nullable: true,
    maxLength: 200,
    example: 'status',
    description: 'Dot path in the JSON body; set together with expectedResponseValue, or both null',
  },
  expectedResponseValue: { type: 'string', nullable: true, maxLength: 200, example: 'ok' },
};

const envelope = (data: object, message: string, withMeta = false) => ({
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    message: { type: 'string', example: message },
    data,
    meta: withMeta
      ? {
          type: 'object',
          properties: {
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 20 },
            total: { type: 'integer', example: 1 },
          },
        }
      : { type: 'object', nullable: true, example: null },
  },
});

const json = (schema: object) => ({ content: { 'application/json': { schema } } });

const errorResponse = (description: string, message: string, path = '') => ({
  description,
  ...json({
    type: 'object',
    properties: {
      success: { type: 'boolean', example: false },
      message: { type: 'string', example: message },
      errorSources: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            path: { type: 'string', example: path },
            message: { type: 'string' },
          },
        },
      },
    },
  }),
});

const idParam = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

const errors = {
  400: errorResponse('Request validation failed', 'Validation Error'),
  401: errorResponse('Missing, invalid or expired token', 'You are not authorize!!'),
  404: errorResponse('Project not found or not owned by the caller', 'Project not found'),
  409: errorResponse(
    'Another project already uses this name',
    'A project with this name already exists',
    'name',
  ),
  422: errorResponse(
    'The URL points to a private or reserved address, or its host cannot be resolved',
    'This URL cannot be monitored',
    'healthCheckUrl',
  ),
};

export const projectSwaggerDocs = {
  '/api/projects': {
    get: {
      tags: ['projects'],
      summary: 'List projects',
      parameters: [
        {
          name: 'q',
          in: 'query',
          schema: { type: 'string' },
          description: 'Case-insensitive search in name, live URL and health check URL',
        },
        {
          name: 'status',
          in: 'query',
          schema: { type: 'string', enum: ['UP', 'DOWN', 'UNKNOWN', 'DEGRADED'] },
        },
        { name: 'isActive', in: 'query', schema: { type: 'boolean' } },
        {
          name: 'sortBy',
          in: 'query',
          schema: {
            type: 'string',
            enum: ['name', 'status', 'lastCheckedAt', 'responseTimeMs', 'createdAt'],
            default: 'name',
          },
        },
        {
          name: 'order',
          in: 'query',
          schema: { type: 'string', enum: ['asc', 'desc'], default: 'asc' },
        },
        { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        },
      ],
      responses: {
        200: {
          description: 'A page of projects',
          ...json(
            envelope(
              { type: 'array', items: ref('ProjectListItem') },
              'Projects fetched successfully',
              true,
            ),
          ),
        },
        400: errors[400],
        401: errors[401],
      },
    },
    post: {
      tags: ['projects'],
      summary: 'Create a project',
      description:
        'Both URLs must be http(s) and resolve only to public addresses. The project starts as `UNKNOWN` and is checked on the next scheduler tick.',
      requestBody: {
        required: true,
        ...json({
          type: 'object',
          required: ['name', 'liveUrl', 'healthCheckUrl'],
          additionalProperties: false,
          properties: writableFields,
        }),
      },
      responses: {
        201: {
          description: 'Project created',
          ...json(envelope(ref('Project'), 'Project created successfully')),
        },
        400: errors[400],
        401: errors[401],
        409: errors[409],
        422: errors[422],
      },
    },
  },
  '/api/projects/{id}': {
    get: {
      tags: ['projects'],
      summary: 'Get a project',
      parameters: [idParam],
      responses: {
        200: {
          description: 'The project',
          ...json(envelope(ref('Project'), 'Project fetched successfully')),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
      },
    },
    patch: {
      tags: ['projects'],
      summary: 'Update a project',
      description:
        'Send only the fields to change. Changing `healthCheckUrl`, `method` or `expectedStatusCode` resets the status to `UNKNOWN`. Setting `isActive` back to `true` schedules a check right away.',
      parameters: [idParam],
      requestBody: {
        required: true,
        ...json({
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: writableFields,
        }),
      },
      responses: {
        200: {
          description: 'Project updated',
          ...json(envelope(ref('Project'), 'Project updated successfully')),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
        409: errors[409],
        422: errors[422],
      },
    },
    delete: {
      tags: ['projects'],
      summary: 'Delete a project and its check history',
      parameters: [idParam],
      responses: {
        200: {
          description: 'Project deleted',
          ...json(
            envelope(
              { type: 'object', nullable: true, example: null },
              'Project deleted successfully',
            ),
          ),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
      },
    },
  },
  '/api/projects/{id}/check': {
    post: {
      tags: ['projects'],
      summary: 'Run a manual check now',
      description:
        'Runs one health check right away (bounded by the project timeout), records it with `trigger: "MANUAL"` and returns it with the updated project. Works for paused projects without resuming them. Limited to one manual check per project every `MANUAL_CHECK_COOLDOWN_SEC` seconds (default 30).',
      parameters: [idParam],
      responses: {
        200: {
          description: 'The recorded check and the updated project',
          ...json(
            envelope(
              {
                type: 'object',
                properties: { check: ref('MonitoringCheck'), project: ref('Project') },
              },
              'Check completed',
            ),
          ),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
        429: errorResponse(
          'A manual check for this project ran less than the cooldown ago',
          'This project was checked manually a moment ago. Try again in 12 seconds.',
        ),
      },
    },
  },
  '/api/projects/{id}/checks': {
    get: {
      tags: ['projects'],
      summary: 'Check history',
      description: 'Checks of one project, newest first. `from` and `to` are inclusive.',
      parameters: [
        idParam,
        { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        },
        { name: 'status', in: 'query', schema: { type: 'string', enum: ['UP', 'DOWN'] } },
        {
          name: 'target',
          in: 'query',
          schema: { type: 'string', enum: ['HEALTH', 'LIVE'], default: 'HEALTH' },
        },
        {
          name: 'from',
          in: 'query',
          schema: { type: 'string', format: 'date-time' },
          description: 'ISO 8601, must be before `to`',
        },
        { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } },
      ],
      responses: {
        200: {
          description: 'A page of checks',
          ...json(
            envelope(
              { type: 'array', items: ref('MonitoringCheck') },
              'Checks fetched successfully',
              true,
            ),
          ),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
      },
    },
  },
  '/api/projects/{id}/stats': {
    get: {
      tags: ['projects'],
      summary: 'Statistics for the last 24 hours',
      description: '`avgResponseTimeMs` averages UP checks only and is `null` when there are none.',
      parameters: [idParam],
      responses: {
        200: {
          description: 'The 24-hour statistics',
          ...json(envelope(ref('ProjectStats'), 'Project stats fetched successfully')),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
      },
    },
  },
  '/api/projects/{id}/uptime': {
    get: {
      tags: ['projects'],
      summary: 'Uptime percentage',
      description:
        'Successful checks ÷ total checks in the window, from the check history. `uptimePercent` is null when there are no checks.',
      parameters: [
        idParam,
        {
          name: 'range',
          in: 'query',
          required: true,
          schema: { type: 'string', enum: ['24h', '7d', '30d'] },
        },
      ],
      responses: {
        200: {
          description: 'Uptime for the window',
          ...json(envelope(ref('ProjectUptime'), 'Project uptime fetched successfully')),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
      },
    },
  },
  '/api/projects/{id}/response-times': {
    get: {
      tags: ['projects'],
      summary: 'Response-time series for charts',
      description:
        'Raw points (default) or hourly buckets, oldest first, capped at 2000 points (the newest are kept).',
      parameters: [
        idParam,
        {
          name: 'range',
          in: 'query',
          schema: { type: 'string', enum: ['24h', '7d'], default: '24h' },
        },
        {
          name: 'bucket',
          in: 'query',
          schema: { type: 'string', enum: ['none', 'hour'], default: 'none' },
        },
      ],
      responses: {
        200: {
          description: 'The series',
          ...json(envelope(ref('ResponseTimeSeries'), 'Response times fetched successfully')),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
      },
    },
  },
};
