import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';

type TRequestSource = 'body' | 'query' | 'params';

const RequestValidator = (schema: ZodType, source: TRequestSource = 'body') => {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = await schema.parseAsync(req[source]);
      // `req.query` is a getter in Express 5, so it is redefined instead of assigned.
      Object.defineProperty(req, source, {
        value: parsed,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      next();
    } catch (err) {
      next(err);
    }
  };
};

export default RequestValidator;
