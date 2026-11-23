export const ROLE_CODES = ['ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE'] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const SCOPES = ['ALL', 'TEAM', 'OWN', 'ASSIGNED', 'LINKED', 'NONE'] as const;

export type PermissionScope = (typeof SCOPES)[number];

export function isRoleCode(value: string): value is RoleCode {
  return (ROLE_CODES as readonly string[]).includes(value);
}

export function isPermissionScope(value: string): value is PermissionScope {
  return (SCOPES as readonly string[]).includes(value);
}
