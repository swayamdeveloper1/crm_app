import { PermissionScope, isPermissionScope } from '../../constants/access';

export type PermissionGrant = {
  code: string;
  scope: string;
};

export type AccessActor = {
  id: string;
  teamId: string | null;
};

export type ScopedRecord = {
  ownerUserId?: string | null;
  assignedUserId?: string | null;
  teamId?: string | null;
  ownerTeamId?: string | null;
  linkedUserIds?: string[];
};

const SCOPE_RANK: Record<PermissionScope, number> = {
  NONE: 0,
  OWN: 1,
  ASSIGNED: 2,
  LINKED: 3,
  TEAM: 4,
  ALL: 5
};

export function scopeAtLeast(held: PermissionScope | null, required: PermissionScope): boolean {
  if (!held) return false;
  return SCOPE_RANK[held] >= SCOPE_RANK[required];
}

export function bestScope(grants: PermissionGrant[], code: string): PermissionScope | null {
  const matches = grants.filter((grant) => grant.code === code && isPermissionScope(grant.scope));
  if (matches.length === 0) return null;
  return matches.reduce<PermissionScope>((best, grant) => {
    const scope = grant.scope as PermissionScope;
    return SCOPE_RANK[scope] > SCOPE_RANK[best] ? scope : best;
  }, 'NONE');
}

export function canAccessRecord(scope: PermissionScope, actor: AccessActor, resource: ScopedRecord): boolean {
  if (scope === 'ALL') return true;
  if (scope === 'NONE') return false;
  if (scope === 'OWN') return Boolean(resource.ownerUserId) && resource.ownerUserId === actor.id;
  if (scope === 'ASSIGNED') return Boolean(resource.assignedUserId) && resource.assignedUserId === actor.id;
  if (scope === 'LINKED') return (resource.linkedUserIds ?? []).includes(actor.id);
  if (!actor.teamId) return false;
  return resource.teamId === actor.teamId || resource.ownerTeamId === actor.teamId;
}

export function effectiveGrants(grants: PermissionGrant[]): PermissionGrant[] {
  const codes = [...new Set(grants.map((grant) => grant.code))];
  return codes
    .map((code) => ({ code, scope: bestScope(grants, code) }))
    .filter((grant): grant is { code: string; scope: PermissionScope } => grant.scope !== null && grant.scope !== 'NONE');
}
