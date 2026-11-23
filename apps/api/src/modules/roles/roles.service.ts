import { Request } from 'express';
import { PoolClient } from 'pg';
import { PermissionScope, isPermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { query } from '../../config/database';
import { requestContext } from '../audit/audit.service';
import { insertAudit } from '../audit/audit.repository';
import { permissionDefinition, registryModules } from '../access/permissionRegistry';
import { bestScope, PermissionGrant, scopeAtLeast } from '../access/accessControl';

const RESERVED = new Set(['ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE']);

export type RoleGrantInput = { code: string; scope: string };

type RoleRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  created_by_name: string | null;
  updated_by_name: string | null;
};

function nameKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function codeFromName(value: string): string {
  const compact = value.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
  const base = /^[A-Z]/.test(compact) ? compact : `ROLE_${compact}`;
  return base.replace(/_+/g, '_').slice(0, 40) || 'ROLE';
}

function presentRole(row: RoleRow, grants: RoleGrantInput[] = [], users: Array<{ id: string; name: string; email: string }> = []) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    isSystem: row.is_system,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdByName: row.created_by_name,
    updatedByName: row.updated_by_name,
    permissions: grants,
    users
  };
}

const SELECT_ROLE = `
  SELECT r.id, r.code, r.name, r.description, r.is_system, r.is_active, r.created_at, r.updated_at,
         r.created_by, r.updated_by, cu.full_name AS created_by_name, uu.full_name AS updated_by_name
  FROM roles r
  LEFT JOIN users cu ON cu.id = r.created_by
  LEFT JOIN users uu ON uu.id = r.updated_by
`;

async function grantsFor(roleId: string, client?: PoolClient): Promise<RoleGrantInput[]> {
  const run = client ? client.query.bind(client) : query;
  const result = await run(
    `SELECT p.code, rp.scope FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1 ORDER BY p.code`,
    [roleId]
  );
  return result.rows as RoleGrantInput[];
}

async function usersFor(roleId: string): Promise<Array<{ id: string; name: string; email: string }>> {
  const result = await query<{ id: string; name: string; email: string }>(
    `SELECT u.id, u.full_name AS name, u.email
     FROM user_roles ur JOIN users u ON u.id = ur.user_id
     WHERE ur.role_id = $1 ORDER BY u.full_name`,
    [roleId]
  );
  return result.rows;
}

export function getPermissionRegistry() {
  return {
    modules: registryModules(),
    notes: [
      'Documents follow the parent account, contact, project, opportunity, quotation, or complaint permission. There is no separate document permission.',
      'The dashboard is available to every signed-in user. Its figures use each module scope.',
      'Create and edit share one permission where the API uses a single write action.',
      'Delete is not offered. Accounts, contacts, and projects are deactivated. Audit rows cannot be removed.'
    ]
  };
}

export async function getAllRoles() {
  const result = await query<RoleRow>(`${SELECT_ROLE} ORDER BY r.is_system DESC, r.name ASC`);
  const grants = await query<{ role_id: string; code: string; scope: string }>(
    `SELECT rp.role_id, p.code, rp.scope FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id`
  );
  return result.rows.map((row) => presentRole(row, grants.rows.filter((grant) => grant.role_id === row.id).map((grant) => ({ code: grant.code, scope: grant.scope }))));
}

export async function getRole(id: string) {
  const result = await query<RoleRow>(`${SELECT_ROLE} WHERE r.id = $1`, [id]);
  const row = result.rows[0];
  if (!row) throw new AppError('Role not found', 404);
  return presentRole(row, await grantsFor(id), await usersFor(id));
}

function validateGrants(grants: RoleGrantInput[], actorGrants: PermissionGrant[]): RoleGrantInput[] {
  const unique = new Map<string, RoleGrantInput>();
  for (const grant of grants) {
    const definition = permissionDefinition(grant.code);
    if (!definition) throw new AppError('That permission is not available', 400);
    if (!isPermissionScope(grant.scope) || !definition.scopes.includes(grant.scope)) {
      throw new AppError(`${definition.actionLabel} on ${definition.moduleLabel} cannot use that data scope`, 400);
    }
    if (grant.scope === 'NONE') continue;
    const actorScope = bestScope(actorGrants, grant.code);
    if (!scopeAtLeast(actorScope, grant.scope)) throw new AppError('You cannot grant a permission wider than your own', 403);
    unique.set(grant.code, { code: grant.code, scope: grant.scope });
  }
  return [...unique.values()];
}

async function writeGrants(client: PoolClient, roleId: string, grants: RoleGrantInput[]): Promise<void> {
  await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
  for (const grant of grants) {
    await client.query(
      `INSERT INTO role_permissions (role_id, permission_id, scope)
       SELECT $1, id, $3 FROM permissions WHERE code = $2`,
      [roleId, grant.code, grant.scope]
    );
  }
}

async function audit(client: PoolClient, req: Request, actorId: string, action: string, roleId: string, metadata: Record<string, unknown>) {
  await insertAudit({ actorUserId: actorId, action, entityType: 'role', entityId: roleId, metadata, ...requestContext(req) }, client);
}

