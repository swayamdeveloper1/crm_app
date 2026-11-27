import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope, scopeAtLeast } from '../access/accessControl';
import { findAccount, scopeClause } from '../accounts/accounts.repository';
import { ExecutiveOption, getExecutiveDirectory, resolveExecutiveAccess } from './executives';

type Actor = { id: string; teamId: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DashFilters = {
  teamId: string | null;
  employeeId: string | null;
  salesExecutiveId?: string | null;
  serviceExecutiveId?: string | null;
  accountId?: string | null;
};

export type FilterOption = { id: string; name: string; teamId?: string | null; teamName?: string | null };

export type DashFilterMeta = {
  canFilterTeam: boolean;
  canFilterEmployee: boolean;
  canFilterSales: boolean;
  canFilterService: boolean;
  teams: FilterOption[];
  employees: FilterOption[];
  salesExecutives: ExecutiveOption[];
  serviceExecutives: ExecutiveOption[];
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
  input: {
    teamId?: string | null;
    employeeId?: string | null;
    salesExecutiveId?: string | null;
    serviceExecutiveId?: string | null;
    accountId?: string | null;
  }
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

  const [salesExecutiveId, serviceExecutiveId] = await Promise.all([
    resolveExecutiveAccess(actor, permissions, 'sales', input.salesExecutiveId ?? null, { teamId }),
    resolveExecutiveAccess(actor, permissions, 'service', input.serviceExecutiveId ?? null, { teamId })
  ]);

  let accountId: string | null = null;
  if (input.accountId) {
    if (!UUID_RE.test(input.accountId)) throw new AppError('Choose a valid account', 400);
    const accScope = bestScope(permissions, 'accounts.read');
    if (!accScope || accScope === 'NONE') throw new AppError('You are not allowed to filter by account', 403);
    const found = await findAccount(input.accountId, accScope, actor);
    if (!found) throw new AppError('Account not found', 404);
    accountId = input.accountId;
  }

  const filters: DashFilters = { teamId, employeeId, salesExecutiveId, serviceExecutiveId, accountId };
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

  const directory = await getExecutiveDirectory(actor, permissions, applied.teamId ?? null);

  return {
    canFilterTeam,
    canFilterEmployee,
    canFilterSales: directory.canFilterSales,
    canFilterService: directory.canFilterService,
    teams,
    employees,
    salesExecutives: directory.salesExecutives,
    serviceExecutives: directory.serviceExecutives,
    applied
  };
}

/** Scope clause plus optional team/employee/executive/account narrowing. */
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
  if (filters.accountId) {
    params.push(filters.accountId);
    extras.push(alias === 'a' ? `a.id = $${params.length}` : `${alias}.account_id = $${params.length}`);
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
  const salesId = filters.salesExecutiveId ?? null;
  const serviceId = filters.serviceExecutiveId ?? null;
  if (salesId || serviceId) {
    if (alias === 'c') {
      if (serviceId) {
        params.push(serviceId);
        extras.push(`c.assignee_user_id = $${params.length}`);
      }
    } else if (alias === 'k') {
      if (salesId && serviceId) {
        params.push(salesId, serviceId);
        extras.push(`((k.assignee_user_id = $${params.length - 1} AND k.complaint_id IS NULL) OR (k.assignee_user_id = $${params.length} AND k.complaint_id IS NOT NULL))`);
      } else if (salesId) {
        params.push(salesId);
        extras.push(`k.assignee_user_id = $${params.length} AND k.complaint_id IS NULL`);
      } else if (serviceId) {
        params.push(serviceId);
        extras.push(`k.assignee_user_id = $${params.length} AND k.complaint_id IS NOT NULL`);
      }
    } else if (alias === 'v') {
      if (salesId && serviceId) {
        params.push(salesId, serviceId);
        extras.push(`((v.owner_user_id = $${params.length - 1} AND v.complaint_id IS NULL) OR (v.owner_user_id = $${params.length} AND v.complaint_id IS NOT NULL))`);
      } else if (salesId) {
        params.push(salesId);
        extras.push(`v.owner_user_id = $${params.length} AND v.complaint_id IS NULL`);
      } else if (serviceId) {
        params.push(serviceId);
        extras.push(`v.owner_user_id = $${params.length} AND v.complaint_id IS NOT NULL`);
      }
    } else if (alias === 's') {
      if (salesId) {
        params.push(salesId);
        extras.push(`s.assignee_user_id = $${params.length}`);
      }
    } else if (salesId) {
      params.push(salesId);
      extras.push(`${alias}.owner_user_id = $${params.length}`);
    }
  }
  return extras.length ? `(${base}) AND ${extras.join(' AND ')}` : base;
}
