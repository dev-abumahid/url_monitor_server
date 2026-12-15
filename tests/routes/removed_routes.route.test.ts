import { describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';

/** Public sign-up and the starter's email, reset and social flows were removed (D-7). */
const removedRoutes = [
  ['post', '/api/auth/sign-up'],
  ['put', '/api/auth/verify-otp'],
  ['put', '/api/auth/verify-link'],
  ['put', '/api/auth/resend-otp'],
  ['put', '/api/auth/forget-password'],
  ['put', '/api/auth/reset-password'],
  ['get', '/api/auth/social/providers'],
  ['get', '/api/auth/social/google'],
  ['get', '/api/auth/social/google/callback'],
  ['patch', '/api/profile'],
] as const;

describe('removed starter routes', () => {
  it.each(removedRoutes)('%s %s answers 404', async (method, path) => {
    const res = await api()[method](path).send({});

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Sorry Route is not found!! 😴😴😴');
  });
});
