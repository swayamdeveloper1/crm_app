import { PermissionScope } from '../../constants/access';

export type PermissionDefinition = {
  code: string;
  module: string;
  moduleLabel: string;
  actionLabel: string;
  scopes: PermissionScope[];
  limit: string;
};

const OWNER = ['ALL', 'TEAM', 'OWN', 'NONE'] as PermissionScope[];
const ACCOUNT = ['ALL', 'TEAM', 'OWN', 'LINKED', 'NONE'] as PermissionScope[];
const PROJECT = ['ALL', 'TEAM', 'OWN', 'LINKED', 'NONE'] as PermissionScope[];
const TASK = ['ALL', 'TEAM', 'OWN', 'ASSIGNED', 'NONE'] as PermissionScope[];
const COMPLAINT = ['ALL', 'TEAM', 'OWN', 'ASSIGNED', 'LINKED', 'NONE'] as PermissionScope[];
const REPORT = ['ALL', 'TEAM', 'OWN', 'NONE'] as PermissionScope[];
const ORG = ['ALL', 'NONE'] as PermissionScope[];
const SELF = ['OWN', 'NONE'] as PermissionScope[];

function item(code: string, module: string, moduleLabel: string, actionLabel: string, scopes: PermissionScope[], limit: string): PermissionDefinition {
  return { code, module, moduleLabel, actionLabel, scopes, limit };
}

