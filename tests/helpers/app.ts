import request from 'supertest';
import { vi } from 'vitest';
import app from '../../src/app.js';

/**
 * One express instance per test file (vitest isolates the module registry per
 * file). No port is opened: supertest binds an ephemeral server per request.
 */
export const api = () => request(app);

/** Keeps cookies between requests, for flows that depend on `Set-Cookie`. */
export const apiAgent = () => request.agent(app);

/**
 * Re-imports the app with the module registry cleared, so env vars read at
 * import time (social providers, rate limits) can be changed by a test.
 * The mocks are cached on `globalThis`, so they survive the reset.
 */
export const loadFreshApp = async () => {
  vi.resetModules();
  const { default: freshApp } = await import('../../src/app.js');
  return request(freshApp);
};

export { app };
