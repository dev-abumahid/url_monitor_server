import { describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';
import { TEST_EMAIL, TEST_PASSWORD } from '../helpers/factories.js';

const ALLOWED_ORIGIN = 'http://localhost:5173';
const EVIL_ORIGIN = 'http://evil.example';

describe('security headers', () => {
  it('adds helmet headers to every response', async () => {
    const res = await api().get('/api/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('does not upgrade insecure requests outside production', async () => {
    const res = await api().get('/api/health');

    expect(res.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
  });

  it('serves the Swagger UI without inline scripts that the CSP would block', async () => {
    const res = await api().get('/docs/');

    expect(res.status).toBe(200);
    expect(res.text).not.toMatch(/<script>(?!\s*<\/script>)/);
  });
});

describe('CORS allowlist', () => {
  it('echoes an allowed origin and allows credentials', async () => {
    const res = await api().get('/api/health').set('Origin', ALLOWED_ORIGIN);

    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('sends no allow-origin header to a disallowed origin', async () => {
    const res = await api().get('/api/health').set('Origin', EVIL_ORIGIN);

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers a preflight from an allowed origin', async () => {
    const res = await api()
      .options('/api/auth/sign-in')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
  });

  it('serves requests without an Origin header', async () => {
    const res = await api().get('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('body limit', () => {
  it('rejects a JSON body larger than 100 KB with 413', async () => {
    const res = await api()
      .post('/api/auth/sign-in')
      .send({ email: TEST_EMAIL, password: 'a'.repeat(101 * 1024) });

    expect(res.status).toBe(413);
    expect(res.body.message).toBe('Request body is too large');
  });
});

describe('CSRF protection', () => {
  it('rejects a state changing request from a disallowed origin', async () => {
    const res = await api().post('/api/auth/sign-out').set('Origin', EVIL_ORIGIN);

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Request origin is not allowed');
  });

  it('accepts a state changing request from an allowed origin', async () => {
    const res = await api().post('/api/auth/sign-out').set('Origin', ALLOWED_ORIGIN);

    expect(res.status).toBe(200);
  });

  it('rejects a form encoded body, which a cross site form could send', async () => {
    const res = await api()
      .post('/api/auth/sign-in')
      .type('form')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

    expect(res.status).toBe(415);
    expect(res.body.message).toBe('Request body must be JSON');
  });

  it('does not restrict safe methods', async () => {
    const res = await api().get('/api/health').set('Origin', EVIL_ORIGIN);

    expect(res.status).toBe(200);
  });
});
