import type { MonitoringCheck, Project } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkProject } from '../../src/app/modules/monitoring/monitoring.service.js';
import { api } from '../helpers/app.js';
import {
  bearer,
  buildProject,
  PROJECT_ID,
  publicProject,
  signAccessToken,
} from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

vi.mock('../../src/app/modules/monitoring/monitoring.service.js', () => ({
  checkProject: vi.fn(),
}));

const checkProjectMock = vi.mocked(checkProject);
const url = `/api/projects/${PROJECT_ID}/check`;
const auth = bearer(signAccessToken());

const manualCheck = (overrides: Partial<MonitoringCheck> = {}): MonitoringCheck => ({
  id: 'check-1',
  projectId: PROJECT_ID,
  status: 'DOWN',
  statusCode: 500,
  responseTimeMs: 821,
  errorType: 'UNEXPECTED_STATUS',
  errorMessage: 'Expected 200, received 500 Internal Server Error',
  trigger: 'MANUAL',
  checkedAt: new Date('2026-09-28T20:00:00.000Z'),
  jobId: null,
  ...overrides,
});

const stubProject = (before: Project, after: Project = before) => {
  prismaMock.project.findFirst
    .mockResolvedValueOnce(publicProject(before))
    .mockResolvedValueOnce(publicProject(after));
};

beforeEach(() => {
  checkProjectMock.mockResolvedValue({
    skipped: false,
    check: manualCheck(),
    projectStatus: 'DOWN',
  });
});

describe(`POST ${url}`, () => {
  it('runs a manual check and returns it with the updated project', async () => {
    const updated = buildProject({
      status: 'DOWN',
      lastStatusCode: 500,
      totalChecks: 11,
      failedChecks: 1,
    });
    stubProject(buildProject(), updated);

    const res = await api()
      .post(url)
      .set(...auth);

    expect(res.status).toBe(200);
    expect(checkProjectMock).toHaveBeenCalledWith(PROJECT_ID, 'MANUAL');
    expect(res.body).toMatchObject({
      success: true,
      message: 'Check completed',
      data: {
        check: {
          id: 'check-1',
          status: 'DOWN',
          statusCode: 500,
          errorType: 'UNEXPECTED_STATUS',
          trigger: 'MANUAL',
          checkedAt: '2026-09-28T20:00:00.000Z',
        },
        project: { id: PROJECT_ID, status: 'DOWN', totalChecks: 11, failedChecks: 1 },
      },
    });
    expect(res.body.data.check).not.toHaveProperty('jobId');
  });

  it('refuses a second manual check within the cooldown and says how long to wait', async () => {
    stubProject(buildProject());
    prismaMock.monitoringCheck.findFirst.mockResolvedValue({
      checkedAt: new Date(Date.now() - 10_000),
    });

    const res = await api()
      .post(url)
      .set(...auth);

    expect(res.status).toBe(429);
    expect(res.body.message).toMatch(/Try again in (19|20) seconds\./);
    expect(checkProjectMock).not.toHaveBeenCalled();
    expect(prismaMock.monitoringCheck.findFirst).toHaveBeenCalledWith({
      where: { projectId: PROJECT_ID, trigger: 'MANUAL' },
      orderBy: { checkedAt: 'desc' },
      select: { checkedAt: true },
    });
  });

  it('allows a manual check once the cooldown has passed', async () => {
    stubProject(buildProject());
    prismaMock.monitoringCheck.findFirst.mockResolvedValue({
      checkedAt: new Date(Date.now() - 31_000),
    });

    const res = await api()
      .post(url)
      .set(...auth);

    expect(res.status).toBe(200);
  });

  it('checks a paused project without resuming it', async () => {
    const paused = buildProject({ isActive: false });
    stubProject(paused);

    const res = await api()
      .post(url)
      .set(...auth);

    expect(res.status).toBe(200);
    expect(res.body.data.project.isActive).toBe(false);
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown or foreign project', async () => {
    const res = await api()
      .post(url)
      .set(...auth);

    expect(res.status).toBe(404);
    expect(checkProjectMock).not.toHaveBeenCalled();
  });

  it('returns 404 when the project is deleted during the check', async () => {
    stubProject(buildProject());
    checkProjectMock.mockResolvedValue({ skipped: true, reason: 'PROJECT_NOT_FOUND' });

    const res = await api()
      .post(url)
      .set(...auth);

    expect(res.status).toBe(404);
  });

  it('returns 401 without a token', async () => {
    const res = await api().post(url);

    expect(res.status).toBe(401);
  });

  it('returns 400 for an id that is not a UUID', async () => {
    const res = await api()
      .post('/api/projects/123/check')
      .set(...auth);

    expect(res.status).toBe(400);
  });
});
