import type { ZodError } from 'zod';
import type { TErrorSources, TGenericErrorResponse } from '../types/error.js';

const handleZodError = (err: ZodError): TGenericErrorResponse => {
  const errorSources: TErrorSources = err.issues.map((issue) => ({
    // Unknown keys are reported on the object itself, so name them instead.
    path:
      issue.code === 'unrecognized_keys'
        ? issue.keys.join(', ')
        : ((issue.path[issue.path.length - 1] as string | number | undefined) ?? ''),
    message: issue.message,
  }));

  return {
    statusCode: 400,
    message: 'Validation Error',
    errorSources,
  };
};

export default handleZodError;