export const PERMISSION_REGISTRY: PermissionDefinition[] = [
  item('accounts.read', 'accounts', 'Accounts', 'View', ACCOUNT, 'Assigned is not used. Account access is by owner, team, or an existing service link.'),
  item('accounts.write', 'accounts', 'Accounts', 'Create and edit', ACCOUNT, 'Assigned is not used. Account access is by owner, team, or an existing service link.'),
  item('accounts.deactivate', 'accounts', 'Accounts', 'Deactivate', ACCOUNT, 'There is no separate delete. Deactivate keeps the account.'),
  item('contacts.read', 'contacts', 'Contacts', 'View', ACCOUNT, 'A contact follows its parent account. Assigned is not a contact relationship.'),
  item('contacts.write', 'contacts', 'Contacts', 'Create and edit', ACCOUNT, 'A contact follows its parent account.'),
  item('contacts.deactivate', 'contacts', 'Contacts', 'Deactivate', ACCOUNT, 'There is no separate delete. Deactivate keeps the contact.'),
  item('projects.read', 'projects', 'Projects', 'View', PROJECT, 'A project is visible only when both the project and its account are in scope.'),
  item('projects.write', 'projects', 'Projects', 'Create and edit', PROJECT, 'A project is saved only when both the project and its account are in scope.'),
  item('projects.deactivate', 'projects', 'Projects', 'Deactivate', PROJECT, 'There is no separate delete. Deactivate keeps the project.'),
  item('enquiries.read', 'enquiries', 'Enquiries', 'View', OWNER, 'Linked and assigned scopes are not enforced for enquiries.'),
  item('enquiries.write', 'enquiries', 'Enquiries', 'Create and edit', OWNER, 'Linked and assigned scopes are not enforced for enquiries.'),
  item('opportunities.read', 'opportunities', 'Opportunities', 'View', OWNER, 'Linked and assigned scopes are not enforced for opportunities.'),
  item('opportunities.write', 'opportunities', 'Opportunities', 'Create and edit', OWNER, 'Linked and assigned scopes are not enforced for opportunities.'),
  item('quotations.read', 'quotations', 'Quotations', 'View', OWNER, 'Linked and assigned scopes are not enforced for quotations.'),
  item('quotations.write', 'quotations', 'Quotations', 'Create and edit', OWNER, 'Linked and assigned scopes are not enforced for quotations.'),
  item('quotations.approve', 'quotations', 'Quotations', 'Approve', OWNER, 'Approve applies to the existing quotation decision workflow.'),
  item('tasks.read', 'tasks', 'Tasks', 'View', TASK, 'Linked is not enforced for tasks. Own and assigned both match the owner or assignee.'),
  item('tasks.write', 'tasks', 'Tasks', 'Create and edit', TASK, 'Linked is not enforced for tasks.'),
  item('activities.read', 'activities', 'Activities', 'View', OWNER, 'Linked and assigned scopes are not enforced for activities.'),
  item('activities.write', 'activities', 'Activities', 'Create', OWNER, 'An activity is logged once. There is no separate edit or delete.'),
  item('visits.read', 'visits', 'Visits', 'View', TASK, 'Linked is not enforced for visits. Own and assigned both match the owner or assignee.'),
  item('visits.write', 'visits', 'Visits', 'Create and edit', TASK, 'Linked is not enforced for visits.'),
  item('complaints.read', 'complaints', 'Complaints', 'View', COMPLAINT, 'Linked means the account owner. Own and assigned both match the owner or assignee.'),
  item('complaints.write', 'complaints', 'Complaints', 'Create and edit', COMPLAINT, 'Linked means the account owner.'),
  item('complaints.close', 'complaints', 'Complaints', 'Close', COMPLAINT, 'Close is the existing administrator confirmation, not a separate delete.'),
  item('reports.read', 'reports', 'Reports', 'View', REPORT, 'There is no separate export action. Report rows use this scope.'),
  item('notifications.read', 'notifications', 'Notifications', 'View own', SELF, 'A user sees only their own notifications, including acknowledgement and snooze.'),
  item('products.read', 'products', 'Product catalogue', 'View', ORG, 'The catalogue is organization-wide. Team, own, assigned, and linked scopes are not applied.'),
  item('products.write', 'products', 'Product catalogue', 'Create and edit', ORG, 'The catalogue is organization-wide.'),
  item('product_interest.read', 'product_interest', 'Product interest', 'View', OWNER, 'Linked and assigned scopes are not enforced for product interest.'),
  item('product_interest.write', 'product_interest', 'Product interest', 'Create and edit', OWNER, 'Linked and assigned scopes are not enforced for product interest.'),
  item('competitor_intel.read', 'competitor_intel', 'Competitor intelligence', 'View', OWNER, 'Linked and assigned scopes are not enforced for competitor intelligence.'),
  item('competitor_intel.write', 'competitor_intel', 'Competitor intelligence', 'Create and edit', OWNER, 'Linked and assigned scopes are not enforced for competitor intelligence.'),
  item('masters.read', 'masters', 'Masters and organization', 'View', ORG, 'Masters and the organization profile are organization-wide.'),
  item('masters.write', 'masters', 'Masters and organization', 'Create and edit', ORG, 'Masters and the organization profile are organization-wide.'),
  item('users.read', 'users', 'Users', 'View', ORG, 'The user directory is not divided by team or owner.'),
  item('users.write', 'users', 'Users', 'Create and edit', ORG, 'The user directory is not divided by team or owner.'),
  item('users.activate', 'users', 'Users', 'Activate or deactivate', ORG, 'The user directory is not divided by team or owner.'),
  item('roles.read', 'roles', 'Role management', 'View', ORG, 'Role management is organization-wide and is limited to administrators who receive this permission.'),
  item('roles.write', 'roles', 'Role management', 'Create and edit', ORG, 'Built-in roles stay read-only. This permission edits custom roles only.'),
  item('roles.assign', 'roles', 'Role management', 'Assign roles', ORG, 'Assignment still cannot grant a permission the actor does not hold.'),
  item('teams.view', 'teams', 'Teams', 'View', OWNER, 'ALL lists every team. TEAM includes the actor’s team and teams they manage. OWN is only the actor’s team. Assigned and linked scopes are not used.'),
  item('teams.manage', 'teams', 'Teams', 'Create and edit', ORG, 'Team administration is organization-wide.'),
  item('audit.read', 'audit', 'Audit logs', 'View', ORG, 'Audit history is read-only and is not divided by team or owner.'),
  item('profile.read', 'profile', 'Own profile', 'View', SELF, 'Profile access is only the signed-in user.'),
  item('profile.update', 'profile', 'Own profile', 'Edit', SELF, 'Profile access is only the signed-in user.'),
  item('password.change', 'password', 'Own password', 'Change', SELF, 'Password access is only the signed-in user.')
];

const BY_CODE = new Map(PERMISSION_REGISTRY.map((entry) => [entry.code, entry]));

export function permissionDefinition(code: string): PermissionDefinition | undefined {
  return BY_CODE.get(code);
}

export function registryModules(): Array<{ module: string; moduleLabel: string; limit: string; permissions: PermissionDefinition[] }> {
  const groups: Array<{ module: string; moduleLabel: string; limit: string; permissions: PermissionDefinition[] }> = [];
  for (const entry of PERMISSION_REGISTRY) {
    const current = groups.find((group) => group.module === entry.module);
    if (current) current.permissions.push(entry);
    else groups.push({ module: entry.module, moduleLabel: entry.moduleLabel, limit: entry.limit, permissions: [entry] });
  }
  return groups;
}
