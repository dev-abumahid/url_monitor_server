import { rateLimit } from 'express-rate-limit';
import { configs } from '../configs/index.js';
import { AppError } from '../utils/app_error.js';

const { enabled, window_ms, auth_limit, credential_limit } = configs.rate_limit;

const handler = (message: string) => () => {
  throw new AppError(message, 429);
};

/** Shared options, so every limiter reports itself the same way. */
const base = {
  windowMs: window_ms,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // Keeps the limiter wired up but inert (used by the test suite), instead of
  // leaving the routes without the middleware at all.
  skip: () => !enabled,
} as const;

/** Broad protection for the whole auth surface, keyed by client ip. */
export const authRateLimiter = rateLimit({
  ...base,
  limit: auth_limit,
  handler: handler('Too many requests, please try again later'),
});

/**
 * Tighter per ip limit for credential checks. Deliberately not keyed by email:
 * that would let anyone lock a specific account out of signing in.
 */
export const credentialRateLimiter = rateLimit({
  ...base,
  limit: credential_limit,
  handler: handler('Too many attempts, please try again in a few minutes'),
});
