import { Router } from 'express';
import auth from '../../middlewares/auth.js';
import RequestValidator from '../../middlewares/request_validator.js';
import { notification_controller } from './notification.controller.js';
import { notification_validation } from './notification.validation.js';

const notificationRouter = Router();

notificationRouter.use(auth('ADMIN'));

notificationRouter.get('/', notification_controller.list_channels);
notificationRouter.post(
  '/',
  RequestValidator(notification_validation.create_channel),
  notification_controller.create_channel,
);
notificationRouter.patch(
  '/:id',
  RequestValidator(notification_validation.channel_id_params, 'params'),
  RequestValidator(notification_validation.update_channel),
  notification_controller.update_channel,
);
notificationRouter.delete(
  '/:id',
  RequestValidator(notification_validation.channel_id_params, 'params'),
  notification_controller.delete_channel,
);
notificationRouter.post(
  '/:id/test',
  RequestValidator(notification_validation.channel_id_params, 'params'),
  notification_controller.send_test,
);

export default notificationRouter;
