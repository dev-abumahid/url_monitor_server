import type { NextFunction, Request, Response } from 'express';

const notFound = (req: Request, res: Response, _next: NextFunction) => {
  res.status(404).json({
    success: false,
    message: 'Sorry Route is not found!! 😴😴😴',
    errorSources: [{ path: req.originalUrl, message: 'Route not found' }],
  });
};

export default notFound;
