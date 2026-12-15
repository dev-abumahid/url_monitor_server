import { ref } from '../../docs/swagger_components.js';

export const dashboardSwaggerDocs = {
  '/api/dashboard/summary': {
    get: {
      tags: ['dashboard'],
      summary: 'Dashboard counters',
      description:
        'Project counts for the caller. `up`, `down` and `unknown` count active projects only; paused projects are counted only in `paused`, so `up + down + unknown + paused = total`. `lastSchedulerRunAt` is the last scheduler tick.',
      responses: {
        200: {
          description: 'The dashboard summary',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: true },
                  message: { type: 'string', example: 'Dashboard summary fetched successfully' },
                  data: ref('DashboardSummary'),
                  meta: { type: 'object', nullable: true, example: null },
                },
              },
            },
          },
        },
        401: {
          description: 'Missing, invalid or expired token',
          content: { 'application/json': { schema: ref('ErrorResponse') } },
        },
      },
    },
  },
};
