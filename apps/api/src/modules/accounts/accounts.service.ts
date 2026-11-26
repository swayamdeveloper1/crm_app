import { Request } from 'express';
import { AccountInput, AccountStatus } from '@packages/validation';
import { PermissionScope } from '../../constants/access';
import { canAccessRecord } from '../access/accessControl';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { recordAudit, requestContext } from '../audit/audit.service';
import { clearPrimary, insertContact } from '../contacts/contacts.repository';
import {
  AccountRow, deactivateAccount, DuplicateRow, findAccount, findActiveUser, findDuplicateRows,
  insertAccount, listAccounts, listAccountChannels, listOwnerChoices, OwnerChoice, updateAccount, updateStatus
} from './accounts.repository';

const NEXT_STATUS: Record<string, AccountStatus[]> = {
  PROSPECT: ['QUALIFIED'],
  QUALIFIED: ['CUSTOMER'],
  CUSTOMER: [],
  INACTIVE: []
};

export type AccountMatch = {
  id?: string;
  accountCode?: string;
  displayName?: string;
  matchedOn: string[];
  hidden: boolean;
};

export class DuplicateAccountsError extends AppError {
  matches: AccountMatch[];

  constructor(matches: AccountMatch[]) {
    super('Possible duplicate accounts', 409);
    this.matches = matches;
  }
}

export type AccountView = {
  id: string;
  accountCode: string;
  legalName: string;
  displayName: string;
  accountType: string | null;
  accountTypeId: string | null;
  industry: string | null;
  industryId: string | null;
  lifecycleStatus: string;
  website: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
  alternatePhone: string | null;
  gstNumber: string | null;
  billingLine1: string | null;
  billingLine2: string | null;
  shippingLine1: string | null;
  shippingLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  ownerUserId: string;
  ownerName: string;
  teamId: string | null;
  teamName: string | null;
  notes: string | null;
  isActive: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
  deactivatedAt: Date | null;
  channels: Array<{ channelType: 'EMAIL' | 'PHONE'; contactName: string | null; value: string }>;
};

function present(row: AccountRow): AccountView {
  return {
    id: row.id,
    accountCode: row.account_code,
    legalName: row.legal_name,
    displayName: row.display_name,
    accountType: row.account_type,
    accountTypeId: row.account_type_id,
    industry: row.industry,
    industryId: row.industry_id,
    lifecycleStatus: row.lifecycle_status,
    website: row.website,
    primaryEmail: row.primary_email,
    primaryPhone: row.primary_phone,
    alternatePhone: row.alternate_phone,
    gstNumber: row.gst_number,
    billingLine1: row.billing_line1,
    billingLine2: row.billing_line2,
    shippingLine1: row.shipping_line1,
    shippingLine2: row.shipping_line2,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    countryCode: row.country_code,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    teamId: row.team_id,
    teamName: row.team_name,
    notes: row.notes,
    isActive: row.is_active,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deactivatedAt: row.deactivated_at,
    channels: []
  };
}

function matchedOn(row: DuplicateRow, input: AccountInput): string[] {
  const fields: string[] = [];
  if (row.legal_name_key === input.legalNameKey || row.display_name_key === input.legalNameKey) fields.push('legal name');
  if (row.legal_name_key === input.displayNameKey || row.display_name_key === input.displayNameKey) fields.push('display name');
  if (input.emailKey && (row.email_key === input.emailKey || (row.channel_email_keys ?? []).includes(input.emailKey))) fields.push('email');
  if (input.phoneKey && (row.phone_key === input.phoneKey || row.alt_phone_key === input.phoneKey || (row.channel_phone_keys ?? []).includes(input.phoneKey))) fields.push('phone');
  if (input.altPhoneKey && (row.phone_key === input.altPhoneKey || row.alt_phone_key === input.altPhoneKey || (row.channel_phone_keys ?? []).includes(input.altPhoneKey))) fields.push('alternate phone');
  for (const channel of input.channels ?? []) {
    if (channel.channelType === 'EMAIL' && channel.valueKey !== input.emailKey && (row.email_key === channel.valueKey || (row.channel_email_keys ?? []).includes(channel.valueKey))) fields.push('email');
    if (channel.channelType === 'PHONE' && channel.valueKey !== input.phoneKey && channel.valueKey !== input.altPhoneKey && (row.phone_key === channel.valueKey || row.alt_phone_key === channel.valueKey || (row.channel_phone_keys ?? []).includes(channel.valueKey))) fields.push('phone');
  }
  if (input.gstKey && row.gst_key === input.gstKey) fields.push('GST number');
  return [...new Set(fields)];
}

