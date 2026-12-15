import catchAsync from '../../utils/catch_async.js';
import manageResponse from '../../utils/manage_response.js';
import { health_service } from './health.service.js';

const get_health = catchAsync(async (_req, res) => {
  const { healthy, report } = await health_service.get_health();

  manageResponse(res, {
    statusCode: healthy ? 200 : 503,
    success: healthy,
    message: !healthy
      ? 'Service is degraded'
      : report.status === 'ok'
        ? 'Service is healthy'
        : 'Scheduler has not run recently',
    data: report,
  });
});

export const health_controller = {
  get_health,
};
