import type { Project } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';
import { mockDns, PUBLIC_DNS } from '../helpers/dns.js';
import {
  bearer,
  buildProject,
  PROJECT_ID,
  publicProject,
  signAccessToken,
} from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

const url = '/api/projects';
const token = signAccessToken();
const auth = bearer(token);

const validBody = {
  name: 'TechZaa API',
  liveUrl: 'https://techzaa.tech',
  healthCheckUrl: 'https://api.techzaa.tech/health',
};

type TWhere = { id?: string | { not: string }; ownerId?: string; name?: string };

/** `findFirst` backed by a small in-memory table, matching the filters the service uses. */
const stubProjects = (rows: Project[]) => {
  prismaMock.project.findFirst.mockImplementation(async ({ where }: { where: TWhere }) => {
    const match = rows.find(
      (row) =>
        (where.ownerId === undefined || row.ownerId === where.ownerId) &&
        (where.name === undefined || row.name === where.name) &&
        (where.id === undefined ||
          (typeof where.id === 'string' ? row.id === where.id : row.id !== where.id.not)),
    );
    return match ? publicProject(match) : null;
  });
};

/** `update` echoes the stored row merged with the written data. */
const echoUpdates = (row: Project) => {
  prismaMock.project.update.mockImplementation(async ({ data }: { data: Partial<Project> }) =>
    publicProject({ ...row, ...data }),
  );
};

const lastUpdateData = () => prismaMock.project.update.mock.calls[0][0].data;

beforeEach(() => {
  mockDns(PUBLIC_DNS);
});

describe(`POST ${url}`, () => {
  it('creates a project for the caller with an UNKNOWN status and zero counters', async () => {
    prismaMock.project.create.mockImplementation(async ({ data }: { data: Partial<Project> }) =>
      publicProject(
        buildProject({
          ...data,
          status: 'UNKNOWN',
          lastStatusCode: null,
          responseTimeMs: null,
          lastCheckedAt: null,
          lastUpAt: null,
          totalChecks: 0,
          successfulChecks: 0,
        }),
      ),
    );

    const before = Date.now();
    const res = await api()
      .post(url)
      .set(...auth)
      .send(validBody);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      success: true,
      message: 'Project created successfully',
      data: {
        ...validBody,
        status: 'UNKNOWN',
        totalChecks: 0,
        successfulChecks: 0,
        failedChecks: 0,
        consecutiveFailures: 0,
      },
    });
    expect(res.body.data).not.toHaveProperty('ownerId');

    const [{ data }] = prismaMock.project.create.mock.calls[0];
    expect(data).toMatchObject({ ...validBody, ownerId: 'account-1', status: 'UNKNOWN' });
    expect(data.nextCheckAt.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('returns 400 for an invalid body without touching the database', async () => {
    const res = await api()
      .post(url)
      .set(...auth)
      .send({ ...validBody, name: 'A', status: 'UP' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation Error');
    expect(prismaMock.project.create).not.toHaveBeenCalled();
  });

  it('returns 409 with a field error when the name is taken', async () => {
    stubProjects([buildProject({ id: 'other-project' })]);

    const res = await api()
      .post(url)
      .set(...auth)
      .send(validBody);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      message: 'A project with this name already exists',
      errorSources: [{ path: 'name', message: 'A project with this name already exists' }],
    });
    expect(prismaMock.project.create).not.toHaveBeenCalled();
  });

  it('maps a unique constraint race to 409 as well', async () => {
    prismaMock.project.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '7.0.0',
        meta: { target: ['ownerId', 'name'] },
      }),
    );

    const res = await api()
      .post(url)
      .set(...auth)
      .send(validBody);

    expect(res.status).toBe(409);
    expect(res.body.errorSources).toEqual([
      { path: 'name', message: 'A project with this name already exists' },
    ]);
  });

  it('returns 422 naming the field when a URL points to a private address', async () => {
    mockDns({ ...PUBLIC_DNS, 'api.techzaa.tech': [{ address: '10.0.0.8', family: 4 }] });

    const res = await api()
      .post(url)
      .set(...auth)
      .send(validBody);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      success: false,
      message: 'This URL cannot be monitored',
      errorSources: [
        {
          path: 'healthCheckUrl',
          message: 'This URL points to a private or reserved network address',
        },
      ],
    });
    expect(JSON.stringify(res.body)).not.toContain('10.0.0.8');
    expect(prismaMock.project.create).not.toHaveBeenCalled();
  });

  it('returns 422 when a host name cannot be resolved', async () => {
    const res = await api()
      .post(url)
      .set(...auth)
      .send({ ...validBody, liveUrl: 'https://does-not-exist.example' });

    expect(res.status).toBe(422);
    expect(res.body.errorSources).toEqual([
      { path: 'liveUrl', message: 'The host name could not be resolved' },
    ]);
  });

  it('returns 401 without authentication', async () => {
    const res = await api().post(url).send(validBody);

    expect(res.status).toBe(401);
  });

  it('returns 403 for a non-admin token', async () => {
    const res = await api()
      .post(url)
      .set(...bearer(signAccessToken({ role: 'USER' })))
      .send(validBody);

    expect(res.status).toBe(403);
  });
});

