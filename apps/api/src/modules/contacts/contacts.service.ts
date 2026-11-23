import { Request } from 'express';
import { ContactInput } from '@packages/validation';
import { PermissionScope } from '../../constants/access';
import { canAccessRecord } from '../access/accessControl';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { recordAudit, requestContext } from '../audit/audit.service';
import { findAccount } from '../accounts/accounts.repository';
import {
  clearPrimary, ContactDuplicateRow, ContactRow, deactivateContact, findContact, findContactDuplicates,
  insertContact, listContacts, lockAccounts, updateContact
} from './contacts.repository';

export type ContactMatch = {
  id?: string;
  fullName?: string;
  accountId?: string;
  accountName?: string;
  matchedOn: string[];
  hidden: boolean;
};

export type ContactDuplicateReport = {
  matches: ContactMatch[];
  warnings: ContactMatch[];
};

export class DuplicateContactsError extends AppError {
  matches: ContactMatch[];

  constructor(matches: ContactMatch[]) {
    super('Possible duplicate contacts', 409);
    this.matches = matches;
  }
}

export type ContactView = {
  id: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  email: string | null;
  mobile: string | null;
  whatsappNumber: string | null;
  buyingRole: string | null;
  isPrimary: boolean;
  notes: string | null;
  isActive: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
  deactivatedAt: Date | null;
};

function present(row: ContactRow): ContactView {
  return {
    id: row.id,
    accountId: row.account_id,
    accountName: row.account_name,
    accountCode: row.account_code,
    fullName: row.full_name,
    designation: row.designation,
    department: row.department,
    email: row.email,
    mobile: row.mobile,
    whatsappNumber: row.whatsapp_number,
    buyingRole: row.buying_role,
    isPrimary: row.is_primary,
    notes: row.notes,
    isActive: row.is_active,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deactivatedAt: row.deactivated_at
  };
}

function matchedOn(row: ContactDuplicateRow, input: ContactInput): string[] {
  const fields: string[] = [];
  if (input.emailKey && row.email_key === input.emailKey) fields.push('email');
  if (input.mobileKey && (row.mobile_key === input.mobileKey || row.whatsapp_key === input.mobileKey)) fields.push('mobile');
  if (input.whatsappKey && (row.mobile_key === input.whatsappKey || row.whatsapp_key === input.whatsappKey)) fields.push('whatsapp');
  return [...new Set(fields)];
}

function toMatch(row: ContactDuplicateRow, fields: string[], scope: PermissionScope, actor: { id: string; teamId: string | null }): ContactMatch {
  if (!canAccessRecord(scope, actor, { ownerUserId: row.owner_user_id, teamId: row.team_id })) {
    return { matchedOn: fields, hidden: true };
  }
  return {
    id: row.id,
    fullName: row.full_name,
    accountId: row.account_id,
    accountName: row.account_name,
    matchedOn: fields,
    hidden: false
  };
}

export async function duplicateReport(input: ContactInput, scope: PermissionScope, actor: { id: string; teamId: string | null }, exceptId?: string): Promise<ContactDuplicateReport> {
  const account = await findAccount(input.accountId, scope, actor);
  if (!account) return { matches: [], warnings: [] };
  const rows = await findContactDuplicates(input, exceptId);
  const matches: ContactMatch[] = [];
  const warnings: ContactMatch[] = [];
  for (const row of rows) {
    const fields = matchedOn(row, input);
    if (fields.length === 0) continue;
    const match = toMatch(row, fields, scope, actor);
    if (fields.includes('email')) matches.push(match);
    else warnings.push(match);
  }
  return { matches, warnings };
}

function auditSnapshot(contact: ContactView): Record<string, unknown> {
  return {
    fullName: contact.fullName,
    accountId: contact.accountId,
    buyingRole: contact.buyingRole,
    isPrimary: contact.isPrimary,
    isActive: contact.isActive
  };
}

function rethrowPrimary(error: unknown): never {
  if (typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505') {
    const constraint = String((error as { constraint?: string }).constraint ?? '');
    if (constraint.includes('primary')) throw new AppError('Another contact is already the primary contact for this account', 409);
  }
  throw error;
}

async function requireWritableAccount(
  client: Parameters<typeof lockAccounts>[0],
  ids: string[],
  scope: PermissionScope,
  actor: { id: string; teamId: string | null }
): Promise<Map<string, { id: string; is_active: boolean }>> {
  const locked = await lockAccounts(client, ids, scope, actor);
  for (const id of ids) {
    const account = locked.get(id);
    if (!account) throw new AppError('Account not found', 404);
    if (!account.is_active) throw new AppError('Contacts cannot be changed on an inactive account', 409);
  }
  return locked;
}

