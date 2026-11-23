import bcrypt from 'bcryptjs';
import { Request } from 'express';
import { AppError } from '../../utils/appError';
import { isPermissionScope } from '../../constants/access';
import { executeTransaction } from '../../services/dbService';
import { query } from '../../config/database';
import { bestScope, PermissionGrant, scopeAtLeast } from '../access/accessControl';
import { assertPasswordStrength } from '../auth/auth.service';
import { recordAudit, requestContext } from '../audit/audit.service';
import { issuePasswordReset } from '../auth/auth.service';
import { addMember, removeMember, userTeamId } from '../teams/teams.repository';
import {
  countActiveAdmins,
  findAll,
  findById,
  insertUser,
  replaceRoles,
  roleIdsForCodes,
  updateUserRow
} from './users.repository';

export type UserWrite = {
  name?: string;
  email?: string;
  password?: string;
  roleCodes?: string[];
  teamId?: string | null;
  managerUserId?: string | null;
  isActive?: boolean;
};

function loginNameFromEmail(email: string): string {
  return email.split('@')[0].toLowerCase();
}

function parseRoles(roleCodes: string[] | undefined, required: boolean): string[] | undefined {
  if (!roleCodes) {
    if (required) throw new AppError('At least one approved role is required', 400);
    return undefined;
  }
  if (!Array.isArray(roleCodes) || roleCodes.length === 0) {
    throw new AppError('At least one approved role is required', 400);
  }
  const unique = [...new Set(roleCodes.map((code) => String(code)))];
  if (unique.some((code) => !/^[A-Z][A-Z0-9_]{1,48}$/.test(code))) {
    throw new AppError('Choose an active role', 400);
  }
  return unique;
}

