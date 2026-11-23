import { PoolClient } from 'pg';
import { query } from '../../config/database';
import { PermissionGrant } from '../access/accessControl';

export type AuthUserRow = {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  login_name: string;
  is_active: boolean;
  team_id: string | null;
  manager_user_id: string | null;
  token_version: number;
  roles: string[];
};

const PUBLIC_USER = `
  u.id, u.email, u.full_name AS name, u.login_name, u.is_active,
  u.team_id, u.manager_user_id, u.token_version, u.password_hash,
  COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles
`;

const USER_GROUP = `
  GROUP BY u.id
`;

async function run<T extends Record<string, unknown>>(sql: string, params: unknown[], client?: PoolClient) {
  if (client) return client.query<T>(sql, params);
  return query<T>(sql, params);
}

export async function findByEmail(email: string): Promise<AuthUserRow | undefined> {
  const result = await query<AuthUserRow>(
    `SELECT ${PUBLIC_USER} FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.email = $1
     ${USER_GROUP}`,
    [email]
  );
  return result.rows[0];
}

export async function findById(id: string, client?: PoolClient): Promise<AuthUserRow | undefined> {
  const result = await run<AuthUserRow>(
    `SELECT ${PUBLIC_USER} FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.id = $1
     ${USER_GROUP}`,
    [id],
    client
  );
  return result.rows[0];
}

export async function findGrants(userId: string): Promise<PermissionGrant[]> {
  const result = await query<PermissionGrant>(
    `SELECT p.code, rp.scope
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = $1 AND r.is_active = TRUE`,
    [userId]
  );
  return result.rows;
}

export async function incrementTokenVersion(userId: string, client?: PoolClient): Promise<void> {
  await run('UPDATE users SET token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [userId], client);
}

export async function updatePassword(userId: string, passwordHash: string, client?: PoolClient): Promise<void> {
  await run(
    `UPDATE users
     SET password_hash = $2,
         password_changed_at = CURRENT_TIMESTAMP,
         reset_token_hash = NULL,
         reset_token_expires_at = NULL,
         token_version = token_version + 1,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [userId, passwordHash],
    client
  );
}

export async function updateProfileName(userId: string, name: string): Promise<void> {
  await query(
    'UPDATE users SET full_name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
    [userId, name]
  );
}

export async function saveResetToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
  await query(
    `UPDATE users
     SET reset_token_hash = $2, reset_token_expires_at = $3, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [userId, tokenHash, expiresAt.toISOString()]
  );
}

export async function findByResetToken(tokenHash: string): Promise<AuthUserRow | undefined> {
  const result = await query<AuthUserRow>(
    `SELECT ${PUBLIC_USER} FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.reset_token_hash = $1
       AND u.reset_token_expires_at > CURRENT_TIMESTAMP
     ${USER_GROUP}`,
    [tokenHash]
  );
  return result.rows[0];
}
