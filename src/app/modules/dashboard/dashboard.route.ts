import { Router } from 'express';
import auth from '../../middlewares/auth.js';
import { dashboard_controller } from './dashboard.controller.js';

const dashboardRouter = Router();

dashboardRouter.get('/summary', auth('ADMIN'), dashboard_controller.get_summary);

export default dashboardRouter;