export async function createRole(input: { name?: string; description?: string | null; baseRoleId?: string | null; permissions?: RoleGrantInput[] }, actorId: string, actorGrants: PermissionGrant[], req: Request) {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 100) throw new AppError('Enter a role name', 400);
  const description = input.description == null || String(input.description).trim() === '' ? null : String(input.description).trim();
  if (description && description.length > 500) throw new AppError('The description is too long', 400);
  const id = await executeTransaction(async (client) => {
    let grants = input.permissions ?? [];
    if (input.baseRoleId) {
      const base = await client.query<RoleRow>('SELECT id, is_active FROM roles WHERE id = $1', [input.baseRoleId]);
      if (!base.rows[0] || !base.rows[0].is_active) throw new AppError('Choose an active role to copy', 400);
      if (grants.length === 0) grants = await grantsFor(input.baseRoleId, client);
    }
    const checked = validateGrants(grants, actorGrants);
    const duplicate = await client.query('SELECT 1 FROM roles WHERE name_key = $1 AND is_active = TRUE', [nameKey(name)]);
    if ((duplicate.rowCount ?? 0) > 0) throw new AppError('An active role already uses that name', 409);
    let code = codeFromName(name);
    if (RESERVED.has(code)) code = `${code}_CUSTOM`.slice(0, 49);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = attempt === 0 ? code : `${code.slice(0, 44)}_${attempt + 1}`;
      const existing = await client.query('SELECT 1 FROM roles WHERE code = $1', [candidate]);
      if (existing.rowCount === 0 && !RESERVED.has(candidate)) {
        code = candidate;
        break;
      }
    }
    const created = await client.query<{ id: string }>(
      `INSERT INTO roles (code, name, description, name_key, is_system, is_active, created_by, updated_by)
       VALUES ($1, $2, $3, $4, FALSE, TRUE, $5, $5) RETURNING id`,
      [code, name, description, nameKey(name), actorId]
    );
    await writeGrants(client, created.rows[0].id, checked);
    await audit(client, req, actorId, 'role.created', created.rows[0].id, { code, name, baseRoleId: input.baseRoleId ?? null, permissions: checked });
    return created.rows[0].id;
  });
  return getRole(id);
}

export async function updateRole(id: string, input: { name?: string; description?: string | null; permissions?: RoleGrantInput[] }, actorId: string, actorGrants: PermissionGrant[], req: Request) {
  await executeTransaction(async (client) => {
    const current = await client.query<RoleRow>(`${SELECT_ROLE} WHERE r.id = $1 FOR UPDATE OF r`, [id]);
    const role = current.rows[0];
    if (!role) throw new AppError('Role not found', 404);
    if (role.is_system) throw new AppError('A built-in role cannot be edited', 409);
    const name = input.name == null ? role.name : String(input.name).trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 100) throw new AppError('Enter a role name', 400);
    const description = input.description === undefined ? role.description : (input.description == null || String(input.description).trim() === '' ? null : String(input.description).trim());
    if (description && description.length > 500) throw new AppError('The description is too long', 400);
    const duplicate = await client.query('SELECT 1 FROM roles WHERE name_key = $1 AND is_active = TRUE AND id <> $2', [nameKey(name), id]);
    if ((duplicate.rowCount ?? 0) > 0) throw new AppError('An active role already uses that name', 409);
    const previous = await grantsFor(id, client);
    const next = input.permissions ? validateGrants(input.permissions, actorGrants) : previous.filter((grant) => grant.scope !== 'NONE');
    await client.query(
      `UPDATE roles SET name = $2, name_key = $3, description = $4, updated_by = $5, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, name, nameKey(name), description, actorId]
    );
    if (input.permissions) await writeGrants(client, id, next);
    await audit(client, req, actorId, 'role.updated', id, { name, description });
    const previousMap = new Map(previous.map((grant) => [grant.code, grant.scope]));
    const nextMap = new Map(next.map((grant) => [grant.code, grant.scope]));
    for (const grant of next) {
      const before = previousMap.get(grant.code);
      if (!before) await audit(client, req, actorId, 'role.permission_added', id, { code: grant.code, scope: grant.scope });
      else if (before !== grant.scope) await audit(client, req, actorId, 'role.scope_changed', id, { code: grant.code, from: before, to: grant.scope });
    }
    for (const grant of previous) {
      if (grant.scope !== 'NONE' && !nextMap.has(grant.code)) await audit(client, req, actorId, 'role.permission_removed', id, { code: grant.code, scope: grant.scope });
    }
  });
  return getRole(id);
}

export async function setRoleActive(id: string, isActive: boolean, actorId: string, req: Request) {
  await executeTransaction(async (client) => {
    const current = await client.query<{ is_system: boolean; is_active: boolean; code: string }>('SELECT is_system, is_active, code FROM roles WHERE id = $1 FOR UPDATE', [id]);
    const role = current.rows[0];
    if (!role) throw new AppError('Role not found', 404);
    if (role.is_system) throw new AppError('A built-in role cannot be deactivated', 409);
    if (role.is_active === isActive) return;
    if (!isActive) {
      const assigned = await client.query('SELECT 1 FROM user_roles WHERE role_id = $1 LIMIT 1', [id]);
      if ((assigned.rowCount ?? 0) > 0) throw new AppError('Reassign the users on this role before deactivating it', 409);
    }
    await client.query('UPDATE roles SET is_active = $2, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [id, isActive, actorId]);
    await audit(client, req, actorId, isActive ? 'role.activated' : 'role.deactivated', id, { code: role.code });
  });
  return getRole(id);
}
