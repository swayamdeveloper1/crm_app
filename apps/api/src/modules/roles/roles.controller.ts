import { NextFunction, Request, Response } from 'express';
import { CREATED } from '../../constants/httpStatus';
import { sendSuccess } from '../../utils/response';
import { createRole, getAllRoles, getPermissionRegistry, getRole, setRoleActive, updateRole } from './roles.service';

export async function getRegistry(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, getPermissionRegistry(), 'Permission registry retrieved');
  } catch (err) {
    next(err);
  }
}

export async function getAll(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getAllRoles(), 'Roles retrieved');
  } catch (err) {
    next(err);
  }
}

export async function getOne(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getRole(req.params.id), 'Role retrieved');
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await createRole(req.body, req.user!.id, req.user!.permissions, req), 'Role created', CREATED);
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await updateRole(req.params.id, req.body, req.user!.id, req.user!.permissions, req), 'Role updated');
  } catch (err) {
    next(err);
  }
}

export async function setActive(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const active = req.body?.isActive === true;
    sendSuccess(res, await setRoleActive(req.params.id, active, req.user!.id, req), active ? 'Role activated' : 'Role deactivated');
  } catch (err) {
    next(err);
  }
}
