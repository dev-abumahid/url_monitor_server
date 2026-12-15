import type { TErrorSources } from '../types/error.js';

export class AppError extends Error {
  public statusCode: number;
  /** Field level details, for example which input a validation error belongs to. */
  public errorSources?: TErrorSources;

  constructor(message: string, statusCode: number, errorSources?: TErrorSources) {
    super(message);
    this.statusCode = statusCode;
    this.errorSources = errorSources;
    Error.captureStackTrace(this, this.constructor);
  }
}
