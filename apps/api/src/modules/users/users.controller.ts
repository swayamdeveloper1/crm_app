import { NextFunction, Request, Response } from 'express';
import { CREATED } from '../../constants/httpStatus';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { createUser, getAllUsers, getUserById, setActive, startPasswordReset, updateUser } from './users.service';

export async function getAll(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;
    const result = await getAllUsers(role, req.query as Record<string, string | undefined>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Users retrieved successfully');
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getUserById(req.params.id), 'User retrieved');
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await createUser(req.body, req.user!.id, req.user!.permissions, req), 'User created', CREATED);
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await updateUser(req.params.id, req.body, req.user!.id, req.user!.permissions, req), 'User updated successfully');
  } catch (err) {
    next(err);
  }
}

export async function activate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await setActive(req.params.id, true, req.user!.id, req.user!.permissions, req), 'User activated');
  } catch (err) {
    next(err);
  }
}

export async function deactivate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await setActive(req.params.id, false, req.user!.id, req.user!.permissions, req), 'User deactivated');
  } catch (err) {
    next(err);
  }
}

export async function reset(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await startPasswordReset(req.params.id, req.user!.id, req), 'Password reset initiated');
  } catch (err) {
    next(err);
  }
}

export function refuseDelete(_req: Request, res: Response): void {
  res.status(405).json({
    success: false,
    message: 'Users are deactivated, not deleted'
  });
}
