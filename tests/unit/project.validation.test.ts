import { describe, expect, it } from 'vitest';
import { project_validation } from '../../src/app/modules/project/project.validation.js';

const { create_project, update_project, list_projects_query, project_id_params } =
  project_validation;

const valid = {
  name: 'TechZaa API',
  liveUrl: 'https://techzaa.tech',
  healthCheckUrl: 'https://api.techzaa.tech/health',
};

const issuesOf = (result: { success: boolean; error?: { issues: unknown[] } }) =>
  result.success ? [] : (result.error?.issues ?? []);

describe('create_project', () => {
  it('accepts the required fields and leaves the defaults to the database', () => {
    expect(create_project.parse(valid)).toEqual(valid);
  });

  it('accepts every optional field within its limits', () => {
    const body = {
      ...valid,
      method: 'HEAD',
      expectedStatusCode: 204,
      intervalMinutes: 20,
      timeoutMs: 30000,
      isActive: false,
    };

    expect(create_project.parse(body)).toEqual(body);
  });

  it('trims the name and URLs', () => {
    expect(
      create_project.parse({
        name: '  TechZaa  ',
        liveUrl: ' https://techzaa.tech ',
        healthCheckUrl: ' https://api.techzaa.tech/health ',
      }),
    ).toEqual({ ...valid, name: 'TechZaa' });
  });

  it.each([
    ['name', undefined],
    ['name', 'A'],
    ['name', 'x'.repeat(101)],
    ['liveUrl', undefined],
    ['liveUrl', 'not a url'],
    ['liveUrl', 'ftp://techzaa.tech'],
    ['healthCheckUrl', 'file:///etc/passwd'],
    ['healthCheckUrl', 'https://user:pass@api.techzaa.tech'],
    ['healthCheckUrl', `https://api.techzaa.tech/${'a'.repeat(2048)}`],
    ['method', 'PUT'],
    ['expectedStatusCode', 99],
    ['expectedStatusCode', 600],
    ['expectedStatusCode', 200.5],
    ['expectedStatusCode', '200'],
    ['intervalMinutes', 5],
    ['intervalMinutes', 60],
    ['timeoutMs', 999],
    ['timeoutMs', 30001],
    ['isActive', 'yes'],
  ])('rejects %s = %j', (field, value) => {
    const result = create_project.safeParse({ ...valid, [field]: value });

    expect(result.success).toBe(false);
    expect(issuesOf(result)).toContainEqual(expect.objectContaining({ path: [field] }));
  });

  it.each([
    ['status', 'UP'],
    ['totalChecks', 5],
    ['successfulChecks', 5],
    ['failedChecks', 0],
    ['consecutiveFailures', 0],
    ['lastCheckedAt', '2026-09-28T19:40:00Z'],
    ['nextCheckAt', '2026-09-28T19:40:00Z'],
    ['responseTimeMs', 10],
    ['ownerId', 'someone-else'],
    ['id', 'forced-id'],
  ])('rejects the worker-owned or unknown field %s', (field, value) => {
    const result = create_project.safeParse({ ...valid, [field]: value });

    expect(result.success).toBe(false);
    expect(issuesOf(result)).toContainEqual(
      expect.objectContaining({ code: 'unrecognized_keys', keys: [field] }),
    );
  });
});

describe('update_project', () => {
  it('accepts a single field', () => {
    expect(update_project.parse({ isActive: false })).toEqual({ isActive: false });
  });

  it('rejects an empty body', () => {
    expect(update_project.safeParse({}).success).toBe(false);
  });

  it('rejects worker-owned fields', () => {
    expect(update_project.safeParse({ status: 'UP' }).success).toBe(false);
  });

  it('applies the create limits', () => {
    expect(update_project.safeParse({ intervalMinutes: 10 }).success).toBe(false);
    expect(update_project.safeParse({ name: 'A' }).success).toBe(false);
  });
});

describe('list_projects_query', () => {
  it('applies the defaults', () => {
    expect(list_projects_query.parse({})).toEqual({
      sortBy: 'name',
      order: 'asc',
      page: 1,
      limit: 20,
    });
  });

  it('parses strings from the query string', () => {
    expect(
      list_projects_query.parse({
        q: ' tech ',
        status: 'DOWN',
        isActive: 'false',
        sortBy: 'lastCheckedAt',
        order: 'desc',
        page: '3',
        limit: '100',
      }),
    ).toEqual({
      q: 'tech',
      status: 'DOWN',
      isActive: false,
      sortBy: 'lastCheckedAt',
      order: 'desc',
      page: 3,
      limit: 100,
    });
  });

  it.each([
    ['status', 'BROKEN'],
    ['isActive', 'yes'],
    ['sortBy', 'password'],
    ['order', 'sideways'],
    ['page', '0'],
    ['limit', '0'],
    ['limit', '101'],
    ['unknown', 'x'],
  ])('rejects %s = %j', (field, value) => {
    expect(list_projects_query.safeParse({ [field]: value }).success).toBe(false);
  });
});

describe('project_id_params', () => {
  it('accepts a UUID and rejects anything else', () => {
    expect(
      project_id_params.safeParse({ id: '6f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f' }).success,
    ).toBe(true);
    expect(project_id_params.safeParse({ id: '123' }).success).toBe(false);
  });
});
