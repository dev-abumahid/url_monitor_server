import { Router } from 'express';
import auth from '../../middlewares/auth.js';
import RequestValidator from '../../middlewares/request_validator.js';
import { project_controller } from './project.controller.js';
import { project_validation } from './project.validation.js';

const projectRouter = Router();

projectRouter.use(auth('ADMIN'));

projectRouter.get(
  '/',
  RequestValidator(project_validation.list_projects_query, 'query'),
  project_controller.list_projects,
);
projectRouter.post(
  '/',
  RequestValidator(project_validation.create_project),
  project_controller.create_project,
);
projectRouter.get(
  '/:id',
  RequestValidator(project_validation.project_id_params, 'params'),
  project_controller.get_project,
);
projectRouter.patch(
  '/:id',
  RequestValidator(project_validation.project_id_params, 'params'),
  RequestValidator(project_validation.update_project),
  project_controller.update_project,
);
projectRouter.delete(
  '/:id',
  RequestValidator(project_validation.project_id_params, 'params'),
  project_controller.delete_project,
);

projectRouter.get(
  '/:id/checks',
  RequestValidator(project_validation.project_id_params, 'params'),
  RequestValidator(project_validation.list_checks_query, 'query'),
  project_controller.list_checks,
);
projectRouter.get(
  '/:id/stats',
  RequestValidator(project_validation.project_id_params, 'params'),
  project_controller.get_project_stats,
);
projectRouter.get(
  '/:id/uptime',
  RequestValidator(project_validation.project_id_params, 'params'),
  RequestValidator(project_validation.uptime_query, 'query'),
  project_controller.get_project_uptime,
);
projectRouter.get(
  '/:id/response-times',
  RequestValidator(project_validation.project_id_params, 'params'),
  RequestValidator(project_validation.response_times_query, 'query'),
  project_controller.get_response_times,
);
projectRouter.post(
  '/:id/check',
  RequestValidator(project_validation.project_id_params, 'params'),
  project_controller.check_project_now,
);

export default projectRouter;
