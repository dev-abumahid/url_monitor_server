import { ref } from '../../docs/swagger_components.js';

export const healthSwaggerDocs = {
  '/api/health': {
    get: {
      tags: ['health'],
      summary: 'Health of the monitor itself',
      description:
        'Public. Reports whether the API is up, the database is reachable and the scheduler ticked recently. A scheduler that missed two tick slots gives `status: "degraded"` with HTTP 200; HTTP 503 means the database is unreachable.',
      security: [],
      responses: {
        200: {
          description:
            'API and database are up (`status` is `degraded` when the scheduler is stuck)',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: true },
                  message: { type: 'string', example: 'Service is healthy' },
                  data: ref('HealthReport'),
                  meta: { type: 'object', nullable: true, example: null },
                },
              },
            },
          },
        },
        503: { description: 'The database is unreachable (`status: "degraded"`)' },
      },
    },
  },
};
