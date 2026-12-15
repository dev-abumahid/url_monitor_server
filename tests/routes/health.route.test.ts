import { describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';

describe('GET /', () => {
  it('reports that the server is up', async () => {
    const res = await api().get('/');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'Server is running successful !!',
      data: null,
      meta: null,
    });
  });
});

describe('unmatched routes', () => {
  it('answers 404 with the requested url in the error sources', async () => {
    const res = await api().get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      message: 'Sorry Route is not found!! 😴😴😴',
      errorSources: [{ path: '/api/does-not-exist', message: 'Route not found' }],
    });
  });

  it('answers 404 when a known path is called with the wrong method', async () => {
    // `/api/auth/sign-up` only accepts POST.
    const res = await api().get('/api/auth/sign-up');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('cors', () => {
  it('allows a configured origin', async () => {
    const res = await api().get('/').set('Origin', 'http://localhost:3000');

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not echo an origin that is not configured', async () => {
    const res = await api().get('/').set('Origin', 'http://evil.example.com');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('GET /docs', () => {
  it('serves the swagger ui', async () => {
    const res = await api().get('/docs/').redirects(1);

    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger-ui');
  });
});