describe(`GET ${url}`, () => {
  it('returns the first page with the default sort and meta', async () => {
    const project = buildProject();
    prismaMock.project.findMany.mockResolvedValue([publicProject(project)]);
    prismaMock.project.count.mockResolvedValue(1);

    const res = await api()
      .get(url)
      .set(...auth);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      message: 'Projects fetched successfully',
      meta: { page: 1, limit: 20, total: 1 },
    });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ id: PROJECT_ID, name: 'TechZaa API' });

    const [query] = prismaMock.project.findMany.mock.calls[0];
    expect(query).toMatchObject({
      where: { ownerId: 'account-1' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: 0,
      take: 20,
    });
    expect(prismaMock.project.count).toHaveBeenCalledWith({ where: { ownerId: 'account-1' } });
  });

  it('applies search, filters, sorting and pagination', async () => {
    prismaMock.project.count.mockResolvedValue(45);

    const res = await api()
      .get(url)
      .query({
        q: 'Tech',
        status: 'DOWN',
        isActive: 'true',
        sortBy: 'lastCheckedAt',
        order: 'desc',
        page: '3',
        limit: '10',
      })
      .set(...auth);

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 3, limit: 10, total: 45 });

    const [query] = prismaMock.project.findMany.mock.calls[0];
    expect(query).toMatchObject({
      where: {
        ownerId: 'account-1',
        status: 'DOWN',
        isActive: true,
        OR: [
          { name: { contains: 'Tech', mode: 'insensitive' } },
          { liveUrl: { contains: 'Tech', mode: 'insensitive' } },
          { healthCheckUrl: { contains: 'Tech', mode: 'insensitive' } },
        ],
      },
      orderBy: [{ lastCheckedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
      skip: 20,
      take: 10,
    });
  });

  it('only ever queries the caller’s projects', async () => {
    await api()
      .get(url)
      .set(...bearer(signAccessToken({ accountId: 'account-2' })));

    const [query] = prismaMock.project.findMany.mock.calls[0];
    expect(query.where.ownerId).toBe('account-2');
  });

  it('returns 400 for an invalid query', async () => {
    const res = await api()
      .get(url)
      .query({ limit: '500' })
      .set(...auth);

    expect(res.status).toBe(400);
    expect(prismaMock.project.findMany).not.toHaveBeenCalled();
  });

  it('returns 401 without authentication', async () => {
    const res = await api().get(url);

    expect(res.status).toBe(401);
  });
});

describe(`GET ${url}/:id`, () => {
  it('returns an owned project', async () => {
    stubProjects([buildProject()]);

    const res = await api()
      .get(`${url}/${PROJECT_ID}`)
      .set(...auth);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: PROJECT_ID, status: 'UP' });
    expect(prismaMock.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: PROJECT_ID, ownerId: 'account-1' } }),
    );
  });

  it('returns 404 for a project that does not exist', async () => {
    const res = await api()
      .get(`${url}/${PROJECT_ID}`)
      .set(...auth);

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Project not found');
  });

  it('returns 404 for another account’s project', async () => {
    stubProjects([buildProject({ ownerId: 'account-2' })]);

    const res = await api()
      .get(`${url}/${PROJECT_ID}`)
      .set(...auth);

    expect(res.status).toBe(404);
  });

  it('returns 400 for an id that is not a UUID', async () => {
    const res = await api()
      .get(`${url}/123`)
      .set(...auth);

    expect(res.status).toBe(400);
  });
});