export async function getContacts(options: Parameters<typeof listContacts>[0]) {
  const result = await listContacts(options);
  return { items: result.rows.map(present), total: result.total, page: options.page, pageSize: options.pageSize };
}

export async function getContact(id: string, scope: PermissionScope, actor: { id: string; teamId: string | null }): Promise<ContactView> {
  const row = await findContact(id, scope, actor);
  if (!row) throw new AppError('Contact not found', 404);
  return present(row);
}

export async function previewDuplicates(input: ContactInput, scope: PermissionScope, actor: { id: string; teamId: string | null }, exceptId?: string) {
  return duplicateReport(input, scope, actor, exceptId);
}

export async function createContact(input: ContactInput, scope: PermissionScope, actor: { id: string; teamId: string | null }, req: Request): Promise<ContactView> {
  const report = await duplicateReport(input, scope, actor);
  if (report.matches.length > 0 && !input.duplicateOverrideReason) throw new DuplicateContactsError(report.matches);
  let id: string;
  try {
    id = await executeTransaction(async (client) => {
      await requireWritableAccount(client, [input.accountId], scope, actor);
      if (input.isPrimary) await clearPrimary(client, input.accountId, actor.id);
      return insertContact(input, actor.id, client);
    });
  } catch (error) {
    rethrowPrimary(error);
  }
  const created = await getContact(id, scope, actor);
  const context = requestContext(req);
  await recordAudit({
    actorUserId: actor.id,
    action: 'contact.created',
    entityType: 'contact',
    entityId: id,
    metadata: auditSnapshot(created),
    ...context
  });
  if (created.isPrimary) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'contact.primary_changed',
      entityType: 'contact',
      entityId: id,
      metadata: { accountId: created.accountId, contactId: id, isPrimary: true },
      ...context
    });
  }
  if (input.duplicateOverrideReason) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'contact.duplicate_override',
      entityType: 'contact',
      entityId: id,
      metadata: { reason: input.duplicateOverrideReason, matchedOn: report.matches.map((match) => match.matchedOn) },
      ...context
    });
  }
  return created;
}

export async function editContact(id: string, input: ContactInput, scope: PermissionScope, actor: { id: string; teamId: string | null }, req: Request): Promise<ContactView> {
  const current = await getContact(id, scope, actor);
  if (!current.isActive) throw new AppError('Deactivated contacts cannot be edited', 409);
  const report = await duplicateReport(input, scope, actor, id);
  if (report.matches.length > 0 && !input.duplicateOverrideReason) throw new DuplicateContactsError(report.matches);
  try {
    await executeTransaction(async (client) => {
      await requireWritableAccount(client, [current.accountId, input.accountId], scope, actor);
      if (input.isPrimary) await clearPrimary(client, input.accountId, actor.id, id);
      await updateContact(id, input, actor.id, client);
    });
  } catch (error) {
    rethrowPrimary(error);
  }
  const updated = await getContact(id, scope, actor);
  const context = requestContext(req);
  await recordAudit({
    actorUserId: actor.id,
    action: 'contact.updated',
    entityType: 'contact',
    entityId: id,
    metadata: { before: auditSnapshot(current), after: auditSnapshot(updated) },
    ...context
  });
  if (current.isPrimary !== updated.isPrimary || (updated.isPrimary && current.accountId !== updated.accountId)) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'contact.primary_changed',
      entityType: 'contact',
      entityId: id,
      metadata: { accountId: updated.accountId, contactId: id, isPrimary: updated.isPrimary },
      ...context
    });
  }
  if (current.accountId !== updated.accountId) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'contact.account_changed',
      entityType: 'contact',
      entityId: id,
      metadata: { from: current.accountId, to: updated.accountId },
      ...context
    });
  }
  if (input.duplicateOverrideReason) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'contact.duplicate_override',
      entityType: 'contact',
      entityId: id,
      metadata: { reason: input.duplicateOverrideReason, matchedOn: report.matches.map((match) => match.matchedOn) },
      ...context
    });
  }
  return updated;
}

export async function retireContact(id: string, scope: PermissionScope, actor: { id: string; teamId: string | null }, req: Request): Promise<ContactView> {
  const current = await getContact(id, scope, actor);
  if (!current.isActive) throw new AppError('This contact is already inactive', 409);
  await executeTransaction(async (client) => {
    const locked = await lockAccounts(client, [current.accountId], scope, actor);
    if (!locked.get(current.accountId)) throw new AppError('Contact not found', 404);
    await deactivateContact(id, actor.id, client);
  });
  const updated = await getContact(id, scope, actor);
  await recordAudit({
    actorUserId: actor.id,
    action: 'contact.deactivated',
    entityType: 'contact',
    entityId: id,
    metadata: { accountId: updated.accountId, fullName: updated.fullName, wasPrimary: current.isPrimary },
    ...requestContext(req)
  });
  return updated;
}
