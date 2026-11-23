import { Request } from 'express';
import { PoolClient } from 'pg';
import { EnquiryInput, EnquiryStatus } from '@packages/validation';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { requestContext } from '../audit/audit.service';
import { insertAudit } from '../audit/audit.repository';
import { findAccount, findActiveUser, listOwnerChoices } from '../accounts/accounts.repository';
import { syncFollowUp } from '../pipeline/followUp';
import { insertNotification } from '../pipeline/notifications.repository';
import {
  activeReference, EnquiryMatch, EnquiryRow, findEnquiry, findTitleMatches, insertEnquiry, listEnquiries, listReferences,
  lockAccount, lockAccountById, lockContact, lockContactById, lockEnquiry, lockProject, lockProjectById, LockedContact, LockedEnquiry, LockedProject,
  currentCurrency, organizationCurrency, readEnquiryAccountId, updateEnquiry, updateEnquiryStatus
} from './enquiries.repository';

export class DuplicateEnquiriesError extends AppError {
  matches: EnquiryMatch[];

  constructor(matches: EnquiryMatch[]) {
    super('Another open enquiry on this account uses the same title. Give a reason to save it anyway.', 409);
    this.matches = matches;
  }
}

const NEXT_STATUS: Record<string, EnquiryStatus[]> = {
  NEW: ['ASSIGNED', 'CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  ASSIGNED: ['CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  CONTACTED: ['QUALIFIED', 'NOT_QUALIFIED', 'CLOSED'],
  QUALIFIED: ['CLOSED'],
  NOT_QUALIFIED: [],
  CONVERTED: [],
  CLOSED: []
};

type Actor = { id: string; teamId: string | null };
class EnquiryLockRetry extends Error {}

export type EnquiryView = {
  id: string;
  enquiryNo: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  contactId: string | null;
  contactName: string | null;
  projectId: string | null;
  projectName: string | null;
  projectCode: string | null;
  sourceId: string;
  sourceLabel: string;
  categoryId: string;
  categoryLabel: string;
  title: string;
  requirement: string;
  productInterest: string | null;
  priority: string;
  ownerUserId: string;
  ownerName: string;
  teamId: string | null;
  teamName: string | null;
  receivedDate: string;
  requestedResponseDate: string | null;
  nextFollowUpAt: Date | null;
  nextActionWaivedReason: string | null;
  status: string;
  closeReasonId: string | null;
  closeReasonLabel: string | null;
  convertedAt: Date | null;
  opportunityId: string | null;
  expectedValue: string | null;
  currencyCode: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
};

function present(row: EnquiryRow): EnquiryView {
  return {
    id: row.id,
    enquiryNo: row.enquiry_no,
    accountId: row.account_id,
    accountName: row.account_name,
    accountCode: row.account_code,
    contactId: row.contact_id,
    contactName: row.contact_name,
    projectId: row.project_id,
    projectName: row.project_name,
    projectCode: row.project_code,
    sourceId: row.source_id,
    sourceLabel: row.source_label,
    categoryId: row.category_id,
    categoryLabel: row.category_label,
    title: row.title,
    requirement: row.requirement,
    productInterest: row.product_interest,
    priority: row.priority,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    teamId: row.team_id,
    teamName: row.team_name,
    receivedDate: row.received_date,
    requestedResponseDate: row.requested_response_date,
    nextFollowUpAt: row.next_follow_up_at,
    nextActionWaivedReason: row.next_action_waived_reason,
    status: row.status,
    closeReasonId: row.close_reason_id,
    closeReasonLabel: row.close_reason_label,
    convertedAt: row.converted_at,
    opportunityId: row.opportunity_id,
    expectedValue: row.expected_value,
    currencyCode: row.currency_code,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function auditSnapshot(enquiry: { enquiryNo: string; title: string; accountId: string; ownerUserId: string; status: string }): Record<string, unknown> {
  return {
    enquiryNo: enquiry.enquiryNo,
    title: enquiry.title,
    accountId: enquiry.accountId,
    ownerUserId: enquiry.ownerUserId,
    status: enquiry.status
  };
}

function cents(value: string | null): string | null {
  if (value === null) return null;
  const [whole, fraction = ''] = value.split('.');
  return `${whole}.${fraction.padEnd(2, '0').slice(0, 2)}`;
}

async function resolveOwner(input: EnquiryInput, scope: PermissionScope, actor: Actor): Promise<{ id: string; teamId: string | null }> {
  if (scope === 'OWN') {
    if (input.ownerUserId && input.ownerUserId !== actor.id) throw new AppError('You can only assign an enquiry to yourself', 403);
    const self = await findActiveUser(actor.id);
    if (!self) throw new AppError('Your account is not active', 403);
    return { id: self.id, teamId: self.team_id };
  }
  const ownerId = input.ownerUserId || actor.id;
  const owner = await findActiveUser(ownerId);
  if (!owner) throw new AppError('Choose an active owner', 400);
  const allowed = await listOwnerChoices(scope, actor);
  if (!allowed.some((choice) => choice.id === owner.id)) throw new AppError('That owner is outside your team', 403);
  return { id: owner.id, teamId: owner.team_id };
}

function linked(row: { account_id: string; is_active: boolean } | null | undefined, accountId: string, label: string): void {
  if (!row) throw new AppError(`Choose an active ${label} on this account`, 400);
  if (!row.is_active) throw new AppError(`Choose an active ${label} on this account`, 409);
  if (row.account_id !== accountId) throw new AppError(`Choose an active ${label} on this account`, 400);
}

async function currencyFor(client: PoolClient, nextValue: string | null, previousValue: string | null, previousCurrency: string | null): Promise<string | null> {
  if (nextValue === null) return null;
  if (previousValue !== null && cents(previousValue) === cents(nextValue)) return previousCurrency;
  const currency = await organizationCurrency(client);
  if (!currency) throw new AppError('Record the organization currency before saving an expected value', 409);
  return currency;
}

async function writeAudit(client: PoolClient, req: Request, actorId: string, action: string, entityId: string, metadata: Record<string, unknown>): Promise<void> {
  await insertAudit({ actorUserId: actorId, action, entityType: 'enquiry', entityId, metadata, ...requestContext(req) }, client);
}

export async function getEnquiries(options: Parameters<typeof listEnquiries>[0]) {
  const result = await listEnquiries(options);
  return { items: result.rows.map(present), total: result.total, page: options.page, pageSize: options.pageSize };
}

export async function getEnquiry(id: string, scope: PermissionScope, actor: Actor): Promise<EnquiryView> {
  const row = await findEnquiry(id, scope, actor);
  if (!row) throw new AppError('Enquiry not found', 404);
  return present(row);
}

export async function previewDuplicates(input: EnquiryInput, scope: PermissionScope, actor: Actor, exceptId?: string) {
  const account = await findAccount(input.accountId, scope, actor);
  if (!account) throw new AppError('Account not found', 404);
  const rows = await findTitleMatches(input.accountId, input.titleKey, exceptId);
  return rows.map((row) => ({ id: row.id, enquiryNo: row.enquiry_no, title: row.title }));
}

export async function getOwnerChoices(scope: PermissionScope, actor: Actor) {
  return listOwnerChoices(scope, actor);
}

export async function getSources() { return listReferences('enquiry_sources'); }
export async function getCategories() { return listReferences('enquiry_categories'); }
export async function getCloseReasons() { return listReferences('enquiry_close_reasons'); }
export async function getCurrency(): Promise<string | null> { return currentCurrency(); }

export async function createEnquiry(input: EnquiryInput, scope: PermissionScope, actor: Actor, req: Request): Promise<EnquiryView> {
  const owner = await resolveOwner(input, scope, actor);
  const id = await executeTransaction(async (client) => {
    const account = await lockAccount(client, input.accountId, scope, actor);
    if (!account) throw new AppError('Account not found', 404);
    if (!account.is_active) throw new AppError('Enquiries cannot be added to an inactive account', 409);
    const contact = input.contactId ? (await lockContact(client, input.contactId, scope, actor) ?? null) : null;
    const project = input.projectId ? (await lockProject(client, input.projectId, scope, actor) ?? null) : null;
    if (input.contactId) linked(contact, input.accountId, 'contact');
    if (input.projectId) linked(project, input.accountId, 'project');
    if (!(await activeReference(client, 'enquiry_sources', input.sourceId))) throw new AppError('Choose a source', 400);
    if (!(await activeReference(client, 'enquiry_categories', input.categoryId))) throw new AppError('Choose a category', 400);
    const matches = await findTitleMatches(input.accountId, input.titleKey, undefined, client);
    if (matches.length > 0 && !input.duplicateOverrideReason) throw new DuplicateEnquiriesError(matches);
    const currency = await currencyFor(client, input.expectedValue, null, null);
    const created = await insertEnquiry(input, actor.id, owner.id, owner.teamId, currency, client);
    await syncFollowUp(client, { source: 'ENQUIRY_FOLLOW_UP', parentColumn: 'enquiry_id', parentId: created.id, accountId: input.accountId, title: input.title, assigneeId: owner.id, teamId: owner.teamId, dueAt: input.nextFollowUpAt, actorId: actor.id });
    if (owner.id !== actor.id) await insertNotification({ userId: owner.id, kind: 'enquiry.assigned', title: 'Enquiry assigned', body: created.enquiryNo, entityType: 'enquiry', entityId: created.id }, client);
    await writeAudit(client, req, actor.id, 'enquiry.created', created.id, {
      enquiryNo: created.enquiryNo, title: input.title, accountId: input.accountId, ownerUserId: owner.id, status: 'NEW'
    });
    if (input.duplicateOverrideReason && matches.length > 0) {
      await writeAudit(client, req, actor.id, 'enquiry.duplicate_override', created.id, {
        reason: input.duplicateOverrideReason,
        matchedEnquiryIds: matches.map((match) => match.id)
      });
    }
    return created.id;
  });
  return getEnquiry(id, scope, actor);
}

async function mutateEnquiry<T>(id: string, scope: PermissionScope, actor: Actor, nextAccountId: string | undefined, contactId: string | null, projectId: string | null, work: (client: PoolClient, enquiry: LockedEnquiry, contact: LockedContact | null, project: LockedProject | null) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await executeTransaction(async (client) => {
        const seenAccountId = await readEnquiryAccountId(client, id);
        if (!seenAccountId) throw new AppError('Enquiry not found', 404);
        const accountIds = [...new Set([seenAccountId, nextAccountId].filter((value): value is string => Boolean(value)))].sort();
        const accounts = new Map<string, { id: string; is_active: boolean }>();
        for (const accountId of accountIds) {
          const account = accountId === seenAccountId
            ? await lockAccountById(client, accountId)
            : await lockAccount(client, accountId, scope, actor);
          if (!account) throw new AppError('Account not found', 404);
          accounts.set(account.id, account);
        }
        const contact = contactId ? (await lockContactById(client, contactId) ?? null) : null;
        const project = projectId ? (await lockProjectById(client, projectId) ?? null) : null;
        if (contactId && !contact) throw new AppError('Choose an active contact on this account', 400);
        if (projectId && !project) throw new AppError('Choose an active project on this account', 400);
        const enquiry = await lockEnquiry(client, id, scope, actor);
        if (!enquiry) throw new AppError('Enquiry not found', 404);
        if (enquiry.account_id !== seenAccountId) throw new EnquiryLockRetry();
        const target = accounts.get(nextAccountId ?? enquiry.account_id);
        if (!target) throw new EnquiryLockRetry();
        if (nextAccountId && !target.is_active) throw new AppError('Enquiries cannot be changed on an inactive account', 409);
        if (contact && (enquiry.contact_id !== contact.id || enquiry.account_id !== target.id)) {
          if (!(await lockContact(client, contact.id, scope, actor))) throw new AppError('Choose an active contact on this account', 400);
        }
        if (project && (enquiry.project_id !== project.id || enquiry.account_id !== target.id)) {
          if (!(await lockProject(client, project.id, scope, actor))) throw new AppError('Choose an active project on this account', 400);
        }
        return work(client, enquiry, contact, project);
      });
    } catch (error) {
      if (error instanceof EnquiryLockRetry) continue;
      throw error;
    }
  }
  throw new AppError('The enquiry changed while it was being saved. Try again.', 409);
}

export async function editEnquiry(id: string, input: EnquiryInput, scope: PermissionScope, actor: Actor, req: Request): Promise<EnquiryView> {
  const owner = await resolveOwner(input, scope, actor);
  await mutateEnquiry(id, scope, actor, input.accountId, input.contactId, input.projectId, async (client, enquiry, contact, project) => {
    if (input.contactId) linked(contact, input.accountId, 'contact');
    if (input.projectId) linked(project, input.accountId, 'project');
    if (!(await activeReference(client, 'enquiry_sources', input.sourceId))) throw new AppError('Choose a source', 400);
    if (!(await activeReference(client, 'enquiry_categories', input.categoryId))) throw new AppError('Choose a category', 400);
    const matches = await findTitleMatches(input.accountId, input.titleKey, id, client);
    if (matches.length > 0 && !input.duplicateOverrideReason) throw new DuplicateEnquiriesError(matches);
    const currency = await currencyFor(client, input.expectedValue, enquiry.expected_value, enquiry.currency_code);
    const terminal = enquiry.status === 'CONVERTED' || enquiry.status === 'CLOSED' || enquiry.status === 'NOT_QUALIFIED';
    const kept = terminal
      ? await client.query<{ next_follow_up_at: Date | null; next_action_waived_reason: string | null }>(
        `SELECT next_follow_up_at, next_action_waived_reason FROM enquiries WHERE id = $1`,
        [id]
      )
      : null;
    const saved = kept
      ? {
        ...input,
        nextFollowUpAt: kept.rows[0]?.next_follow_up_at ? new Date(kept.rows[0].next_follow_up_at).toISOString() : null,
        nextActionWaivedReason: kept.rows[0]?.next_action_waived_reason ?? null
      }
      : input;
    await updateEnquiry(id, saved, actor.id, owner.id, owner.teamId, currency, client);
    if (!terminal) {
      await syncFollowUp(client, { source: 'ENQUIRY_FOLLOW_UP', parentColumn: 'enquiry_id', parentId: id, accountId: input.accountId, title: input.title, assigneeId: owner.id, teamId: owner.teamId, dueAt: saved.nextFollowUpAt, actorId: actor.id });
    }
    if (enquiry.owner_user_id !== owner.id) await insertNotification({ userId: owner.id, kind: 'enquiry.assigned', title: 'Enquiry assigned', body: enquiry.enquiry_no, entityType: 'enquiry', entityId: id }, client);
    await writeAudit(client, req, actor.id, 'enquiry.updated', id, {
      enquiryNo: enquiry.enquiry_no, title: input.title, accountId: input.accountId, ownerUserId: owner.id, status: enquiry.status
    });
    if (enquiry.owner_user_id !== owner.id) {
      await writeAudit(client, req, actor.id, 'enquiry.assigned', id, { from: enquiry.owner_user_id, to: owner.id });
    }
    if (enquiry.account_id !== input.accountId) {
      await writeAudit(client, req, actor.id, 'enquiry.account_changed', id, { from: enquiry.account_id, to: input.accountId });
    }
    if (enquiry.contact_id !== input.contactId) {
      await writeAudit(client, req, actor.id, 'enquiry.contact_changed', id, { from: enquiry.contact_id, to: input.contactId });
    }
    if (enquiry.project_id !== input.projectId) {
      await writeAudit(client, req, actor.id, 'enquiry.project_changed', id, { from: enquiry.project_id, to: input.projectId });
    }
    if (input.duplicateOverrideReason && matches.length > 0) {
      await writeAudit(client, req, actor.id, 'enquiry.duplicate_override', id, {
        reason: input.duplicateOverrideReason,
        matchedEnquiryIds: matches.map((match) => match.id)
      });
    }
  });
  return getEnquiry(id, scope, actor);
}

export async function changeStatus(id: string, status: EnquiryStatus, closeReasonId: string | null, scope: PermissionScope, actor: Actor, req: Request): Promise<EnquiryView> {
  if (status === 'CONVERTED') throw new AppError('That status change is not allowed', 400);
  await mutateEnquiry(id, scope, actor, undefined, null, null, async (client, enquiry) => {
    const allowed = NEXT_STATUS[enquiry.status] ?? [];
    if (!allowed.includes(status)) throw new AppError('That status change is not allowed', 400);
    const reason = status === 'NOT_QUALIFIED' || status === 'CLOSED' ? closeReasonId : null;
    if ((status === 'NOT_QUALIFIED' || status === 'CLOSED') && (!reason || !(await activeReference(client, 'enquiry_close_reasons', reason)))) {
      throw new AppError('Choose a reason', 400);
    }
    await updateEnquiryStatus(id, status, reason, actor.id, client);
    await writeAudit(client, req, actor.id, 'enquiry.status_changed', id, { from: enquiry.status, to: status });
  });
  return getEnquiry(id, scope, actor);
}
