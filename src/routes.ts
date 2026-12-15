import { Router } from 'express';
import accountRouter from './app/modules/account/account.route.js';
import dashboardRouter from './app/modules/dashboard/dashboard.route.js';
import healthRouter from './app/modules/health/health.route.js';
import notificationRouter from './app/modules/notification/notification.route.js';
import projectRouter from './app/modules/project/project.route.js';

const appRouter = Router();

const moduleRoutes = [
  { path: '/health', route: healthRouter },
  { path: '/auth', route: accountRouter },
  { path: '/projects', route: projectRouter },
  { path: '/dashboard', route: dashboardRouter },
  { path: '/notification-channels', route: notificationRouter },
];

moduleRoutes.forEach((route) => appRouter.use(route.path, route.route));
export default appRouter;
