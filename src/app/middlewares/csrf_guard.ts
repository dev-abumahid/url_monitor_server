import type { NextFunction, Request, Response } from 'express';
import { configs } from '../configs/index.js';
import { AppError } from '../utils/app_error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const hasBody = (req: Request): boolean =>
  req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;

/**
 * The auth cookie is `SameSite=None` in production, so the browser attaches it
 * to cross site requests. State changing requests are only accepted from an
 * allowed origin, and bodies must be JSON, which a plain HTML form cannot send.
 */
const csrfGuard = (req: Request, _res: Response, next: NextFunction) => {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.headers.origin;
  if (origin && !configs.cors_origins.includes(origin)) {
    return next(new AppError('Request origin is not allowed', 403));
  }

  if (hasBody(req) && !req.is('application/json')) {
    return next(new AppError('Request body must be JSON', 415));
  }

  next();
};

export default csrfGuard;
