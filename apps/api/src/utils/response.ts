import { Response } from 'express';
import { BAD_REQUEST, OK } from '../constants/httpStatus';

export function sendSuccess(res: Response, data: unknown = null, message = 'Success', statusCode = OK) {
  return res.status(statusCode).json({
    success: true,
    message,
    data
  });
}

export function sendError(res: Response, message = 'An error occurred', statusCode = BAD_REQUEST, errors: unknown = null) {
  return res.status(statusCode).json({
    success: false,
    message,
    errors
  });
}

export function sendPaginated(res: Response, items: unknown[] = [], pagination: Record<string, unknown> = {}, message = 'Fetched data successfully') {
  return res.status(OK).json({
    success: true,
    message,
    data: items,
    pagination
  });
}
