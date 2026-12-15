import { describe, expect, it } from 'vitest';
import { configs } from '../../src/app/configs/index.js';
import { jwtHelpers } from '../../src/app/utils/JWT.js';
import { api } from '../helpers/app.js';
import { buildAccount, TEST_EMAIL, TEST_PASSWORD } from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

const url = '/api/auth/sign-in';
const credentials = { email: TEST_EMAIL, password: TEST_PASSWORD };

/** Same message for every failure, so the route cannot be used to find accounts. */
const INVALID_CREDENTIALS = 'Invalid email or password';

describe(`POST ${url}`, () => {
  it('returns the token and account summary and sets a hardened cookie', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());

    const res = await api().post(url).send(credentials);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      message: 'User logged in successfully',
      data: { account: { id: 'account-1', email: TEST_EMAIL, role: 'ADMIN' } },
      meta: null,
    });
    expect(Object.keys(res.body.data).sort()).toEqual(['accessToken', 'account']);
    expect(Object.keys(res.body.data.account).sort()).toEqual(['email', 'id', 'role']);

    const payload = jwtHelpers.verifyToken(res.body.data.accessToken, configs.jwt.access_token);
    expect(payload).toMatchObject({ accountId: 'account-1', email: TEST_EMAIL, role: 'ADMIN' });

    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    expect(cookie).toContain(`access_token=${res.body.data.accessToken}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain(`Max-Age=${7 * 24 * 60 * 60}`);
    expect(cookie).not.toContain('Secure');
  });

  it('puts only the account id, email and role in the token', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());

    const res = await api().post(url).send(credentials);
    const payload = jwtHelpers.verifyToken(res.body.data.accessToken, configs.jwt.access_token);

    expect(Object.keys(payload).sort()).toEqual(['accountId', 'email', 'exp', 'iat', 'role']);
  });

  it('looks the account up by the normalized email', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());

    await api()
      .post(url)
      .send({ ...credentials, email: 'ADMIN@Example.com' });

    expect(prismaMock.account.findUnique).toHaveBeenCalledWith({
      where: { email: TEST_EMAIL },
    });
  });

  it('rejects an unknown email with the generic message', async () => {
    prismaMock.account.findUnique.mockResolvedValue(null);

    const res = await api().post(url).send(credentials);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe(INVALID_CREDENTIALS);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('rejects a wrong password with the same generic message', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());

    const res = await api()
      .post(url)
      .send({ ...credentials, password: 'WrongPassword1' });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe(INVALID_CREDENTIALS);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    ['a deleted account', { isDeleted: true }],
    ['a non-admin account', { role: 'USER' as const }],
    ['an account without a password', { password: null }],
  ])('rejects %s with the same generic message', async (_label, overrides) => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount(overrides));

    const res = await api().post(url).send(credentials);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe(INVALID_CREDENTIALS);
  });

  it('does not require email verification', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount({ isAccountVerified: false }));

    const res = await api().post(url).send(credentials);

    expect(res.status).toBe(200);
  });

  it.each([
    ['a missing password', { email: TEST_EMAIL }, 'password'],
    ['an empty password', { email: TEST_EMAIL, password: '' }, 'password'],
    [
      'a password over 128 characters',
      { email: TEST_EMAIL, password: 'a'.repeat(129) },
      'password',
    ],
    ['an invalid email', { email: 'nope', password: TEST_PASSWORD }, 'email'],
  ])('rejects %s with 400', async (_label, body, field) => {
    const res = await api().post(url).send(body);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation Error');
    expect(res.body.errorSources.map((source: { path: string }) => source.path)).toContain(field);
    expect(prismaMock.account.findUnique).not.toHaveBeenCalled();
  });
});