function visible(scope: PermissionScope, actor: { id: string; teamId: string | null }, row: DuplicateRow): boolean {
  return canAccessRecord(scope, actor, { ownerUserId: row.owner_user_id, teamId: row.team_id });
}

async function matchesFor(input: AccountInput, scope: PermissionScope, actor: { id: string; teamId: string | null }, exceptId?: string): Promise<AccountMatch[]> {
  const rows = await findDuplicateRows(input, exceptId);
  return rows.map((row) => {
    const fields = matchedOn(row, input);
    if (!visible(scope, actor, row)) return { matchedOn: fields, hidden: true };
    return { id: row.id, accountCode: row.account_code, displayName: row.display_name, matchedOn: fields, hidden: false };
  }).filter((match) => match.matchedOn.length > 0);
}

async function resolveOwner(input: AccountInput, scope: PermissionScope, actor: { id: string; teamId: string | null }): Promise<{ id: string; teamId: string | null }> {
  const requested = input.ownerUserId;
  if (scope === 'OWN') {
    if (requested && requested !== actor.id) throw new AppError('You can only assign an account to yourself', 403);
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

function auditSnapshot(account: AccountView): Record<string, unknown> {
  return {
    accountCode: account.accountCode,
    legalName: account.legalName,
    displayName: account.displayName,
    lifecycleStatus: account.lifecycleStatus,
    ownerUserId: account.ownerUserId,
    teamId: account.teamId,
    isActive: account.isActive
  };
}

export async function getAccounts(options: Parameters<typeof listAccounts>[0]) {
  const result = await listAccounts(options);
  return { items: result.rows.map(present), total: result.total, page: options.page, pageSize: options.pageSize };
}

export async function getAccount(id: string, scope: PermissionScope, actor: { id: string; teamId: string | null }): Promise<AccountView> {
  const row = await findAccount(id, scope, actor);
  if (!row) throw new AppError('Account not found', 404);
  const view = present(row);
  const stored = await listAccountChannels(id);
  view.channels = stored.length > 0 ? stored : synthesizedChannels(row);
  return view;
}

function synthesizedChannels(row: AccountRow): AccountView['channels'] {
  const channels: AccountView['channels'] = [];
  if (row.primary_email) channels.push({ channelType: 'EMAIL', contactName: null, value: row.primary_email });
  if (row.primary_phone) channels.push({ channelType: 'PHONE', contactName: null, value: row.primary_phone });
  if (row.alternate_phone) channels.push({ channelType: 'PHONE', contactName: null, value: row.alternate_phone });
  return channels;
}

export async function previewDuplicates(input: AccountInput, scope: PermissionScope, actor: { id: string; teamId: string | null }) {
  return matchesFor(input, scope, actor);
}

export async function listClassifications() {
  const { query } = await import('../../config/database');
  const [types, industries] = await Promise.all([
    query<{ id: string; label: string; is_active: boolean }>(`SELECT id, label, is_active FROM account_types ORDER BY label`),
    query<{ id: string; label: string; is_active: boolean }>(`SELECT id, label, is_active FROM industries ORDER BY label`)
  ]);
  return { accountTypes: types.rows, industries: industries.rows };
}

export async function getOwnerChoices(scope: PermissionScope, actor: { id: string; teamId: string | null }): Promise<OwnerChoice[]> {
  return listOwnerChoices(scope, actor);
}

export async function createAccount(input: AccountInput, scope: PermissionScope, readScope: PermissionScope, actor: { id: string; teamId: string | null }, req: Request, canWriteContacts = false): Promise<AccountView> {
  const matches = await matchesFor(input, readScope, actor);
  if (matches.length > 0 && !input.duplicateOverrideReason) throw new DuplicateAccountsError(matches);
  const contacts = input.contacts ?? [];
  if (contacts.length > 0 && !canWriteContacts) throw new AppError('You do not have permission to add contacts', 403);
  const owner = await resolveOwner(input, scope, actor);
  const saved = await executeTransaction(async (client) => {
    const accountId = await insertAccount(input, actor.id, owner.id, owner.teamId, client);
    const contactIds: string[] = [];
    for (const contact of contacts) {
      const row = { ...contact, accountId };
      if (row.isPrimary) await clearPrimary(client, accountId, actor.id);
      contactIds.push(await insertContact(row, actor.id, client));
    }
    return { accountId, contactIds };
  });
  const id = saved.accountId;
  const created = await getAccount(id, readScope, actor);
  const context = requestContext(req);
  await recordAudit({
    actorUserId: actor.id,
    action: 'account.created',
    entityType: 'account',
    entityId: id,
    metadata: auditSnapshot(created),
    ...context
  });
  for (const contactId of saved.contactIds) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'contact.created',
      entityType: 'contact',
      entityId: contactId,
      metadata: { accountId: id, source: 'account.create' },
      ...context
    });
  }
  if (input.duplicateOverrideReason) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'account.duplicate_override',
      entityType: 'account',
      entityId: id,
      metadata: { reason: input.duplicateOverrideReason, matchedOn: matches.map((match) => match.matchedOn) },
      ...context
    });
  }
  return created;
}

