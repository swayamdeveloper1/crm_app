import { PoolClient } from 'pg';
import { ProjectInput, ProjectStatus } from '@packages/validation';
import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { scopeClause } from '../accounts/accounts.repository';

type Actor = { id: string; teamId: string | null };

export type ProjectRow = {
  id: string;
  project_code: string;
  account_id: string;
  account_name: string;
  account_code: string;
  name: string;
  description: string | null;
  project_type: string | null;
  status: string;
  site_address: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country_code: string | null;
  start_date: string | null;
  expected_end_date: string | null;
  actual_end_date: string | null;
  primary_contact_id: string | null;
  contact_name: string | null;
  owner_user_id: string;
  owner_name: string;
  team_id: string | null;
  team_name: string | null;
  is_active: boolean;
  created_by: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
  deactivated_at: Date | null;
};

export type ProjectDuplicateRow = {
  id: string;
  project_code: string;
  name: string;
  owner_user_id: string;
  team_id: string | null;
  account_owner_user_id: string;
  account_team_id: string | null;
};

export type LockedAccount = { id: string; is_active: boolean };
export type LockedContact = { id: string; account_id: string; is_active: boolean };
export type LockedProject = { id: string; project_code: string; account_id: string; owner_user_id: string; status: string; is_active: boolean; primary_contact_id: string | null };

const SELECT_PROJECT = `
  SELECT p.id, p.project_code, p.account_id, a.display_name AS account_name, a.account_code,
         p.name, p.description, p.project_type, p.status, p.site_address, p.city, p.state,
         p.postal_code, p.country_code, p.start_date::text, p.expected_end_date::text, p.actual_end_date::text,
         p.primary_contact_id, c.full_name AS contact_name, p.owner_user_id, u.full_name AS owner_name,
         p.team_id, t.name AS team_name, p.is_active, p.created_by, p.updated_by,
         p.created_at, p.updated_at, p.deactivated_at
  FROM projects p
  JOIN accounts a ON a.id = p.account_id
  JOIN users u ON u.id = p.owner_user_id
  LEFT JOIN teams t ON t.id = p.team_id
  LEFT JOIN contacts c ON c.id = p.primary_contact_id
`;

function bothScopes(scope: PermissionScope, actor: Actor, params: unknown[]): string {
  return `${scopeClause(scope, actor, params, 'p')} AND ${scopeClause(scope, actor, params, 'a')}`;
}

const SORTS: Record<string, string> = {
  projectCode: 'p.project_code',
  name: 'p.name',
  status: 'p.status',
  createdAt: 'p.created_at',
  updatedAt: 'p.updated_at'
};

export async function listProjects(options: {
  scope: PermissionScope;
  actor: Actor;
  q?: string;
  accountId?: string;
  status?: string;
  ownerId?: string;
  isActive?: boolean;
  page: number;
  pageSize: number;
  sort: string;
  direction: 'asc' | 'desc';
}): Promise<{ rows: ProjectRow[]; total: number }> {
  const params: unknown[] = [];
  const where = [bothScopes(options.scope, options.actor, params)];
  if (options.q) {
    params.push(`%${options.q}%`);
    const ref = `$${params.length}`;
    where.push(`(p.project_code ILIKE ${ref} OR p.name ILIKE ${ref})`);
  }
  if (options.accountId) {
    params.push(options.accountId);
    where.push(`p.account_id = $${params.length}`);
  }
  if (options.status) {
    params.push(options.status);
    where.push(`p.status = $${params.length}`);
  }
  if (options.ownerId) {
    params.push(options.ownerId);
    where.push(`p.owner_user_id = $${params.length}`);
  }
  if (options.isActive !== undefined) {
    params.push(options.isActive);
    where.push(`p.is_active = $${params.length}`);
  }
  const whereSql = where.join(' AND ');
  const total = await query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM projects p JOIN accounts a ON a.id = p.account_id WHERE ${whereSql}`,
    params
  );
  const sort = SORTS[options.sort] ?? 'p.created_at';
  const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
  params.push(options.pageSize, (options.page - 1) * options.pageSize);
  const rows = await query<ProjectRow>(
    `${SELECT_PROJECT} WHERE ${whereSql} ORDER BY ${sort} ${direction} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { rows: rows.rows, total: parseInt(total.rows[0].count, 10) };
}

export async function findProject(id: string, scope: PermissionScope, actor: Actor): Promise<ProjectRow | undefined> {
  const params: unknown[] = [id];
  const result = await query<ProjectRow>(
    `${SELECT_PROJECT} WHERE p.id = $1 AND ${bothScopes(scope, actor, params)}`,
    params
  );
  return result.rows[0];
}

