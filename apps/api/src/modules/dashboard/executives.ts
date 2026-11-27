import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope, scopeAtLeast } from '../access/accessControl';

export type ExecutiveActor = { id: string; teamId: string | null };
export type ExecutiveKind = 'sales' | 'service';

export type ExecutiveOption = {
  id: string;
  name: string;
  email: string;
  teamId: string | null;
  teamName: string | null;
  roleIds: string[];
  roleCodes: string[];
  roleNames: string[];
};

export type ExecutiveDirectory = {
  canFilterSales: boolean;
  canFilterService: boolean;
  salesScope: PermissionScope | null;
  serviceScope: PermissionScope | null;
  salesExecutives: ExecutiveOption[];
  serviceExecutives: ExecutiveOption[];
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RoleConfigRow = {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  grants: Array<{ code: string; scope: PermissionScope }> | null;
};

function readable(scope: PermissionScope | null): scope is PermissionScope {
  return Boolean(scope && scope !== 'NONE');
}

export function executiveScopeFor(permissions: PermissionGrant[], kind: ExecutiveKind): PermissionScope | null {
  if (kind === 'sales') {
    const codes = ['opportunities.read', 'enquiries.read', 'quotations.read', 'reports.read'] as const;
    let best: PermissionScope | null = null;
    for (const code of codes) {
      const scope = bestScope(permissions, code);
      if (!readable(scope)) continue;
      if (!best || scopeAtLeast(scope, best)) best = scope;
    }
    return best;
  }
  const complaintScope = bestScope(permissions, 'complaints.read');
  if (readable(complaintScope)) return complaintScope;
  const taskScope = bestScope(permissions, 'tasks.read');
  if (readable(taskScope)) return taskScope;
  return bestScope(permissions, 'reports.read');
}

function classifyRoles(rows: RoleConfigRow[]): { salesRoleIds: string[]; serviceRoleIds: string[] } {
  const salesRoleIds: string[] = [];
  const serviceRoleIds: string[] = [];

  for (const role of rows) {
    const grants = role.grants ?? [];
    const activeGrants = grants.filter((grant) => grant.scope && grant.scope !== 'NONE');
    const byCode = new Map(activeGrants.map((grant) => [grant.code, grant.scope]));
    const isAdminSetupRole = byCode.has('roles.write') || byCode.has('users.write');

    if (
      role.code === 'SALES_EXECUTIVE'
      || (!role.is_system && !isAdminSetupRole && (
        byCode.has('enquiries.write') || byCode.has('opportunities.write') || byCode.has('quotations.write')
      ))
    ) {
      salesRoleIds.push(role.id);
    }

    const complaintsRead = byCode.get('complaints.read');
    if (
      role.code === 'SERVICE_EXECUTIVE'
      || (!role.is_system && !isAdminSetupRole && (
        byCode.has('complaints.write')
        || (complaintsRead != null && complaintsRead !== 'LINKED')
      ))
    ) {
      serviceRoleIds.push(role.id);
    }
  }

  return { salesRoleIds, serviceRoleIds };
}

export async function loadConfiguredRoleIds(): Promise<{ salesRoleIds: string[]; serviceRoleIds: string[] }> {
  const result = await query<RoleConfigRow>(
    `SELECT r.id, r.code, r.name, r.is_system,
            COALESCE(
              json_agg(json_build_object('code', p.code, 'scope', rp.scope))
              FILTER (WHERE p.code IS NOT NULL),
              '[]'
            ) AS grants
     FROM roles r
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p ON p.id = rp.permission_id
     WHERE r.is_active = TRUE
     GROUP BY r.id, r.code, r.name, r.is_system`
  );
  return classifyRoles(result.rows);
}

async function queryExecutivesForRoles(
  actor: ExecutiveActor,
  scope: PermissionScope | null,
  roleIds: string[],
  teamFilter: string | null = null
): Promise<ExecutiveOption[]> {
  if (!readable(scope) || roleIds.length === 0) return [];
  const params: unknown[] = [roleIds];
  const where = [
    `u.is_active = TRUE`,
    `EXISTS (
      SELECT 1 FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = u.id AND r.is_active = TRUE AND r.id = ANY($1::uuid[])
    )`
  ];

  if (scope === 'OWN' || scope === 'ASSIGNED' || scope === 'LINKED') {
    params.push(actor.id);
    where.push(`u.id = $${params.length}`);
  } else if (scope === 'TEAM') {
    if (!actor.teamId) return [];
    params.push(actor.teamId, actor.id);
    const teamParam = params.length - 1;
    const actorParam = params.length;
    where.push(`(
      u.team_id = $${teamParam}
      OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $${teamParam})
      OR u.id = $${actorParam}
    )`);
  }

  if (teamFilter) {
    params.push(teamFilter);
    const teamParam = params.length;
    where.push(`(u.team_id = $${teamParam} OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $${teamParam}))`);
  }

  const result = await query<{
    id: string;
    name: string;
    email: string;
    team_id: string | null;
    team_name: string | null;
    role_ids: string[];
    role_codes: string[];
    role_names: string[];
  }>(
    `SELECT u.id, u.full_name AS name, u.email, u.team_id, t.name AS team_name,
            COALESCE(array_agg(DISTINCT r.id) FILTER (WHERE r.id IS NOT NULL), '{}') AS role_ids,
            COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS role_codes,
            COALESCE(array_agg(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS role_names
     FROM users u
     LEFT JOIN teams t ON t.id = u.team_id
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id AND r.is_active = TRUE
     WHERE ${where.join(' AND ')}
     GROUP BY u.id, t.name
     ORDER BY u.full_name ASC
     LIMIT 300`,
    params
  );

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    teamId: row.team_id,
    teamName: row.team_name,
    roleIds: row.role_ids ?? [],
    roleCodes: row.role_codes ?? [],
    roleNames: row.role_names ?? []
  }));
}