export async function editAccount(id: string, input: AccountInput, scope: PermissionScope, actor: { id: string; teamId: string | null }, req: Request): Promise<AccountView> {
  delete input.contacts;
  const current = await getAccount(id, scope, actor);
  if (!current.isActive) throw new AppError('Deactivated accounts cannot be edited', 409);
  const matches = await matchesFor(input, scope, actor, id);
  if (matches.length > 0 && !input.duplicateOverrideReason) throw new DuplicateAccountsError(matches);
  const owner = await resolveOwner(input, scope, actor);
  await executeTransaction((client) => updateAccount(id, input, actor.id, owner.id, owner.teamId, client));
  const updated = await getAccount(id, scope, actor);
  const context = requestContext(req);
  await recordAudit({
    actorUserId: actor.id,
    action: 'account.updated',
    entityType: 'account',
    entityId: id,
    metadata: { before: auditSnapshot(current), after: auditSnapshot(updated) },
    ...context
  });
  if (current.ownerUserId !== updated.ownerUserId) {
    await recordAudit({
      actorUserId: actor.id,
      action: 'account.ownership_changed',
      entityType: 'account',
      entityId: id,
      metadata: { from: current.ownerUserId, to: updated.ownerUserId },
      ...context
    });
  }
  return updated;
}

export async function changeStatus(id: string, status: AccountStatus, scope: PermissionScope, actor: { id: string; teamId: string | null }, req: Request): Promise<AccountView> {
  const current = await getAccount(id, scope, actor);
  const allowed = NEXT_STATUS[current.lifecycleStatus] ?? [];
  if (!allowed.includes(status)) throw new AppError('That status change is not allowed', 400);
  await executeTransaction((client) => updateStatus(id, status, actor.id, client));
  const updated = await getAccount(id, scope, actor);
  await recordAudit({
    actorUserId: actor.id,
    action: 'account.status_changed',
    entityType: 'account',
    entityId: id,
    metadata: { from: current.lifecycleStatus, to: status },
    ...requestContext(req)
  });
  return updated;
}

export async function retireAccount(id: string, scope: PermissionScope, actor: { id: string; teamId: string | null }, req: Request): Promise<AccountView> {
  const current = await getAccount(id, scope, actor);
  if (!current.isActive) throw new AppError('This account is already inactive', 409);
  await executeTransaction((client) => deactivateAccount(id, actor.id, client));
  const updated = await getAccount(id, scope, actor);
  await recordAudit({
    actorUserId: actor.id,
    action: 'account.deactivated',
    entityType: 'account',
    entityId: id,
    metadata: { accountCode: updated.accountCode, from: current.lifecycleStatus },
    ...requestContext(req)
  });
  return updated;
}
