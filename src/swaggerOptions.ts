import { fileURLToPath } from 'node:url';
import path from 'path';
import { configs } from './app/configs/index.js';
import { swaggerComponentSchemas } from './app/docs/swagger_components.js';
import { accountSwaggerDocs } from './app/modules/account/account.swagger.js';
import { dashboardSwaggerDocs } from './app/modules/dashboard/dashboard.swagger.js';
import { healthSwaggerDocs } from './app/modules/health/health.swagger.js';
import { notificationSwaggerDocs } from './app/modules/notification/notification.swagger.js';
import { projectSwaggerDocs } from './app/modules/project/project.swagger.js';
import { ACCESS_TOKEN_COOKIE } from './app/utils/auth_token.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const servers = [
  configs.swagger_config.development_base_url,
  configs.swagger_config.production_base_url,
].filter((url): url is string => Boolean(url));

export const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'URL Monitor API',
      version: '1.0.0',
      description:
        'Admin API for URL Monitor. Sign in with `POST /api/auth/sign-in`: the browser keeps the httpOnly cookie, API clients can send the returned token as `Authorization: Bearer <token>`.',
    },
    paths: {
      ...healthSwaggerDocs,
      ...accountSwaggerDocs,
      ...projectSwaggerDocs,
      ...dashboardSwaggerDocs,
      ...notificationSwaggerDocs,
    },
    servers: configs.env === 'production' ? servers.reverse() : servers,
    components: {
      schemas: swaggerComponentSchemas,
      securitySchemes: {
        CookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: ACCESS_TOKEN_COOKIE,
          description: 'Set automatically by `POST /api/auth/sign-in`.',
        },
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'The `accessToken` returned by `POST /api/auth/sign-in`.',
        },
      },
    },
    security: [{ CookieAuth: [] }, { BearerAuth: [] }],
  },
  apis: [path.join(__dirname, configs.env === 'production' ? './**/*.js' : './**/*.ts')],
};
