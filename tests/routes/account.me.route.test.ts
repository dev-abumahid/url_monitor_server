import { describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';
import { bearer, buildMeRow, signAccessToken } from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

const url = '/api/auth/me';

describe(`GET ${url}`, () => {
  it('returns only the public account fields for a bearer token', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildMeRow());

    const res = await api()
      .get(url)
      .set(...bearer(signAccessToken()));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'Account fetched successfully',
      data: {
        id: 'account-1',
        email: 'admin@example.com',
        role: 'ADMIN',
        createdAt: '2026-01-01T00:00:00.000Z',
        profile: { fullName: 'Admin' },
      },
      meta: null,
    });

    // The account comes from the token, never from a client supplied id, and
    // the query itself never selects sensitive columns.
    const [{ where, select }] = prismaMock.account.findUnique.mock.calls[0];
    expect(where).toEqual({ id: 'account-1' });
    expect(select).not.toHaveProperty('password');
    expect(select).not.toHaveProperty('lastOtp');
  });

  it('accepts the token from the access_token cookie', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildMeRow());

    const res = await api()
      .get(url)
      .set('Cookie', [`access_token=${signAccessToken()}`]);

    expect(res.status).toBe(200);
  });

  it('also accepts a bare token in the Authorization header', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildMeRow());

    const res = await api().get(url).set('Authorization', signAccessToken());

    expect(res.status).toBe(200);
  });

  it('rejects a request without any token', async () => {
    const res = await api().get(url);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('You are not authorize!!');
    expect(prismaMock.account.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a malformed token', async () => {
    const res = await api()
      .get(url)
      .set(...bearer('garbage.token.value'));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid token');
  });

  it('rejects a token signed with another secret', async () => {
    const [header, payload] = signAccessToken().split('.');
    const tampered = `${header}.${payload}.invalidsignature`;

    const res = await api()
      .get(url)
      .set(...bearer(tampered));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid token');
  });

  it('rejects an expired token with a message that tells the client to re-authenticate', async () => {
    const res = await api()
      .get(url)
      .set(...bearer(signAccessToken({ expiresIn: '-1s' })));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Token expired, please sign in again');
  });

  it('rejects a non-admin token', async () => {
    const res = await api()
      .get(url)
      .set(...bearer(signAccessToken({ role: 'USER' })));

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('You do not have permission to access this resource');
    expect(prismaMock.account.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a valid token whose account was deleted', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildMeRow({ isDeleted: true }));

    const res = await api()
      .get(url)
      .set(...bearer(signAccessToken()));

    expect(res.status).toBe(401);
  });

  it('rejects a valid token whose account no longer exists', async () => {
    const res = await api()
      .get(url)
      .set(...bearer(signAccessToken()));

    expect(res.status).toBe(401);
  });
});
