import { Request } from 'express';
import { PoolClient } from 'pg';
import { ProjectInput, ProjectStatus } from '@packages/validation';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { requestContext } from '../audit/audit.service';
import { insertAudit } from '../audit/audit.repository';
import { findActiveUser, listOwnerChoices } from '../accounts/accounts.repository';
import {
  deactivateProject, findNameMatches, findProject, insertProject, listProjects, lockAccount, lockContact,
  lockProject, LockedContact, LockedProject, ProjectDuplicateRow, ProjectRow, readProjectAccountId, updateProject, updateProjectStatus
} from './projects.repository';

const NEXT_STATUS: Record<string, ProjectStatus[]> = {
  PLANNED: ['ACTIVE', 'ON_HOLD', 'CANCELLED'],
  ACTIVE: ['ON_HOLD', 'COMPLETED', 'CANCELLED'],
  ON_HOLD: ['ACTIVE', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: []
};

type Actor = { id: string; teamId: string | null };
type Mode = 'edit' | 'status' | 'deactivate';

class ProjectLockRetry extends Error {}

export type ProjectMatch = { id: string; projectCode: string; name: string };

export type ProjectView = {
  id: string;
  projectCode: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  name: string;
  description: string | null;
  projectType: string | null;
  status: string;
  siteAddress: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  startDate: string | null;
  expectedEndDate: string | null;
  actualEndDate: string | null;
  primaryContactId: string | null;
  contactName: string | null;
  ownerUserId: string;
  ownerName: string;
  teamId: string | null;
  teamName: string | null;
  isActive: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
  deactivatedAt: Date | null;
};

function present(row: ProjectRow): ProjectView {
  return {
    id: row.id,
    projectCode: row.project_code,
    accountId: row.account_id,
    accountName: row.account_name,
    accountCode: row.account_code,
    name: row.name,
    description: row.description,
    projectType: row.project_type,
    status: row.status,
    siteAddress: row.site_address,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    countryCode: row.country_code,
    startDate: row.start_date,
    expectedEndDate: row.expected_end_date,
    actualEndDate: row.actual_end_date,
    primaryContactId: row.primary_contact_id,
    contactName: row.contact_name,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    teamId: row.team_id,
    teamName: row.team_name,
    isActive: row.is_active,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deactivatedAt: row.deactivated_at
  };
}

function auditSnapshot(project: ProjectView): Record<string, unknown> {
  return {
    projectCode: project.projectCode,
    name: project.name,
    accountId: project.accountId,
    ownerUserId: project.ownerUserId,
    status: project.status,
    isActive: project.isActive
  };
}

async function resolveOwner(input: ProjectInput, scope: PermissionScope, actor: Actor): Promise<{ id: string; teamId: string | null }> {
  const requested = input.ownerUserId;
  if (scope === 'OWN') {
    if (requested && requested !== actor.id) throw new AppError('You can only assign a project to yourself', 403);
    const self = await findActiveUser(actor.id);
    if (!self) throw new AppError('Your account is not active', 403);
    return { id: self.id, teamId: self.team_id };
  }
  const ownerId = requested || actor.id;
  const owner = await findActiveUser(ownerId);
  if (!owner) throw new AppError('Choose an active owner', 400);
  const allowed = await listOwnerChoices(scope, actor);
  if (!allowed.some((choice) => choice.id === owner.id)) throw new AppError('That owner is outside your team', 403);
  return { id: owner.id, teamId: owner.team_id };
}

function visibleMatch(row: ProjectDuplicateRow): ProjectMatch {
  return { id: row.id, projectCode: row.project_code, name: row.name };
}

export async function getProjects(options: Parameters<typeof listProjects>[0]) {
  const result = await listProjects(options);
  return { items: result.rows.map(present), total: result.total, page: options.page, pageSize: options.pageSize };
}

export async function getProject(id: string, scope: PermissionScope, actor: Actor): Promise<ProjectView> {
  const row = await findProject(id, scope, actor);
  if (!row) throw new AppError('Project not found', 404);
  return present(row);
}

export async function previewDuplicates(input: ProjectInput, scope: PermissionScope, actor: Actor, exceptId?: string): Promise<ProjectMatch[]> {
  const rows = await findNameMatches(input.accountId, input.nameKey, scope, actor, exceptId);
  return rows.map(visibleMatch);
}

export async function getOwnerChoices(scope: PermissionScope, actor: Actor) {
  return listOwnerChoices(scope, actor);
}

async function chosenContact(contact: LockedContact | null, accountId: string): Promise<{ id: string | null; cleared: boolean }> {
  if (!contact) return { id: null, cleared: false };
  if (!contact.is_active) throw new AppError('Choose an active contact on this account', 409);
  if (contact.account_id !== accountId) return { id: null, cleared: true };
  return { id: contact.id, cleared: false };
}

async function writeAudit(client: PoolClient, req: Request, actorId: string, action: string, entityId: string, metadata: Record<string, unknown>): Promise<void> {
  await insertAudit({
    actorUserId: actorId,
    action,
    entityType: 'project',
    entityId,
    metadata,
    ...requestContext(req)
  }, client);
}

export async function createProject(input: ProjectInput, scope: PermissionScope, actor: Actor, req: Request): Promise<ProjectView> {
  const owner = await resolveOwner(input, scope, actor);
  const id = await executeTransaction(async (client) => {
    const account = await lockAccount(client, input.accountId, scope, actor);
    if (!account) throw new AppError('Account not found', 404);
    if (!account.is_active) throw new AppError('Projects cannot be added to an inactive account', 409);
    const contact = (input.primaryContactId ? await lockContact(client, input.primaryContactId, scope, actor) : null) ?? null;
    if (input.primaryContactId && !contact) throw new AppError('Choose an active contact on this account', 400);
    const chosen = await chosenContact(contact, input.accountId);
    if (chosen.cleared) throw new AppError('Choose an active contact on this account', 400);
    const created = await insertProject(input, actor.id, owner.id, owner.teamId, chosen.id, client);
    await writeAudit(client, req, actor.id, 'project.created', created.id, {
      projectCode: created.projectCode,
      name: input.name,
      accountId: input.accountId,
      ownerUserId: owner.id,
      status: 'PLANNED',
      isActive: true
    });
    return created.id;
  });
  return getProject(id, scope, actor);
}

async function mutateProject<T>(id: string, scope: PermissionScope, actor: Actor, nextAccountId: string | undefined, contactId: string | null, mode: Mode, work: (client: PoolClient, project: LockedProject, contact: LockedContact | null) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await executeTransaction(async (client) => {
        const seenAccountId = await readProjectAccountId(client, id);
        if (!seenAccountId) throw new AppError('Project not found', 404);
        const accountIds = [...new Set([seenAccountId, nextAccountId].filter((value): value is string => Boolean(value)))].sort();
        const accounts = new Map<string, { id: string; is_active: boolean }>();
        for (const accountId of accountIds) {
          const account = await lockAccount(client, accountId, scope, actor);
          if (!account) throw new AppError('Account not found', 404);
          accounts.set(account.id, account);
        }
        const contact = (contactId ? await lockContact(client, contactId, scope, actor) : null) ?? null;
        if (contactId && !contact) throw new AppError('Choose an active contact on this account', 400);
        const project = await lockProject(client, id, scope, actor);
        if (!project) throw new AppError('Project not found', 404);
        if (project.account_id !== seenAccountId) throw new ProjectLockRetry();
        const targetAccountId = nextAccountId ?? project.account_id;
        const target = accounts.get(targetAccountId);
        if (!target) throw new ProjectLockRetry();
        if (mode === 'deactivate') {
          if (!project.is_active) throw new AppError('This project is already inactive', 409);
        } else if (!project.is_active) {
          throw new AppError('Deactivated projects cannot be edited', 409);
        } else if (!target.is_active) {
          throw new AppError('Projects cannot be changed on an inactive account', 409);
        }
        return work(client, project, contact);
      });
    } catch (error) {
      if (error instanceof ProjectLockRetry) continue;
      throw error;
    }
  }
  throw new AppError('The project changed while it was being saved. Try again.', 409);
}

