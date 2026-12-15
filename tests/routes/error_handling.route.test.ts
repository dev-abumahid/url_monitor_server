import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { api, loadFreshApp } from '../helpers/app.js';
import {
  bearer,
  buildAccount,
  signAccessToken,
  TEST_EMAIL,
  TEST_PASSWORD,
} from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

/**
 * The error handler is the last middleware of every route, so it is covered
 * here through real requests rather than by calling it directly.
 */
const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError(`prisma failed with ${code}`, {
    code,
    clientVersion: '7.0.0',
    meta,
  });

const signIn = () =>
  api().post('/api/auth/sign-in').send({ email: TEST_EMAIL, password: TEST_PASSWORD });

const changePassword = () => {
  prismaMock.account.findUnique.mockResolvedValue(buildAccount());
  return api()
    .put('/api/auth/change-password')
    .set(...bearer(signAccessToken()))
    .send({ oldPassword: TEST_PASSWORD, newPassword: 'BrandNewPass123!' });
};

describe('prisma errors are translated to api errors', () => {
  it('turns a unique constraint violation into 409 and names the field', async () => {
    prismaMock.account.update.mockRejectedValue(prismaError('P2002', { target: ['email'] }));

    const res = await changePassword();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      success: false,
      message: 'A record with this email already exists',
      errorSources: [{ path: 'email', message: 'A record with this email already exists' }],
    });
  });

  it('turns a missing record into 404', async () => {
    prismaMock.account.update.mockRejectedValue(prismaError('P2025'));

    const res = await changePassword();

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Record not found');
  });

  it('turns any other database error into 400 without leaking the query', async () => {
    prismaMock.account.update.mockRejectedValue(prismaError('P2003'));

    const res = await changePassword();

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Database request failed');
    expect(JSON.stringify(res.body)).not.toContain('prisma failed');
  });
});

describe('unexpected errors', () => {
  it('answers 500 and hides the internal message and stack', async () => {
    prismaMock.account.findUnique.mockRejectedValue(new Error('connection pool exhausted'));

    const res = await signIn();

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ success: false, message: 'Something went wrong!' });
    expect(res.body.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('connection pool');
  });

  it('reports a malformed json body as 400', async () => {
    const res = await api()
      .post('/api/auth/sign-in')
      .set('Content-Type', 'application/json')
      .send('{"email": ');

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Malformed JSON body');
  });
});

describe('response envelope', () => {
  it('uses the same shape for every successful response', async () => {
    const res = await api().post('/api/auth/sign-out');

    expect(Object.keys(res.body).sort()).toEqual(['data', 'message', 'meta', 'success']);
  });

  it('uses the same shape for every failed response', async () => {
    const res = await api().get('/api/auth/me');

    expect(Object.keys(res.body).sort()).toEqual(['errorSources', 'message', 'success']);
  });
});

describe('development mode', () => {
  it('includes the real message and the stack, which production hides', async () => {
    const originalEnv = { ...process.env };
    process.env.NODE_ENV = 'development';

    try {
      const request = await loadFreshApp();
      prismaMock.account.findUnique.mockRejectedValue(new Error('connection pool exhausted'));

      const res = await request
        .post('/api/auth/sign-in')
        .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

      expect(res.status).toBe(500);
      expect(res.body.message).toBe('connection pool exhausted');
      expect(res.body.stack).toContain('Error: connection pool exhausted');
    } finally {
      process.env = { ...originalEnv };
    }
  });
});
