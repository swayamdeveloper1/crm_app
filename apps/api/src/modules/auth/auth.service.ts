import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { AppError } from '../../utils/appError';
import { generateToken } from '../../services/tokenService';
import { effectiveGrants } from '../access/accessControl';
import { recordAudit, requestContext } from '../audit/audit.service';
import { Request } from 'express';
import {
  findByEmail,
  findById,
  findByResetToken,
  findGrants,
  incrementTokenVersion,
  saveResetToken,
  updatePassword,
  updateProfileName
} from './auth.repository';

const RESET_MINUTES = 30;

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  loginName: string;
  isActive: boolean;
  roles: string[];
  teamId: string | null;
  managerUserId: string | null;
  permissions: { code: string; scope: string }[];
};

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function assertPasswordStrength(password: string): void {
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new AppError('Password must be at least 8 characters and include a letter and a number', 400);
  }
}

async function toPublicUser(user: { id: string; email: string; name: string; login_name: string; is_active: boolean; roles: string[]; team_id: string | null; manager_user_id: string | null }): Promise<PublicUser> {
  const grants = effectiveGrants(await findGrants(user.id));
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    loginName: user.login_name,
    isActive: user.is_active,
    roles: user.roles ?? [],
    teamId: user.team_id,
    managerUserId: user.manager_user_id,
    permissions: grants
  };
}

export async function login(body: { email?: string; password?: string }, req: Request) {
  const email = body.email?.trim().toLowerCase() ?? '';
  const password = body.password ?? '';
  const context = requestContext(req);
  const user = await findByEmail(email);
  const passwordMatches = user ? await bcrypt.compare(password, user.password_hash) : false;

  if (!user || !passwordMatches) {
    await recordAudit({
      actorUserId: user?.id ?? null,
      action: 'auth.login.failure',
      entityType: 'user',
      entityId: user?.id ?? null,
      metadata: { email, reason: 'invalid_credentials' },
      ...context
    });
    throw new AppError('Invalid email or password', 401);
  }

  if (!user.is_active) {
    await recordAudit({
      actorUserId: user.id,
      action: 'auth.login.failure',
      entityType: 'user',
      entityId: user.id,
      metadata: { email, reason: 'disabled' },
      ...context
    });
    throw new AppError('This account is disabled', 403);
  }

  const publicUser = await toPublicUser(user);
  const token = generateToken({
    id: user.id,
    email: user.email,
    roles: publicUser.roles,
    tv: user.token_version
  });

  await recordAudit({
    actorUserId: user.id,
    action: 'auth.login.success',
    entityType: 'user',
    entityId: user.id,
    ...context
  });

  return { user: publicUser, token };
}

export async function getCurrentUser(userId: string): Promise<PublicUser> {
  const user = await findById(userId);
  if (!user) throw new AppError('User not found', 404);
  return toPublicUser(user);
}

export async function logout(userId: string, req: Request): Promise<void> {
  const { closeUserStreams } = await import('../pipeline/notificationHub');
  closeUserStreams(userId);
  await incrementTokenVersion(userId);
  await recordAudit({
    actorUserId: userId,
    action: 'auth.logout',
    entityType: 'user',
    entityId: userId,
    ...requestContext(req)
  });
}

export async function changePassword(userId: string, body: { currentPassword?: string; newPassword?: string }, req: Request): Promise<void> {
  const user = await findById(userId);
  if (!user) throw new AppError('User not found', 404);
  const currentPassword = body.currentPassword ?? '';
  const matches = await bcrypt.compare(currentPassword, user.password_hash);
  if (!matches) throw new AppError('Current password is incorrect', 401);
  assertPasswordStrength(body.newPassword ?? '');
  await updatePassword(userId, await bcrypt.hash(body.newPassword ?? '', 10));
  await recordAudit({
    actorUserId: userId,
    action: 'auth.password.changed',
    entityType: 'user',
    entityId: userId,
    ...requestContext(req)
  });
}

export async function updateOwnProfile(userId: string, body: { name?: string }, req: Request): Promise<PublicUser> {
  const name = body.name?.trim() ?? '';
  if (name.length < 2) throw new AppError('Name is required', 400);
  await updateProfileName(userId, name);
  await recordAudit({
    actorUserId: userId,
    action: 'profile.updated',
    entityType: 'user',
    entityId: userId,
    metadata: { name },
    ...requestContext(req)
  });
  return getCurrentUser(userId);
}

export async function requestPasswordReset(email: string, req: Request): Promise<void> {
  const user = await findByEmail(email.trim().toLowerCase());
  if (user && user.is_active) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + RESET_MINUTES * 60 * 1000);
    await saveResetToken(user.id, hashToken(token), expiresAt);
    await recordAudit({
      actorUserId: user.id,
      action: 'auth.password_reset.requested',
      entityType: 'user',
      entityId: user.id,
      ...requestContext(req)
    });
  }
}

export async function issuePasswordReset(userId: string, actorId: string, req: Request): Promise<{ token: string; expiresAt: string }> {
  const user = await findById(userId);
  if (!user) throw new AppError('User not found', 404);
  if (!user.is_active) throw new AppError('This account is disabled', 403);
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + RESET_MINUTES * 60 * 1000);
  await saveResetToken(user.id, hashToken(token), expiresAt);
  await recordAudit({
    actorUserId: actorId,
    action: 'auth.password_reset.initiated',
    entityType: 'user',
    entityId: user.id,
    ...requestContext(req)
  });
  return { token, expiresAt: expiresAt.toISOString() };
}

export async function completePasswordReset(body: { token?: string; newPassword?: string }, req: Request): Promise<void> {
  const token = body.token?.trim() ?? '';
  if (!token) throw new AppError('Reset token is required', 400);
  assertPasswordStrength(body.newPassword ?? '');
  const user = await findByResetToken(hashToken(token));
  if (!user || !user.is_active) throw new AppError('Reset token is invalid or expired', 401);
  await updatePassword(user.id, await bcrypt.hash(body.newPassword ?? '', 10));
  await recordAudit({
    actorUserId: user.id,
    action: 'auth.password_reset.completed',
    entityType: 'user',
    entityId: user.id,
    ...requestContext(req)
  });
}
