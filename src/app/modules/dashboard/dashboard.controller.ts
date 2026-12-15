import catchAsync from '../../utils/catch_async.js';
import manageResponse from '../../utils/manage_response.js';
import { dashboard_services } from './dashboard.service.js';

const get_summary = catchAsync(async (req, res) => {
  const result = await dashboard_services.get_summary_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Dashboard summary fetched successfully',
    data: result,
  });
});

export const dashboard_controller = {
  get_summary,
};
