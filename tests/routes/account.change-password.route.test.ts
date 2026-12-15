import bcrypt from 'bcrypt';
import { describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';
import {
  bearer,
  buildAccount,
  signAccessToken,
  TEST_PASSWORD,
  TEST_PASSWORD_HASH,
} from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

const url = '/api/auth/change-password';
const NEW_PASSWORD = 'BrandNewPass123!';
const body = { oldPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD };

const authed = () =>
  api()
    .put(url)
    .set(...bearer(signAccessToken()));

describe(`PUT ${url}`, () => {
  it('stores a new hash for the authenticated account', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());
    prismaMock.account.update.mockResolvedValue(buildAccount());

    const res = await authed().send(body);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Password Change successfully');

    const [{ where, data }] = prismaMock.account.update.mock.calls[0];
    expect(where).toEqual({ id: 'account-1' });
    expect(data.password).not.toBe(TEST_PASSWORD_HASH);
    expect(await bcrypt.compare(NEW_PASSWORD, data.password)).toBe(true);
  });

  it('requires authentication', async () => {
    const res = await api().put(url).send(body);

    expect(res.status).toBe(401);
    expect(prismaMock.account.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a wrong current password', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());

    const res = await authed().send({ ...body, oldPassword: 'NotMyPassword1' });

    expect(res.status).toBe(400);
    expect(res.body.errorSources).toEqual([
      { path: 'oldPassword', message: 'Current password is incorrect' },
    ]);
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it('refuses to set the same password again', async () => {
    const res = await authed().send({ oldPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe(
      'Old and new password are same, Please provide different password',
    );
    expect(prismaMock.account.findUnique).not.toHaveBeenCalled();
  });

  it('is limited to admin tokens', async () => {
    const res = await api()
      .put(url)
      .set(...bearer(signAccessToken({ role: 'USER' })))
      .send(body);

    expect(res.status).toBe(403);
    expect(prismaMock.account.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['the account no longer exists', null],
    ['the account is deleted', buildAccount({ isDeleted: true })],
    ['the account has no password', buildAccount({ password: null })],
  ])('answers 404 when %s', async (_label, account) => {
    prismaMock.account.findUnique.mockResolvedValue(account);

    const res = await authed().send(body);

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Account not found!!');
  });

  it.each([
    ['a missing old password', { newPassword: NEW_PASSWORD }, 'oldPassword'],
    [
      'a too short new password',
      { oldPassword: TEST_PASSWORD, newPassword: 'short' },
      'newPassword',
    ],
  ])('rejects %s with 400', async (_label, payload, field) => {
    const res = await authed().send(payload);

    expect(res.status).toBe(400);
    expect(res.body.errorSources.map((source: { path: string }) => source.path)).toContain(field);
  });
});
