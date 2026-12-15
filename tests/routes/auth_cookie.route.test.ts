import { afterEach, describe, expect, it } from 'vitest';
import { loadFreshApp } from '../helpers/app.js';
import { buildAccount, TEST_EMAIL, TEST_PASSWORD } from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

/**
 * Cookie flags are read from the env at import time, so every case re-imports
 * the app with its own settings.
 */
const originalEnv = { ...process.env };
const PRODUCTION_SECRET = 'a-production-grade-access-token-secret-value';

afterEach(() => {
  process.env = { ...originalEnv };
});

const signInWith = async (env: Record<string, string>) => {
  Object.assign(process.env, env);
  const request = await loadFreshApp();
  prismaMock.account.findUnique.mockResolvedValue(buildAccount());

  const res = await request
    .post('/api/auth/sign-in')
    .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

  expect(res.status).toBe(200);
  const [cookie] = res.headers['set-cookie'] as unknown as string[];
  return cookie;
};

describe('auth cookie', () => {
  it('is Secure and SameSite=None in production, where frontend and API are on different sites', async () => {
    const cookie = await signInWith({ NODE_ENV: 'production', ACCESS_TOKEN: PRODUCTION_SECRET });

    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=None');
    expect(cookie).toContain('Path=/');
  });

  it('keeps Secure in production when SameSite is overridden to Lax', async () => {
    const cookie = await signInWith({
      NODE_ENV: 'production',
      ACCESS_TOKEN: PRODUCTION_SECRET,
      COOKIE_SAME_SITE: 'lax',
    });

    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('forces Secure whenever SameSite=None is chosen', async () => {
    const cookie = await signInWith({ COOKIE_SAME_SITE: 'none' });

    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=None');
  });

  it('follows ACCESS_EXPIRES for its lifetime', async () => {
    const cookie = await signInWith({ ACCESS_EXPIRES: '2h' });

    expect(cookie).toContain('Max-Age=7200');
  });
});
