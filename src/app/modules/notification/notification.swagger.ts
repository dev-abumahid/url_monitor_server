import { ref } from '../../docs/swagger_components.js';

const json = (schema: object) => ({ content: { 'application/json': { schema } } });

const envelope = (data: object, message: string) => ({
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    message: { type: 'string', example: message },
    data,
    meta: { type: 'object', nullable: true, example: null },
  },
});

const error = (description: string) => ({ description, ...json(ref('ErrorResponse')) });

const idParam = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

const events = {
  type: 'array',
  minItems: 1,
  items: { type: 'string', enum: ['WENT_DOWN', 'RECOVERED'] },
  default: ['WENT_DOWN', 'RECOVERED'],
};

const errors = {
  400: error('Validation failed (for example an invalid email address or chat id)'),
  401: error('Missing, invalid or expired token'),
  404: error('Channel not found or not owned by the caller'),
};

export const notificationSwaggerDocs = {
  '/api/notification-channels': {
    get: {
      tags: ['notifications'],
      summary: 'List notification channels',
      description:
        'Channels apply to all projects of the admin. They store no secrets: the Telegram bot token is set on the server (`TELEGRAM_BOT_TOKEN`), email uses the SMTP settings.',
      responses: {
        200: {
          description: 'The channels',
          ...json(
            envelope(
              { type: 'array', items: ref('NotificationChannel') },
              'Notification channels fetched successfully',
            ),
          ),
        },
        401: errors[401],
      },
    },
    post: {
      tags: ['notifications'],
      summary: 'Create a notification channel',
      requestBody: {
        required: true,
        ...json({
          type: 'object',
          required: ['type', 'name', 'target'],
          additionalProperties: false,
          properties: {
            type: { type: 'string', enum: ['EMAIL', 'TELEGRAM'] },
            name: { type: 'string', minLength: 1, maxLength: 100 },
            target: {
              type: 'string',
              description:
                'EMAIL: an email address. TELEGRAM: a numeric chat id (groups start with -).',
            },
            isEnabled: { type: 'boolean', default: true },
            events,
          },
        }),
      },
      responses: {
        201: {
          description: 'Channel created',
          ...json(
            envelope(ref('NotificationChannel'), 'Notification channel created successfully'),
          ),
        },
        400: errors[400],
        401: errors[401],
        422: error('This channel type is not configured on the server'),
      },
    },
  },
  '/api/notification-channels/{id}': {
    patch: {
      tags: ['notifications'],
      summary: 'Update a notification channel',
      description: 'The type cannot change. `target` is validated for the channel type.',
      parameters: [idParam],
      requestBody: {
        required: true,
        ...json({
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            target: { type: 'string' },
            isEnabled: { type: 'boolean' },
            events,
          },
        }),
      },
      responses: {
        200: {
          description: 'Channel updated',
          ...json(
            envelope(ref('NotificationChannel'), 'Notification channel updated successfully'),
          ),
        },
        400: errors[400],
        401: errors[401],
        404: errors[404],
      },
    },
    delete: {
      tags: ['notifications'],
      summary: 'Delete a notification channel',
      parameters: [idParam],
      responses: {
        200: {
          description: 'Channel deleted',
          ...json(
            envelope(
              { type: 'object', nullable: true, example: null },
              'Notification channel deleted successfully',
            ),
          ),
        },
        401: errors[401],
        404: errors[404],
      },
    },
  },
  '/api/notification-channels/{id}/test': {
    post: {
      tags: ['notifications'],
      summary: 'Send a test notification',
      description:
        'Sends a fixed test message right away, also for disabled channels. One test per channel every 30 seconds.',
      parameters: [idParam],
      responses: {
        200: {
          description: 'Delivered to the provider',
          ...json(
            envelope(
              { type: 'object', properties: { sent: { type: 'boolean', example: true } } },
              'Test notification sent',
            ),
          ),
        },
        401: errors[401],
        404: errors[404],
        429: error('A test for this channel was sent less than 30 seconds ago'),
        502: error('The provider rejected the message (for example "Telegram: chat not found")'),
      },
    },
  },
};
