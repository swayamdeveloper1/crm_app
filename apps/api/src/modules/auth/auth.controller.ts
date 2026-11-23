import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import {
  changePassword,
  completePasswordReset,
  getCurrentUser,
  login,
  logout,
  requestPasswordReset,
  updateOwnProfile
} from './auth.service';

export async function loginController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await login(req.body, req);
    sendSuccess(res, result, 'Login successful');
  } catch (err) {
    next(err);
  }
}

export async function logoutController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await logout(req.user!.id, req);
    sendSuccess(res, null, 'Signed out');
  } catch (err) {
    next(err);
  }
}

export async function me(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await getCurrentUser(req.user!.id);
    sendSuccess(res, user, 'Profile retrieved');
  } catch (err) {
    next(err);
  }
}

export async function passwordController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await changePassword(req.user!.id, req.body, req);
    sendSuccess(res, null, 'Password changed');
  } catch (err) {
    next(err);
  }
}

export async function profileController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await updateOwnProfile(req.user!.id, req.body, req);
    sendSuccess(res, user, 'Profile updated');
  } catch (err) {
    next(err);
  }
}

export async function forgotController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await requestPasswordReset(req.body.email, req);
    sendSuccess(res, null, 'If the account exists, a reset has been initiated');
  } catch (err) {
    next(err);
  }
}

export async function resetController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await completePasswordReset(req.body, req);
    sendSuccess(res, null, 'Password reset');
  } catch (err) {
    next(err);
  }
}
