import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type SuperTest from 'supertest';
import { loadFreshApp } from '../helpers/app.js';
import { buildAccount, TEST_EMAIL, TEST_PASSWORD } from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

/**
 * The limiters are inert while testing (`RATE_LIMIT_ENABLED=false`), otherwise
 * the rest of the suite would trip them. This file turns them on with tiny
 * limits and re-imports the app, so the 429 contract is still covered.
 */
const originalEnv = { ...process.env };

let request: SuperTest.Agent;

beforeAll(async () => {
  Object.assign(process.env, {
    RATE_LIMIT_ENABLED: 'true',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_AUTH: '3',
    RATE_LIMIT_CREDENTIAL: '2',
  });
  request = (await loadFreshApp()) as unknown as SuperTest.Agent;
});

afterAll(() => {
  process.env = { ...originalEnv };
});

describe('credential rate limiter', () => {
  it('blocks the third sign-in attempt from the same client', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());
    const body = { email: TEST_EMAIL, password: TEST_PASSWORD };

    const first = await request.post('/api/auth/sign-in').send(body);
    const second = await request.post('/api/auth/sign-in').send(body);
    const third = await request.post('/api/auth/sign-in').send(body);

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(third.status).toBe(429);
    expect(third.body).toMatchObject({
      success: false,
      message: 'Too many attempts, please try again in a few minutes',
    });

    // draft-7 advertises the window in a single `RateLimit` header.
    expect(third.headers.ratelimit).toContain('limit=2');
    expect(third.headers['ratelimit-policy']).toBeDefined();
  });
});

describe('auth rate limiter', () => {
  it('blocks the fourth sign-out in the window', async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await request.post('/api/auth/sign-out');
      statuses.push(res.status);
    }

    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
