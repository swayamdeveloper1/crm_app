import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { getAllPermissions } from './permissions.service';

export async function getAll(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const permissions = await getAllPermissions();
    sendSuccess(res, permissions, 'Permissions retrieved');
  } catch (err) {
    next(err);
  }
}
