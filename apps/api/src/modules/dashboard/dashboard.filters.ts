import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope, scopeAtLeast } from '../access/accessControl';
import { scopeClause } from '../accounts/accounts.repository';

type Actor = { id: string; teamId: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DashFilters = {
  teamId: string | null;
  employeeId: string | null;
};

export type FilterOption = { id: string; name: string; teamId?: string | null; teamName?: string | null };

export type DashFilterMeta = {
  canFilterTeam: boolean;
  canFilterEmployee: boolean;
  teams: FilterOption[];
  employees: FilterOption[];
  applied: DashFilters;
};

type Alias = 'a' | 'p' | 'e' | 'o' | 'v' | 'k' | 'q' | 'c' | 's' | 'i' | 'n';

function readScope(permissions: PermissionGrant[]): PermissionScope | null {
  const codes = ['opportunities.read', 'accounts.read', 'enquiries.read', 'reports.read'] as const;
  let best: PermissionScope | null = null;
  for (const code of codes) {
    const scope = bestScope(permissions, code);
    if (!scope || scope === 'NONE') continue;
    if (!best || scopeAtLeast(scope, best)) best = scope;
  }
  return best;
}

export async function resolveDashFilters(
  actor: Actor,
  permissions: PermissionGrant[],
  input: { teamId?: string | null; employeeId?: string | null }
): Promise<{ filters: DashFilters; meta: DashFilterMeta }> {
  const scope = readScope(permissions);
  const canFilterEmployee = Boolean(scope && scopeAtLeast(scope, 'TEAM'));
  const canFilterTeam = Boolean(scope && scope === 'ALL');

  let teamId: string | null = null;
  let employeeId: string | null = null;

  if (input.teamId) {
    if (!UUID_RE.test(input.teamId)) throw new AppError('Choose a valid team', 400);
    if (!canFilterTeam) throw new AppError('You are not allowed to filter by team', 403);
    const found = await query<{ id: string }>(`SELECT id FROM teams WHERE id = $1`, [input.teamId]);
    if (!found.rows[0]) throw new AppError('Choose a valid team', 400);
    teamId = input.teamId;
  }

  if (input.employeeId) {
    if (!UUID_RE.test(input.employeeId)) throw new AppError('Choose a valid employee', 400);
    if (!canFilterEmployee) throw new AppError('You are not allowed to filter by employee', 403);
    if (input.employeeId === actor.id) {
      employeeId = input.employeeId;
    } else {
      const allowed = await employeeAllowed(actor, scope!, input.employeeId, teamId);
      if (!allowed) throw new AppError('You are not allowed to view that employee', 403);
      employeeId = input.employeeId;
    }
  }

  const filters: DashFilters = { teamId, employeeId };
  const meta = await filterOptions(actor, permissions, filters, canFilterTeam, canFilterEmployee);
  return { filters, meta };
}

async function employeeAllowed(actor: Actor, scope: PermissionScope, employeeId: string, teamFilter: string | null): Promise<boolean> {
  if (scope === 'ALL') {
    const params: unknown[] = [employeeId];
    let sql = `SELECT u.id FROM users u WHERE u.id = $1 AND u.is_active = TRUE`;
    if (teamFilter) {
      params.push(teamFilter);
      sql += ` AND (u.team_id = $2 OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $2))`;
    }
    const result = await query<{ id: string }>(sql, params);
    return Boolean(result.rows[0]);
  }
  if (scope === 'TEAM') {
    if (!actor.teamId) return false;
    const result = await query<{ id: string }>(
      `SELECT u.id FROM users u
       WHERE u.id = $1 AND u.is_active = TRUE
         AND (
           u.team_id = $2
           OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $2)
           OR u.id = $3
         )`,
      [employeeId, actor.teamId, actor.id]
    );
    return Boolean(result.rows[0]);
  }
  return false;
}

async function filterOptions(
  actor: Actor,
  permissions: PermissionGrant[],
  applied: DashFilters,
  canFilterTeam: boolean,
  canFilterEmployee: boolean
): Promise<DashFilterMeta> {
  const scope = readScope(permissions);
  let teams: FilterOption[] = [];
  let employees: FilterOption[] = [];

  if (canFilterTeam) {
    const result = await query<{ id: string; name: string }>(
      `SELECT id, name FROM teams ORDER BY name ASC LIMIT 200`
    );
    teams = result.rows.map((row) => ({ id: row.id, name: row.name }));
  } else if (actor.teamId && canFilterEmployee) {
    const result = await query<{ id: string; name: string }>(
      `SELECT id, name FROM teams WHERE id = $1`,
      [actor.teamId]
    );
    teams = result.rows.map((row) => ({ id: row.id, name: row.name }));
  }

  if (canFilterEmployee && scope) {
    if (scope === 'ALL') {
      const params: unknown[] = [];
      let where = `u.is_active = TRUE`;
      if (applied.teamId) {
        params.push(applied.teamId);
        where += ` AND (u.team_id = $1 OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $1))`;
      }
      const result = await query<{ id: string; name: string; team_id: string | null; team_name: string | null }>(
        `SELECT u.id, u.full_name AS name, u.team_id, t.name AS team_name
         FROM users u
         LEFT JOIN teams t ON t.id = u.team_id
         WHERE ${where}
           AND EXISTS (
             SELECT 1 FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id
             WHERE ur.user_id = u.id AND r.code IN ('SALES_EXECUTIVE', 'SALES_MANAGER', 'ADMIN')
           )
         ORDER BY u.full_name ASC
         LIMIT 300`,
        params
      );
      employees = result.rows.map((row) => ({ id: row.id, name: row.name, teamId: row.team_id, teamName: row.team_name }));
    } else if (scope === 'TEAM' && actor.teamId) {
      const result = await query<{ id: string; name: string; team_id: string | null; team_name: string | null }>(
        `SELECT u.id, u.full_name AS name, u.team_id, t.name AS team_name
         FROM users u
         LEFT JOIN teams t ON t.id = u.team_id
         WHERE u.is_active = TRUE
           AND (
             u.team_id = $1
             OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $1)
             OR u.id = $2
           )
           AND EXISTS (
             SELECT 1 FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id
             WHERE ur.user_id = u.id AND r.code IN ('SALES_EXECUTIVE', 'SALES_MANAGER', 'ADMIN')
           )
         ORDER BY u.full_name ASC
         LIMIT 200`,
        [actor.teamId, actor.id]
      );
      employees = result.rows.map((row) => ({ id: row.id, name: row.name, teamId: row.team_id, teamName: row.team_name }));
    }
  }

  return { canFilterTeam, canFilterEmployee, teams, employees, applied };
}

/** Scope clause plus optional team/employee narrowing. */
export function dashWhere(
  scope: PermissionScope,
  actor: Actor,
  params: unknown[],
  alias: Alias,
  filters: DashFilters
): string {
  const base = scopeClause(scope, actor, params, alias);
  const extras: string[] = [];
  if (filters.teamId) {
    params.push(filters.teamId);
    extras.push(`${alias}.team_id = $${params.length}`);
  }
  if (filters.employeeId) {
    params.push(filters.employeeId);
    const ref = `$${params.length}`;
    if (alias === 'k' || alias === 'c' || alias === 's') {
      extras.push(`(${alias}.owner_user_id = ${ref} OR ${alias}.assignee_user_id = ${ref})`);
    } else {
      extras.push(`${alias}.owner_user_id = ${ref}`);
    }
  }
  return extras.length ? `(${base}) AND ${extras.join(' AND ')}` : base;
}
