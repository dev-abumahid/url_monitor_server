import { configs } from '../configs/index.js';

/**
 * What to log for an unexpected error: the full error (with stack) during
 * development, only its name, code and message in production logs.
 */
export const loggableError = (error: unknown): unknown => {
  if (configs.env !== 'production' || !(error instanceof Error)) return error;
  const { code } = error as { code?: unknown };
  return { type: error.name, message: error.message, ...(code !== undefined && { code }) };
};
