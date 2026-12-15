import { ref } from '../../docs/swagger_components.js';

const envelope = (data: object, message: string) => ({
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    message: { type: 'string', example: message },
    data,
    meta: { type: 'object', nullable: true, example: null },
  },
});

const errorResponse = (description: string, message: string) => ({
  description,
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string', example: message },
          errorSources: {
            type: 'array',
            items: {
              type: 'object',
              properties: { path: { type: 'string' }, message: { type: 'string' } },
            },
          },
        },
      },
    },
  },
});

const validationError = errorResponse('Request validation failed', 'Validation Error');
const unauthorized = errorResponse('Missing, invalid or expired token', 'You are not authorize!!');
const tooManyRequests = errorResponse(
  'Rate limit exceeded',
  'Too many attempts, please try again in a few minutes',
);

export const accountSwaggerDocs = {
  '/api/auth/sign-in': {
    post: {
      tags: ['auth'],
      summary: 'Admin sign in',
      description:
        'Checks the credentials, sets the httpOnly `access_token` cookie and also returns the token for API clients.',
      security: [],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email', 'password'],
              properties: {
                email: { type: 'string', format: 'email', example: 'admin@example.com' },
                password: { type: 'string', minLength: 1, maxLength: 128, example: 'password123' },
              },
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Signed in. The `access_token` cookie is set.',
          headers: {
            'Set-Cookie': {
              description: '`access_token=<jwt>; Path=/; HttpOnly; SameSite=...`',
              schema: { type: 'string' },
            },
          },
          content: {
            'application/json': {
              schema: envelope(
                {
                  type: 'object',
                  properties: { accessToken: { type: 'string' }, account: ref('AccountSummary') },
                },
                'User logged in successfully',
              ),
            },
          },
        },
        400: validationError,
        401: errorResponse('Invalid credentials', 'Invalid email or password'),
        429: tooManyRequests,
      },
    },
  },
  '/api/auth/sign-out': {
    post: {
      tags: ['auth'],
      summary: 'Sign out',
      description: 'Clears the `access_token` cookie. Safe to call without a session.',
      security: [],
      responses: {
        200: {
          description: 'Signed out',
          content: {
            'application/json': {
              schema: envelope(
                { type: 'object', nullable: true, example: null },
                'User logged out successfully',
              ),
            },
          },
        },
        429: tooManyRequests,
      },
    },
  },
  '/api/auth/me': {
    get: {
      tags: ['auth'],
      summary: 'Current account',
      responses: {
        200: {
          description: 'The signed-in account',
          content: {
            'application/json': {
              schema: envelope(
                {
                  type: 'object',
                  properties: {
                    id: { type: 'string', format: 'uuid' },
                    email: { type: 'string', format: 'email' },
                    role: { type: 'string', enum: ['ADMIN'] },
                    createdAt: { type: 'string', format: 'date-time' },
                    profile: {
                      type: 'object',
                      nullable: true,
                      properties: { fullName: { type: 'string' } },
                    },
                  },
                },
                'Account fetched successfully',
              ),
            },
          },
        },
        401: unauthorized,
        403: errorResponse(
          'The token does not belong to an admin',
          'You do not have permission to access this resource',
        ),
      },
    },
  },
  '/api/auth/change-password': {
    put: {
      tags: ['auth'],
      summary: 'Change the admin password',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['oldPassword', 'newPassword'],
              properties: {
                oldPassword: { type: 'string', example: 'password123' },
                newPassword: { type: 'string', minLength: 8, maxLength: 72, example: 'newpass123' },
              },
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Password changed',
          content: {
            'application/json': {
              schema: envelope({ type: 'string', example: '' }, 'Password Change successfully'),
            },
          },
        },
        400: errorResponse(
          'Validation failed or the current password is wrong',
          'Current password is incorrect',
        ),
        401: unauthorized,
        429: tooManyRequests,
      },
    },
  },
};
