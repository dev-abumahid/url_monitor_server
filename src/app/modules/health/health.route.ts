import { Router } from 'express';
import { health_controller } from './health.controller.js';

const healthRouter = Router();

healthRouter.get('/', health_controller.get_health);

export default healthRouter;
