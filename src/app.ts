import cookieParser from 'cookie-parser';
import cors, { type CorsOptions } from 'cors';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import swaggerJSDoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { configs } from './app/configs/index.js';
import csrfGuard from './app/middlewares/csrf_guard.js';
import globalErrorHandler from './app/middlewares/global_error_handler.js';
import notFound from './app/middlewares/not_found_api.js';
import manageResponse from './app/utils/manage_response.js';
import appRouter from './routes.js';
import { swaggerOptions } from './swaggerOptions.js';

// define app
const app = express();

// Behind a reverse proxy (Render, Nginx, ...) so secure cookies and the client
// ip used by the rate limiter are resolved from the forwarded headers.
if (configs.env === 'production') {
  app.set('trust proxy', 1);
}

// security headers
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        // Local development runs on plain http, where upgrading would break Swagger.
        upgradeInsecureRequests: configs.env === 'production' ? [] : null,
      },
    },
  }),
);

// Requests without an Origin header (curl, server to server) are allowed. A
// browser origin outside the allowlist gets no CORS headers at all.
const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    callback(null, !origin || configs.cors_origins.includes(origin));
  },
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'PUT'],
  credentials: true,
};
app.use(cors(corsOptions));

// swagger docs
const swaggerSpec = swaggerJSDoc(swaggerOptions);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// express middleware
app.use(express.json({ limit: configs.body_limit }));
app.use(cookieParser());

// Main router
app.use('/api', csrfGuard, appRouter);

// stating point
app.get('/', (req: Request, res: Response) => {
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Server is running successful !!',
    data: null,
  });
});

// unmatched routes first, then the error handler that formats everything
app.use(notFound);
app.use(globalErrorHandler);

// export app
export default app;
