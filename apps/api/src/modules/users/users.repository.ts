import { PoolClient } from 'pg';
import { query } from '../../config/database';
import { pageMeta, pageWindow } from '../../utils/pagination';

export type UserRecord = {
  id: string;
  email: string;
  name: string;
  login_name: string;
  is_active: boolean;
  team_id: string | null;
  manager_user_id: string | null;
  roles: string[];
  created_at: string;
};

const SELECT_USER = `
  SELECT u.id, u.email, u.full_name AS name, u.login_name, u.is_active,
         u.team_id, u.manager_user_id, u.created_at,
         COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles
  FROM users u
  LEFT JOIN user_roles ur ON ur.user_id = u.id
  LEFT JOIN roles r ON r.id = ur.role_id
`;

async function run(client: PoolClient | undefined, sql: string, params: unknown[] = []) {
  if (client) return client.query(sql, params);
  return query(sql, params);
}

export async function findAll(roleCode?: string, filters: Record<string, string | undefined> = {}) {
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where: string[] = [];
  if (roleCode) {
    params.push(roleCode);
    where.push(`EXISTS (
      SELECT 1 FROM user_roles filter_role
      JOIN roles filter_named ON filter_named.id = filter_role.role_id
      WHERE filter_role.user_id = u.id AND filter_named.code = $${params.length}
    )`);
  }
  if (filters.isActive === 'true' || filters.isActive === 'false') {
    params.push(filters.isActive === 'true');
    where.push(`u.is_active = $${params.length}`);
  }
  const term = filters.q?.trim();
  if (term) {
    params.push(`%${term}%`);
    where.push(`(u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM users u ${whereSql}`, params);
  const total = count.rows[0].n;
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query<UserRecord>(
    `${SELECT_USER} ${whereSql} GROUP BY u.id ORDER BY u.full_name ASC, u.id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: result.rows, ...pageMeta(total, page, pageSize) };
}

export async function findById(id: string, client?: PoolClient): Promise<UserRecord | undefined> {
  const result = await run(client, `${SELECT_USER} WHERE u.id = $1 GROUP BY u.id`, [id]);
  return result.rows[0] as UserRecord | undefined;
}

export async function countActiveAdmins(excludingUserId?: string, client?: PoolClient): Promise<number> {
  const result = await run(
    client,
    `SELECT COUNT(*)::int AS count
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE r.code = 'ADMIN' AND u.is_active = TRUE AND ($1::uuid IS NULL OR u.id <> $1)`,
    [excludingUserId ?? null]
  );
  return Number(result.rows[0].count);
}

export async function insertUser(input: {
  name: string;
  email: string;
  loginName: string;
  passwordHash: string;
  teamId: string | null;
  managerUserId: string | null;
}, client: PoolClient): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO users (full_name, email, login_name, password_hash, team_id, manager_user_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [input.name, input.email, input.loginName, input.passwordHash, input.teamId, input.managerUserId]
  );
  return result.rows[0].id;
}

export async function updateUserRow(id: string, fields: {
  name?: string;
  email?: string;
  loginName?: string;
  teamId?: string | null;
  managerUserId?: string | null;
  isActive?: boolean;
}, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE users
     SET full_name = COALESCE($2, full_name),
         email = COALESCE($3, email),
         login_name = COALESCE($4, login_name),
         team_id = CASE WHEN $5 THEN $6 ELSE team_id END,
         manager_user_id = CASE WHEN $7 THEN $8 ELSE manager_user_id END,
         is_active = COALESCE($9, is_active),
         token_version = CASE WHEN $9 IS NOT NULL AND $9 IS DISTINCT FROM is_active THEN token_version + 1 ELSE token_version END,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [
      id,
      fields.name ?? null,
      fields.email ?? null,
      fields.loginName ?? null,
      fields.teamId !== undefined,
      fields.teamId ?? null,
      fields.managerUserId !== undefined,
      fields.managerUserId ?? null,
      fields.isActive ?? null
    ]
  );
}

export async function replaceRoles(userId: string, roleCodes: string[], client: PoolClient): Promise<void> {
  await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
  await client.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = ANY($2::text[])`,
    [userId, roleCodes]
  );
  await client.query(
    'UPDATE users SET token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
    [userId]
  );
}

export async function roleIdsForCodes(roleCodes: string[], client: PoolClient): Promise<number> {
  const result = await client.query<{ count: string }>(
    'SELECT COUNT(*)::int AS count FROM roles WHERE is_active = TRUE AND code = ANY($1::text[])',
    [roleCodes]
  );
  return Number(result.rows[0].count);
}