async function assertCanDelegate(roleCodes: string[], grants: PermissionGrant[]): Promise<void> {
  const result = await query<{ code: string; scope: string }>(
    `SELECT p.code, rp.scope
     FROM roles r
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE r.code = ANY($1::text[])`,
    [roleCodes]
  );
  for (const grant of result.rows) {
    if (!isPermissionScope(grant.scope) || grant.scope === 'NONE') continue;
    if (!scopeAtLeast(bestScope(grants, grant.code), grant.scope)) {
      throw new AppError('You cannot assign a role with permissions beyond your own', 403);
    }
  }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

async function ensureNotLastAdmin(userId: string, nextRoles: string[] | undefined, nextActive: boolean | undefined): Promise<void> {
  const current = await findById(userId);
  if (!current) throw new AppError('User not found', 404);
  const wasAdmin = current.roles.includes('ADMIN') && current.is_active;
  const staysAdmin = (nextRoles ? nextRoles.includes('ADMIN') : current.roles.includes('ADMIN'))
    && (nextActive ?? current.is_active);
  if (wasAdmin && !staysAdmin) {
    const remaining = await countActiveAdmins(userId);
    if (remaining < 1) throw new AppError('The last active Admin cannot be removed', 409);
  }
}

export async function getAllUsers(roleCode?: string, filters: Record<string, string | undefined> = {}) {
  return findAll(roleCode, filters);
}

export async function getUserById(id: string) {
  const user = await findById(id);
  if (!user) throw new AppError('User not found', 404);
  return user;
}

export async function createUser(body: UserWrite, actorId: string, grants: PermissionGrant[], req: Request) {
  const name = body.name?.trim() ?? '';
  const email = body.email?.trim().toLowerCase() ?? '';
  if (name.length < 2) throw new AppError('Name is required', 400);
  if (!email.includes('@')) throw new AppError('A valid email is required', 400);
  assertPasswordStrength(body.password ?? '');
  const roles = parseRoles(body.roleCodes, true)!;
  await assertCanDelegate(roles, grants);
  if (body.managerUserId) {
    const manager = await findById(body.managerUserId);
    if (!manager) throw new AppError('Manager was not found', 404);
  }

  try {
    const userId = await executeTransaction(async (client) => {
      const found = await roleIdsForCodes(roles, client);
      if (found !== roles.length) throw new AppError('Choose an active role', 400);
      const id = await insertUser({
        name,
        email,
        loginName: loginNameFromEmail(email),
        passwordHash: await bcrypt.hash(body.password ?? '', 10),
        teamId: null,
        managerUserId: body.managerUserId ?? null
      }, client);
      await replaceRoles(id, roles, client);
      if (body.teamId) await addMember(body.teamId, id, client);
      return id;
    });
    await recordAudit({
      actorUserId: actorId,
      action: 'user.created',
      entityType: 'user',
      entityId: userId,
      metadata: { email, roles },
      ...requestContext(req)
    });
    await recordAudit({
      actorUserId: actorId,
      action: 'user.role_assigned',
      entityType: 'user',
      entityId: userId,
      metadata: { roles },
      ...requestContext(req)
    });
    return getUserById(userId);
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError('A user with that email already exists', 409);
    throw err;
  }
}

function requireAll(grants: PermissionGrant[], code: string): void {
  if (bestScope(grants, code) !== 'ALL') {
    throw new AppError('Insufficient permissions for this resource', 403);
  }
}

export async function updateUser(id: string, body: UserWrite, actorId: string, grants: PermissionGrant[], req: Request) {
  const existing = await findById(id);
  if (!existing) throw new AppError('User not found', 404);
  const roles = parseRoles(body.roleCodes, false);
  if (roles) {
    requireAll(grants, 'roles.assign');
    await assertCanDelegate(roles, grants);
  }
  if (body.isActive !== undefined) requireAll(grants, 'users.activate');
  if (body.teamId !== undefined) requireAll(grants, 'teams.manage');
  await ensureNotLastAdmin(id, roles, body.isActive);
  if (body.managerUserId) {
    const manager = await findById(body.managerUserId);
    if (!manager) throw new AppError('Manager was not found', 404);
    if (manager.id === id) throw new AppError('A user cannot be their own manager', 400);
  }

  const email = body.email?.trim().toLowerCase();
  try {
    await executeTransaction(async (client) => {
      if (roles) {
        const found = await roleIdsForCodes(roles, client);
        if (found !== roles.length) throw new AppError('Choose an active role', 400);
      }
      await updateUserRow(id, {
        name: body.name?.trim(),
        email,
        loginName: email ? loginNameFromEmail(email) : undefined,
        teamId: body.teamId,
        managerUserId: body.managerUserId,
        isActive: body.isActive
      }, client);
      if (roles) await replaceRoles(id, roles, client);
      if (body.teamId !== undefined) {
        const current = await userTeamId(id, client);
        if (current && current !== body.teamId) await removeMember(current, id, client);
        if (body.teamId && current !== body.teamId) await addMember(body.teamId, id, client);
      }
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError('A user with that email already exists', 409);
    throw err;
  }

  await recordAudit({
    actorUserId: actorId,
    action: body.isActive === undefined ? 'user.updated' : (body.isActive ? 'user.activated' : 'user.deactivated'),
    entityType: 'user',
    entityId: id,
    metadata: {
      name: body.name,
      email,
      roles,
      teamId: body.teamId,
      managerUserId: body.managerUserId,
      isActive: body.isActive
    },
    ...requestContext(req)
  });
  if (roles) {
    const previous = new Set(existing.roles);
    const next = new Set(roles);
    const added = roles.filter((code) => !previous.has(code));
    const removed = existing.roles.filter((code) => !next.has(code));
    const action = added.length && removed.length ? 'user.role_changed' : added.length ? 'user.role_assigned' : 'user.role_revoked';
    if (added.length || removed.length) {
      await recordAudit({
        actorUserId: actorId,
        action,
        entityType: 'user',
        entityId: id,
        metadata: { from: existing.roles, to: roles },
        ...requestContext(req)
      });
      await recordAudit({
        actorUserId: actorId,
        action: 'user.roles.changed',
        entityType: 'user',
        entityId: id,
        metadata: { from: existing.roles, to: roles },
        ...requestContext(req)
      });
    }
  }
  return getUserById(id);
}

export async function setActive(id: string, isActive: boolean, actorId: string, grants: PermissionGrant[], req: Request) {
  return updateUser(id, { isActive }, actorId, grants, req);
}

export async function startPasswordReset(id: string, actorId: string, req: Request) {
  return issuePasswordReset(id, actorId, req);
}
