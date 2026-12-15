import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler } from 'express';
// jsonwebtoken is CommonJS, so its error classes have to be reached through
// the default export.
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';
import { configs } from '../configs/index.js';
import handleZodError from '../errors/zodError.js';
import { logger } from '../lib/logger.js';
import type { TErrorSources } from '../types/error.js';
import { AppError } from '../utils/app_error.js';

const single = (message: string, path = ''): TErrorSources => [{ path, message }];

/** Errors raised by the body parsers carry a `type` and an http `status`. */
const bodyParserError = (err: unknown): { type: string; status: number } | null => {
  if (typeof err !== 'object' || err === null) return null;
  const { type, status } = err as { type?: unknown; status?: unknown };
  return typeof type === 'string' && typeof status === 'number' ? { type, status } : null;
};

const globalErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let statusCode = 500;
  let message = 'Something went wrong!';
  let errorSources: TErrorSources = single('Something went wrong');

  if (err instanceof ZodError) {
    const simplifiedError = handleZodError(err);
    statusCode = simplifiedError.statusCode;
    message = simplifiedError.message;
    errorSources = simplifiedError.errorSources;
  } else if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    errorSources = err.errorSources ?? single(err.message);
  } else if (err instanceof jwt.TokenExpiredError) {
    statusCode = 401;
    message = 'Token expired, please sign in again';
    errorSources = single(message);
  } else if (err instanceof jwt.JsonWebTokenError) {
    statusCode = 401;
    message = 'Invalid token';
    errorSources = single(message);
  } else if (bodyParserError(err)?.type === 'entity.too.large') {
    statusCode = 413;
    message = 'Request body is too large';
    errorSources = single(message);
  } else if (bodyParserError(err)?.type === 'entity.parse.failed') {
    statusCode = 400;
    message = 'Malformed JSON body';
    errorSources = single(message);
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      statusCode = 409;
      const target = (err.meta?.target as string[] | string | undefined) ?? '';
      const field = Array.isArray(target) ? target.join(', ') : String(target);
      message = `A record with this ${field || 'value'} already exists`;
      errorSources = single(message, field);
    } else if (err.code === 'P2025') {
      statusCode = 404;
      message = 'Record not found';
      errorSources = single(message);
    } else {
      statusCode = 400;
      message = 'Database request failed';
      errorSources = single(message);
    }
  } else if (err instanceof Error) {
    // Unexpected errors keep the generic message so internals are not leaked.
    errorSources = single(configs.env === 'development' ? err.message : message);
    if (configs.env === 'development') {
      message = err.message;
    }
  }

  if (statusCode >= 500) {
    logger.error(err, 'Unhandled error:');
  }

  res.status(statusCode).json({
    success: false,
    message,
    errorSources,
    // The raw error and stack can contain tokens or query fragments.
    stack: configs.env === 'development' ? err?.stack : undefined,
  });
};

export default globalErrorHandler;