export async function findNameMatches(accountId: string, nameKey: string, scope: PermissionScope, actor: Actor, exceptId?: string): Promise<ProjectDuplicateRow[]> {
  const params: unknown[] = [accountId, nameKey];
  let except = '';
  if (exceptId) {
    params.push(exceptId);
    except = `AND p.id <> $${params.length}`;
  }
  const result = await query<ProjectDuplicateRow>(
    `SELECT p.id, p.project_code, p.name, p.owner_user_id, p.team_id,
            a.owner_user_id AS account_owner_user_id, a.team_id AS account_team_id
     FROM projects p
     JOIN accounts a ON a.id = p.account_id
     WHERE p.account_id = $1 AND p.name_key = $2 AND p.is_active = TRUE
       AND ${bothScopes(scope, actor, params)}
       ${except}`,
    params
  );
  return result.rows;
}

export async function readProjectAccountId(client: PoolClient, id: string): Promise<string | undefined> {
  const result = await client.query<{ account_id: string }>('SELECT account_id FROM projects WHERE id = $1', [id]);
  return result.rows[0]?.account_id;
}

export async function lockAccount(client: PoolClient, id: string, scope: PermissionScope, actor: Actor): Promise<LockedAccount | undefined> {
  const params: unknown[] = [id];
  const result = await client.query<LockedAccount>(
    `SELECT a.id, a.is_active FROM accounts a WHERE a.id = $1 AND ${scopeClause(scope, actor, params, 'a')} FOR UPDATE OF a`,
    params
  );
  return result.rows[0];
}

export async function lockContact(client: PoolClient, id: string, scope: PermissionScope, actor: Actor): Promise<LockedContact | undefined> {
  const params: unknown[] = [id];
  const result = await client.query<LockedContact>(
    `SELECT c.id, c.account_id, c.is_active
     FROM contacts c
     JOIN accounts a ON a.id = c.account_id
     WHERE c.id = $1 AND ${scopeClause(scope, actor, params, 'a')}
     FOR UPDATE OF c`,
    params
  );
  return result.rows[0];
}

export async function lockProject(client: PoolClient, id: string, scope: PermissionScope, actor: Actor): Promise<LockedProject | undefined> {
  const params: unknown[] = [id];
  const result = await client.query<LockedProject>(
    `SELECT p.id, p.project_code, p.account_id, p.owner_user_id, p.status, p.is_active, p.primary_contact_id
     FROM projects p
     JOIN accounts a ON a.id = p.account_id
     WHERE p.id = $1 AND ${bothScopes(scope, actor, params)}
     FOR UPDATE OF p`,
    params
  );
  return result.rows[0];
}

export async function insertProject(input: ProjectInput, actorId: string, ownerId: string, teamId: string | null, contactId: string | null, client: PoolClient): Promise<{ id: string; projectCode: string }> {
  const result = await client.query<{ id: string; project_code: string }>(
    `INSERT INTO projects (
       project_code, account_id, name, name_key, description, project_type, site_address, city, state,
       postal_code, country_code, start_date, expected_end_date, actual_end_date, primary_contact_id,
       owner_user_id, team_id, created_by, updated_by
     ) VALUES (
       'PRJ-' || lpad(nextval('project_code_seq')::text, 6, '0'),
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17
     ) RETURNING id, project_code`,
    [
      input.accountId, input.name, input.nameKey, input.description, input.projectType, input.siteAddress,
      input.city, input.state, input.postalCode, input.countryCode, input.startDate, input.expectedEndDate,
      input.actualEndDate, contactId, ownerId, teamId, actorId
    ]
  );
  return { id: result.rows[0].id, projectCode: result.rows[0].project_code };
}

export async function updateProject(id: string, input: ProjectInput, actorId: string, ownerId: string, teamId: string | null, contactId: string | null, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE projects SET
       account_id = $2, name = $3, name_key = $4, description = $5, project_type = $6, site_address = $7,
       city = $8, state = $9, postal_code = $10, country_code = $11, start_date = $12, expected_end_date = $13,
       actual_end_date = $14, primary_contact_id = $15, owner_user_id = $16, team_id = $17,
       updated_by = $18, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [
      id, input.accountId, input.name, input.nameKey, input.description, input.projectType, input.siteAddress,
      input.city, input.state, input.postalCode, input.countryCode, input.startDate, input.expectedEndDate,
      input.actualEndDate, contactId, ownerId, teamId, actorId
    ]
  );
}

export async function updateProjectStatus(id: string, status: ProjectStatus, actorId: string, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE projects SET status = $2, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [id, status, actorId]
  );
}

export async function deactivateProject(id: string, actorId: string, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE projects
     SET is_active = FALSE, deactivated_at = CURRENT_TIMESTAMP, updated_by = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND is_active = TRUE`,
    [id, actorId]
  );
}
