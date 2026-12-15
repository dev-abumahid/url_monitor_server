import catchAsync from '../../utils/catch_async.js';
import manageResponse from '../../utils/manage_response.js';
import { notification_services } from './notification.service.js';

const list_channels = catchAsync(async (req, res) => {
  const result = await notification_services.list_channels_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Notification channels fetched successfully',
    data: result,
  });
});

const create_channel = catchAsync(async (req, res) => {
  const result = await notification_services.create_channel_into_db(req);
  manageResponse(res, {
    statusCode: 201,
    success: true,
    message: 'Notification channel created successfully',
    data: result,
  });
});

const update_channel = catchAsync(async (req, res) => {
  const result = await notification_services.update_channel_into_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Notification channel updated successfully',
    data: result,
  });
});

const delete_channel = catchAsync(async (req, res) => {
  const result = await notification_services.delete_channel_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Notification channel deleted successfully',
    data: result,
  });
});

const send_test = catchAsync(async (req, res) => {
  const result = await notification_services.send_test_notification(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Test notification sent',
    data: result,
  });
});

export const notification_controller = {
  list_channels,
  create_channel,
  update_channel,
  delete_channel,
  send_test,
};