describe(`PATCH ${url}/:id`, () => {
  it.each([
    ['healthCheckUrl', 'https://new.techzaa.tech/health'],
    ['method', 'HEAD'],
    ['expectedStatusCode', 204],
  ])('resets the monitoring state when %s changes', async (field, value) => {
    const row = buildProject({ status: 'DOWN', consecutiveFailures: 4 });
    stubProjects([row]);
    echoUpdates(row);
    const before = Date.now();

    const res = await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ [field]: value });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      [field]: value,
      status: 'UNKNOWN',
      consecutiveFailures: 0,
    });
    const data = lastUpdateData();
    expect(data).toMatchObject({ [field]: value, status: 'UNKNOWN', consecutiveFailures: 0 });
    expect(data.nextCheckAt.getTime()).toBeGreaterThanOrEqual(before);
  });

  it.each([
    ['name', 'Renamed API'],
    ['liveUrl', 'https://new.techzaa.tech'],
    ['timeoutMs', 5000],
  ])('keeps the status when only %s changes', async (field, value) => {
    const row = buildProject({ status: 'DOWN', consecutiveFailures: 4 });
    stubProjects([row]);
    echoUpdates(row);

    const res = await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ [field]: value });

    expect(res.status).toBe(200);
    expect(lastUpdateData()).toEqual({ [field]: value });
    expect(res.body.data).toMatchObject({ status: 'DOWN', consecutiveFailures: 4 });
  });

  it('does not reset anything when the target is sent unchanged', async () => {
    const row = buildProject({ status: 'DOWN' });
    stubProjects([row]);
    echoUpdates(row);

    await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ healthCheckUrl: row.healthCheckUrl, method: 'GET', expectedStatusCode: 200 });

    expect(lastUpdateData()).not.toHaveProperty('status');
    expect(lastUpdateData()).not.toHaveProperty('nextCheckAt');
  });

  it('schedules a check right away when a paused project is resumed', async () => {
    const row = buildProject({ isActive: false, nextCheckAt: null });
    stubProjects([row]);
    echoUpdates(row);
    const before = Date.now();

    const res = await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ isActive: true });

    expect(res.status).toBe(200);
    expect(lastUpdateData().nextCheckAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(lastUpdateData()).not.toHaveProperty('status');
  });

  it('pauses a project without rescheduling it', async () => {
    const row = buildProject();
    stubProjects([row]);
    echoUpdates(row);

    await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ isActive: false });

    expect(lastUpdateData()).toEqual({ isActive: false });
  });

  it('re-checks a changed URL against the SSRF rules', async () => {
    stubProjects([buildProject()]);

    const res = await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ healthCheckUrl: 'http://169.254.169.254/latest/meta-data' });

    expect(res.status).toBe(422);
    expect(res.body.errorSources[0].path).toBe('healthCheckUrl');
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });

  it('returns 409 when renaming to a name another project uses', async () => {
    stubProjects([buildProject(), buildProject({ id: 'other-project', name: 'Taken' })]);

    const res = await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ name: 'Taken' });

    expect(res.status).toBe(409);
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });

  it.each([
    ['a worker-owned field', { status: 'UP' }],
    ['an empty body', {}],
  ])('returns 400 for %s', async (_label, body) => {
    stubProjects([buildProject()]);

    const res = await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send(body);

    expect(res.status).toBe(400);
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });

  it('returns 404 for another account’s project', async () => {
    stubProjects([buildProject({ ownerId: 'account-2' })]);

    const res = await api()
      .patch(`${url}/${PROJECT_ID}`)
      .set(...auth)
      .send({ name: 'Mine now' });

    expect(res.status).toBe(404);
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });
});

describe(`DELETE ${url}/:id`, () => {
  it('deletes an owned project', async () => {
    stubProjects([buildProject()]);
    prismaMock.project.delete.mockResolvedValue(buildProject());

    const res = await api()
      .delete(`${url}/${PROJECT_ID}`)
      .set(...auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'Project deleted successfully',
      data: null,
      meta: null,
    });
    expect(prismaMock.project.delete).toHaveBeenCalledWith({ where: { id: PROJECT_ID } });
  });

  it('returns 404 for another account’s project', async () => {
    stubProjects([buildProject({ ownerId: 'account-2' })]);

    const res = await api()
      .delete(`${url}/${PROJECT_ID}`)
      .set(...auth);

    expect(res.status).toBe(404);
    expect(prismaMock.project.delete).not.toHaveBeenCalled();
  });

  it('returns 401 without authentication', async () => {
    const res = await api().delete(`${url}/${PROJECT_ID}`);

    expect(res.status).toBe(401);
  });
});
