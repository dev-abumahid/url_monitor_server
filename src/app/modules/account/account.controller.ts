import catchAsync from '../../utils/catch_async.js';
import { clearAccessTokenCookie, setAccessTokenCookie } from '../../utils/auth_token.js';
import manageResponse from '../../utils/manage_response.js';
import { account_services } from './account.service.js';

const login_user = catchAsync(async (req, res) => {
  const result = await account_services.login_user_into_db(req);

  setAccessTokenCookie(res, result.accessToken);

  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'User logged in successfully',
    data: result,
  });
});

const logout_user = catchAsync(async (_req, res) => {
  clearAccessTokenCookie(res);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'User logged out successfully',
    data: null,
  });
});

const get_user_account = catchAsync(async (req, res) => {
  const result = await account_services.get_user_account_from_db(req);

  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Account fetched successfully',
    data: result,
  });
});

const change_password = catchAsync(async (req, res) => {
  const result = await account_services.change_password_into_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Password Change successfully',
    data: result,
  });
});

export const account_controller = {
  login_user,
  logout_user,
  get_user_account,
  change_password,
};
