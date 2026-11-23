import { SERVICE_UNAVAILABLE } from '../constants/httpStatus';

export class AppError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
  }
}

const PG_ERROR_CODE = /^[0-9A-Z]{5}$/;
const DATABASE_UNAVAILABLE_CODE = new Set(['08000', '08001', '08003', '08004', '08006', '57P01', '57P03', '53300']);
const CONNECTION_CODE = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND']);

function databaseUnavailable(candidate: { code?: string; message?: string }): boolean {
  if (typeof candidate.code === 'string' && (DATABASE_UNAVAILABLE_CODE.has(candidate.code) || CONNECTION_CODE.has(candidate.code))) {
    return true;
  }
  return candidate.message === 'timeout exceeded when trying to connect';
}

export function toPublicError(err: unknown): { statusCode: number; message: string } {
  if (err instanceof AppError) {
    return { statusCode: err.statusCode, message: err.message };
  }

  if (typeof err === 'object' && err !== null) {
    const candidate = err as { statusCode?: number; code?: string; message?: string };
    if (databaseUnavailable(candidate)) {
      return { statusCode: SERVICE_UNAVAILABLE, message: 'The service is temporarily unavailable' };
    }
    if (typeof candidate.code === 'string' && PG_ERROR_CODE.test(candidate.code)) {
      return { statusCode: 500, message: 'A database error occurred' };
    }
    if (
      typeof candidate.statusCode === 'number' &&
      candidate.statusCode >= 400 &&
      candidate.statusCode < 500 &&
      typeof candidate.message === 'string' &&
      candidate.message.length > 0
    ) {
      return { statusCode: candidate.statusCode, message: candidate.message };
    }
  }

  return { statusCode: 500, message: 'Internal server error' };
}