export async function editProject(id: string, input: ProjectInput, scope: PermissionScope, actor: Actor, req: Request): Promise<ProjectView> {
  const current = await getProject(id, scope, actor);
  const owner = await resolveOwner(input, scope, actor);
  await mutateProject(id, scope, actor, input.accountId, input.primaryContactId, 'edit', async (client, project, contact) => {
    const chosen = await chosenContact(contact, input.accountId);
    await updateProject(id, input, actor.id, owner.id, owner.teamId, chosen.id, client);
    await writeAudit(client, req, actor.id, 'project.updated', id, {
      before: auditSnapshot(current),
      after: {
        projectCode: project.project_code,
        name: input.name,
        accountId: input.accountId,
        ownerUserId: owner.id,
        status: project.status,
        isActive: true
      }
    });
    if (project.owner_user_id !== owner.id) {
      await writeAudit(client, req, actor.id, 'project.owner_changed', id, { from: project.owner_user_id, to: owner.id });
    }
    if (project.account_id !== input.accountId) {
      await writeAudit(client, req, actor.id, 'project.account_changed', id, {
        from: project.account_id,
        to: input.accountId,
        primaryContactCleared: chosen.cleared
      });
    }
  });
  return getProject(id, scope, actor);
}

export async function changeStatus(id: string, status: ProjectStatus, scope: PermissionScope, actor: Actor, req: Request): Promise<ProjectView> {
  await mutateProject(id, scope, actor, undefined, null, 'status', async (client, project) => {
    const allowed = NEXT_STATUS[project.status] ?? [];
    if (!allowed.includes(status)) throw new AppError('That status change is not allowed', 400);
    await updateProjectStatus(id, status, actor.id, client);
    await writeAudit(client, req, actor.id, 'project.status_changed', id, { from: project.status, to: status });
  });
  return getProject(id, scope, actor);
}

export async function retireProject(id: string, scope: PermissionScope, actor: Actor, req: Request): Promise<ProjectView> {
  await mutateProject(id, scope, actor, undefined, null, 'deactivate', async (client, project) => {
    await deactivateProject(id, actor.id, client);
    await writeAudit(client, req, actor.id, 'project.deactivated', id, { projectId: id, fromStatus: project.status });
  });
  return getProject(id, scope, actor);
}