export async function getExecutiveDirectory(
  actor: ExecutiveActor,
  permissions: PermissionGrant[],
  teamFilter: string | null = null
): Promise<ExecutiveDirectory> {
  const salesScope = executiveScopeFor(permissions, 'sales');
  const serviceScope = executiveScopeFor(permissions, 'service');
  const { salesRoleIds, serviceRoleIds } = await loadConfiguredRoleIds();
  const [salesExecutives, serviceExecutives] = await Promise.all([
    queryExecutivesForRoles(actor, salesScope, salesRoleIds, teamFilter),
    queryExecutivesForRoles(actor, serviceScope, serviceRoleIds, teamFilter)
  ]);

  return {
    canFilterSales: Boolean(salesScope && scopeAtLeast(salesScope, 'TEAM')),
    canFilterService: Boolean(serviceScope && scopeAtLeast(serviceScope, 'TEAM')),
    salesScope,
    serviceScope,
    salesExecutives,
    serviceExecutives
  };
}

export async function resolveExecutiveAccess(
  actor: ExecutiveActor,
  permissions: PermissionGrant[],
  kind: ExecutiveKind,
  requestedId: string | null | undefined,
  options: { teamId?: string | null; requireMatchingRole?: boolean } = {}
): Promise<string | null> {
  const trimmed = requestedId?.trim() || null;
  if (!trimmed) return null;
  if (!UUID_RE.test(trimmed)) {
    throw new AppError(`Choose a valid ${kind === 'sales' ? 'sales' : 'service'} executive`, 400);
  }

  const scope = executiveScopeFor(permissions, kind);
  if (!readable(scope)) {
    throw new AppError('You are not allowed to filter by executive', 403);
  }

  if (scope === 'OWN' || scope === 'ASSIGNED' || scope === 'LINKED') {
    if (trimmed !== actor.id) {
      throw new AppError('You are not allowed to view that executive', 403);
    }
    return trimmed;
  }

  if (scope === 'TEAM' && !actor.teamId) {
    throw new AppError('You are not allowed to view that executive', 403);
  }

  const params: unknown[] = [trimmed];
  const where = [`u.id = $1`, `u.is_active = TRUE`];

  if (options.requireMatchingRole !== false) {
    const { salesRoleIds, serviceRoleIds } = await loadConfiguredRoleIds();
    const roleIds = kind === 'sales' ? salesRoleIds : serviceRoleIds;
    if (roleIds.length === 0) {
      throw new AppError('You are not allowed to view that executive', 403);
    }
    params.push(roleIds);
    where.push(`EXISTS (
      SELECT 1 FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = u.id AND r.is_active = TRUE AND r.id = ANY($${params.length}::uuid[])
    )`);
  }

  if (scope === 'TEAM' && actor.teamId) {
    params.push(actor.teamId, actor.id);
    const teamParam = params.length - 1;
    const actorParam = params.length;
    where.push(`(
      u.team_id = $${teamParam}
      OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $${teamParam})
      OR u.id = $${actorParam}
    )`);
  }

  if (options.teamId) {
    params.push(options.teamId);
    const teamParam = params.length;
    where.push(`(u.team_id = $${teamParam} OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $${teamParam}))`);
  }

  const result = await query<{ id: string }>(`SELECT u.id FROM users u WHERE ${where.join(' AND ')}`, params);
  if (!result.rows[0]) {
    throw new AppError('You are not allowed to view that executive', 403);
  }
  return trimmed;
}
