import { Router } from 'express';
import auth from '../../middlewares/auth.js';
import { authRateLimiter, credentialRateLimiter } from '../../middlewares/rate_limit.js';
import RequestValidator from '../../middlewares/request_validator.js';
import { account_controller } from './account.controller.js';
import { account_validation } from './account.validation.js';

const accountRouter = Router();

accountRouter.post(
  '/sign-in',
  credentialRateLimiter,
  RequestValidator(account_validation.sign_in),
  account_controller.login_user,
);
accountRouter.post('/sign-out', authRateLimiter, account_controller.logout_user);
accountRouter.get('/me', authRateLimiter, auth('ADMIN'), account_controller.get_user_account);
accountRouter.put(
  '/change-password',
  auth('ADMIN'),
  credentialRateLimiter,
  RequestValidator(account_validation.change_password),
  account_controller.change_password,
);

export default accountRouter;
