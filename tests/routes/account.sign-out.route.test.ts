import { describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';
import { signAccessToken } from '../helpers/factories.js';

const url = '/api/auth/sign-out';

describe(`POST ${url}`, () => {
  it('clears the access token cookie with the attributes used to set it', async () => {
    const res = await api()
      .post(url)
      .set('Cookie', [`access_token=${signAccessToken()}`]);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'User logged out successfully',
      data: null,
      meta: null,
    });

    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    expect(cookie).toContain('access_token=;');
    expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('is safe to call without a session', async () => {
    const res = await api().post(url);

    expect(res.status).toBe(200);
  });
});
