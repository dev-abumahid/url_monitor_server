import catchAsync from '../../utils/catch_async.js';
import manageResponse from '../../utils/manage_response.js';
import { project_services } from './project.service.js';

const create_project = catchAsync(async (req, res) => {
  const result = await project_services.create_project_into_db(req);
  manageResponse(res, {
    statusCode: 201,
    success: true,
    message: 'Project created successfully',
    data: result,
  });
});

const list_projects = catchAsync(async (req, res) => {
  const { data, meta } = await project_services.list_projects_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Projects fetched successfully',
    data,
    meta,
  });
});

const get_project = catchAsync(async (req, res) => {
  const result = await project_services.get_project_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Project fetched successfully',
    data: result,
  });
});

const update_project = catchAsync(async (req, res) => {
  const result = await project_services.update_project_into_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Project updated successfully',
    data: result,
  });
});

const delete_project = catchAsync(async (req, res) => {
  const result = await project_services.delete_project_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Project deleted successfully',
    data: result,
  });
});

const check_project_now = catchAsync(async (req, res) => {
  const result = await project_services.check_project_now(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Check completed',
    data: result,
  });
});

const list_checks = catchAsync(async (req, res) => {
  const { data, meta } = await project_services.list_checks_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Checks fetched successfully',
    data,
    meta,
  });
});

const get_project_stats = catchAsync(async (req, res) => {
  const result = await project_services.get_project_stats_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Project stats fetched successfully',
    data: result,
  });
});

const get_project_uptime = catchAsync(async (req, res) => {
  const result = await project_services.get_project_uptime_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Project uptime fetched successfully',
    data: result,
  });
});

const get_response_times = catchAsync(async (req, res) => {
  const result = await project_services.get_response_times_from_db(req);
  manageResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Response times fetched successfully',
    data: result,
  });
});

export const project_controller = {
  create_project,
  list_projects,
  get_project,
  update_project,
  delete_project,
  check_project_now,
  list_checks,
  get_project_stats,
  get_project_uptime,
  get_response_times,
};
