import { NextFunction, Request, Response } from 'express';
import logger from '../utils/logger';
import { toPublicError } from '../utils/appError';

export default function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const publicError = toPublicError(err);
  const detail = err instanceof Error ? err.message : 'Unknown error';
  logger.error(detail, { path: req.path, statusCode: publicError.statusCode });

  res.status(publicError.statusCode).json({
    success: false,
    message: publicError.message
  });
}
