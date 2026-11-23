import { NextFunction, Request, Response } from 'express';
import { validateOrganizationPayload } from '@packages/validation';
import { CREATED } from '../../constants/httpStatus';
import { sendSuccess } from '../../utils/response';
import { AppError } from '../../utils/appError';
import { createOrganization, editOrganization, getOrganization } from './organization.service';

function inputFrom(req: Request) {
  const parsed = validateOrganizationPayload(req.body);
  if (!parsed.isValid || !parsed.value) {
    throw new AppError('Validation failed', 400);
  }
  return parsed.value;
}

export async function show(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getOrganization(), 'Organization profile retrieved');
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const profile = await createOrganization(inputFrom(req), req.user!.id, req);
    sendSuccess(res, profile, 'Organization profile created', CREATED);
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const profile = await editOrganization(inputFrom(req), req.user!.id, req);
    sendSuccess(res, profile, 'Organization profile updated');
  } catch (err) {
    next(err);
  }
}
