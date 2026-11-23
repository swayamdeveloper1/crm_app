import { PoolClient } from 'pg';
import { AccountInput } from '@packages/validation';
import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';

export type AccountRow = {
  id: string;
  account_code: string;
  legal_name: string;
  display_name: string;
  account_type: string | null;
  account_type_id: string | null;
  industry: string | null;
  industry_id: string | null;
  lifecycle_status: string;
  website: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  alternate_phone: string | null;
  gst_number: string | null;
  billing_line1: string | null;
  billing_line2: string | null;
  shipping_line1: string | null;
  shipping_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country_code: string | null;
  owner_user_id: string;
  owner_name: string;
  team_id: string | null;
  team_name: string | null;
  notes: string | null;
  is_active: boolean;
  created_by: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
  deactivated_at: Date | null;
};

export type DuplicateRow = Pick<AccountRow, 'id' | 'account_code' | 'display_name' | 'owner_user_id' | 'team_id'> & {
  legal_name_key: string;
  display_name_key: string;
  email_key: string | null;
  phone_key: string | null;
  alt_phone_key: string | null;
  gst_key: string | null;
  channel_email_keys: string[] | null;
  channel_phone_keys: string[] | null;
};

export type OwnerChoice = { id: string; name: string; teamId: string | null; teamName: string | null };

const SELECT_ACCOUNT = `
  SELECT a.id, a.account_code, a.legal_name, a.display_name, a.account_type, a.account_type_id, a.industry, a.industry_id,
         a.lifecycle_status, a.website, a.primary_email, a.primary_phone, a.alternate_phone,
         a.gst_number, a.billing_line1, a.billing_line2, a.shipping_line1, a.shipping_line2,
         a.city, a.state, a.postal_code, a.country_code, a.owner_user_id, u.full_name AS owner_name,
         a.team_id, t.name AS team_name, a.notes, a.is_active, a.created_by, a.updated_by,
         a.created_at, a.updated_at, a.deactivated_at
  FROM accounts a
  JOIN users u ON u.id = a.owner_user_id
  LEFT JOIN teams t ON t.id = a.team_id
`;

export function scopeClause(scope: PermissionScope, actor: { id: string; teamId: string | null }, params: unknown[], alias: 'a' | 'p' | 'e' | 'o' | 'v' | 'k' | 'q' | 'c' | 's' | 'i' | 'n' = 'a'): string {
  const table = alias === 'p' ? 'p' : alias === 'e' ? 'e' : alias === 'o' ? 'o' : alias === 'v' ? 'v' : alias === 'k' ? 'k' : alias === 'q' ? 'q' : alias === 'c' ? 'c' : alias === 's' ? 's' : alias === 'i' ? 'i' : alias === 'n' ? 'n' : 'a';
  if (scope === 'ALL') return 'TRUE';
  if (scope === 'OWN' || scope === 'ASSIGNED') {
    params.push(actor.id);
    const ref = `$${params.length}`;
    if (alias === 'k' || alias === 'c' || alias === 's') return `(${table}.owner_user_id = ${ref} OR ${table}.assignee_user_id = ${ref})`;
    return `${table}.owner_user_id = ${ref}`;
  }
  if (scope === 'TEAM') {
    if (!actor.teamId) return 'FALSE';
    params.push(actor.teamId, actor.id);
    const team = params.length - 1;
    const user = params.length;
    return `(${table}.team_id = $${team} OR ${table}.owner_user_id = $${user} OR ${table}.owner_user_id IN (
      SELECT user_id FROM team_members WHERE team_id = $${team}
      UNION SELECT id FROM users WHERE team_id = $${team}
    ))`;
  }
  if (scope === 'LINKED') return linkedClause(alias, actor, params);
  return 'FALSE';
}

function linkedClause(alias: 'a' | 'p' | 'e' | 'o' | 'v' | 'k' | 'q' | 'c' | 's' | 'i' | 'n', actor: { id: string }, params: unknown[]): string {
  params.push(actor.id);
  const user = `$${params.length}`;
  const assigned = `(assignee_user_id = ${user} OR owner_user_id = ${user})`;
  if (alias === 'a') {
    return `(EXISTS (SELECT 1 FROM complaints WHERE account_id = a.id AND ${assigned})
      OR EXISTS (SELECT 1 FROM visits WHERE account_id = a.id AND ${assigned})
      OR EXISTS (SELECT 1 FROM tasks WHERE account_id = a.id AND ${assigned}))`;
  }
  if (alias === 'p') {
    return `(EXISTS (SELECT 1 FROM complaints WHERE project_id = p.id AND ${assigned})
      OR EXISTS (SELECT 1 FROM visits WHERE project_id = p.id AND ${assigned})
      OR EXISTS (SELECT 1 FROM tasks WHERE project_id = p.id AND ${assigned}))`;
  }
  if (alias === 'c') {
    return `EXISTS (SELECT 1 FROM accounts linked_account WHERE linked_account.id = c.account_id AND linked_account.owner_user_id = ${user})`;
  }
  return 'FALSE';
}

export async function findDuplicateRows(input: AccountInput, exceptId?: string): Promise<DuplicateRow[]> {
  const emailKeys = input.channels?.filter((row) => row.channelType === 'EMAIL').map((row) => row.valueKey) ?? (input.emailKey ? [input.emailKey] : []);
  const phoneKeys = input.channels?.filter((row) => row.channelType === 'PHONE').map((row) => row.valueKey) ?? [input.phoneKey, input.altPhoneKey].filter((key): key is string => Boolean(key));
  const params: unknown[] = [
    input.legalNameKey,
    input.displayNameKey,
    input.emailKey,
    input.phoneKey,
    input.altPhoneKey,
    input.gstKey,
    emailKeys,
    phoneKeys
  ];
  let except = '';
  if (exceptId) {
    params.push(exceptId);
    except = `AND a.id <> $${params.length}`;
  }
  const result = await query<DuplicateRow>(
    `SELECT a.id, a.account_code, a.display_name, a.owner_user_id, a.team_id,
            a.legal_name_key, a.display_name_key, a.email_key, a.phone_key, a.alt_phone_key, a.gst_key,
            COALESCE((SELECT array_agg(c.value_key) FROM account_channels c WHERE c.account_id = a.id AND c.channel_type = 'EMAIL'), '{}') AS channel_email_keys,
            COALESCE((SELECT array_agg(c.value_key) FROM account_channels c WHERE c.account_id = a.id AND c.channel_type = 'PHONE'), '{}') AS channel_phone_keys
     FROM accounts a
     WHERE (
       a.legal_name_key = $1 OR a.display_name_key = $1 OR a.legal_name_key = $2 OR a.display_name_key = $2
       OR ($3::text IS NOT NULL AND a.email_key = $3)
       OR ($4::text IS NOT NULL AND (a.phone_key = $4 OR a.alt_phone_key = $4))
       OR ($5::text IS NOT NULL AND (a.phone_key = $5 OR a.alt_phone_key = $5))
       OR ($6::text IS NOT NULL AND a.gst_key = $6)
       OR EXISTS (
         SELECT 1 FROM account_channels c
         WHERE c.account_id = a.id
           AND ((c.channel_type = 'EMAIL' AND c.value_key = ANY($7::text[]))
             OR (c.channel_type = 'PHONE' AND c.value_key = ANY($8::text[])))
       )
     ) ${except}`,
    params
  );
  return result.rows;
}

const SORTS: Record<string, string> = {
  accountCode: 'a.account_code',
  displayName: 'a.display_name',
  city: 'a.city',
  lifecycleStatus: 'a.lifecycle_status',
  createdAt: 'a.created_at',
  updatedAt: 'a.updated_at'
};

export async function listAccounts(options: {
  scope: PermissionScope;
  actor: { id: string; teamId: string | null };
  q?: string;
  lifecycleStatus?: string;
  isActive?: boolean;
  ownerId?: string;
  page: number;
  pageSize: number;
  sort: string;
  direction: 'asc' | 'desc';
}): Promise<{ rows: AccountRow[]; total: number }> {
  const params: unknown[] = [];
  const where = [scopeClause(options.scope, options.actor, params)];
  if (options.q) {
    params.push(`%${options.q}%`);
    const ref = `$${params.length}`;
    where.push(`(a.account_code ILIKE ${ref} OR a.legal_name ILIKE ${ref} OR a.display_name ILIKE ${ref} OR a.primary_email ILIKE ${ref} OR a.city ILIKE ${ref} OR EXISTS (SELECT 1 FROM account_channels c WHERE c.account_id = a.id AND c.value ILIKE ${ref}))`);
  }
  if (options.lifecycleStatus) {
    params.push(options.lifecycleStatus);
    where.push(`a.lifecycle_status = $${params.length}`);
  }
  if (options.isActive !== undefined) {
    params.push(options.isActive);
    where.push(`a.is_active = $${params.length}`);
  }
  if (options.ownerId) {
    params.push(options.ownerId);
    where.push(`a.owner_user_id = $${params.length}`);
  }
  const whereSql = where.join(' AND ');
  const total = await query<{ count: string }>(`SELECT COUNT(*) AS count FROM accounts a WHERE ${whereSql}`, params);
  const sort = SORTS[options.sort] ?? 'a.created_at';
  const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
  params.push(options.pageSize, (options.page - 1) * options.pageSize);
  const rows = await query<AccountRow>(
    `${SELECT_ACCOUNT} WHERE ${whereSql} ORDER BY ${sort} ${direction} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { rows: rows.rows, total: parseInt(total.rows[0].count, 10) };
}

export async function findAccount(id: string, scope: PermissionScope, actor: { id: string; teamId: string | null }): Promise<AccountRow | undefined> {
  const params: unknown[] = [id];
  const result = await query<AccountRow>(
    `${SELECT_ACCOUNT} WHERE a.id = $1 AND ${scopeClause(scope, actor, params)}`,
    params
  );
  return result.rows[0];
}

async function applyClassification(client: PoolClient, input: AccountInput): Promise<void> {
  if (input.accountTypeId) {
    const row = await client.query<{ label: string }>(`SELECT label FROM account_types WHERE id = $1 AND is_active = TRUE`, [input.accountTypeId]);
    if (!row.rows[0]) throw new AppError('Choose an active account type', 400);
    input.accountType = row.rows[0].label;
  }
  if (input.industryId) {
    const row = await client.query<{ label: string }>(`SELECT label FROM industries WHERE id = $1 AND is_active = TRUE`, [input.industryId]);
    if (!row.rows[0]) throw new AppError('Choose an active industry', 400);
    input.industry = row.rows[0].label;
  }
}

export async function insertAccount(input: AccountInput, actorId: string, ownerId: string, teamId: string | null, client: PoolClient): Promise<string> {
  await applyClassification(client, input);
  const result = await client.query<{ id: string }>(
    `INSERT INTO accounts (
       account_code, legal_name, display_name, account_type, industry, website, gst_number,
       primary_email, primary_phone, alternate_phone, billing_line1, billing_line2,
       shipping_line1, shipping_line2, city, state, postal_code, country_code,
       owner_user_id, team_id, notes, legal_name_key, display_name_key, email_key,
       phone_key, alt_phone_key, gst_key, industry_id, account_type_id, created_by, updated_by
     ) VALUES (
       'ACC-' || lpad(nextval('account_code_seq')::text, 6, '0'),
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
       $21,$22,$23,$24,$25,$26,$27,$28,$29,$29
     ) RETURNING id`,
    [
      input.legalName, input.displayName, input.accountType, input.industry, input.website, input.gstNumber,
      input.primaryEmail, input.primaryPhone, input.alternatePhone, input.billingLine1, input.billingLine2,
      input.shippingLine1, input.shippingLine2, input.city, input.state, input.postalCode, input.countryCode,
      ownerId, teamId, input.notes, input.legalNameKey, input.displayNameKey, input.emailKey,
      input.phoneKey, input.altPhoneKey, input.gstKey, input.industryId, input.accountTypeId, actorId
    ]
  );
  if (input.channels) await replaceAccountChannels(result.rows[0].id, input.channels, client);
  return result.rows[0].id;
}

export async function replaceAccountChannels(accountId: string, channels: NonNullable<AccountInput['channels']>, client: PoolClient): Promise<void> {
  await client.query(`DELETE FROM account_channels WHERE account_id = $1`, [accountId]);
  for (let index = 0; index < channels.length; index += 1) {
    const channel = channels[index];
    await client.query(
      `INSERT INTO account_channels (account_id, channel_type, contact_name, value, value_key, sort_order) VALUES ($1, $2, $3, $4, $5, $6)`,
      [accountId, channel.channelType, channel.contactName, channel.value, channel.valueKey, index]
    );
  }
}

export async function listAccountChannels(accountId: string): Promise<Array<{ channelType: 'EMAIL' | 'PHONE'; contactName: string | null; value: string }>> {
  const result = await query<{ channel_type: 'EMAIL' | 'PHONE'; contact_name: string | null; value: string }>(
    `SELECT channel_type, contact_name, value FROM account_channels WHERE account_id = $1 ORDER BY sort_order, created_at`,
    [accountId]
  );
  return result.rows.map((row) => ({ channelType: row.channel_type, contactName: row.contact_name, value: row.value }));
}

export async function updateAccount(id: string, input: AccountInput, actorId: string, ownerId: string, teamId: string | null, client: PoolClient): Promise<void> {
  await applyClassification(client, input);
  await client.query(
    `UPDATE accounts SET
       legal_name = $2, display_name = $3, account_type = $4, industry = $5, website = $6, gst_number = $7,
       primary_email = $8, primary_phone = $9, alternate_phone = $10, billing_line1 = $11, billing_line2 = $12,
       shipping_line1 = $13, shipping_line2 = $14, city = $15, state = $16, postal_code = $17, country_code = $18,
       owner_user_id = $19, team_id = $20, notes = $21, legal_name_key = $22, display_name_key = $23,
       email_key = $24, phone_key = $25, alt_phone_key = $26, gst_key = $27, industry_id = $28, account_type_id = $29,
       updated_by = $30, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [
      id, input.legalName, input.displayName, input.accountType, input.industry, input.website, input.gstNumber,
      input.primaryEmail, input.primaryPhone, input.alternatePhone, input.billingLine1, input.billingLine2,
      input.shippingLine1, input.shippingLine2, input.city, input.state, input.postalCode, input.countryCode,
      ownerId, teamId, input.notes, input.legalNameKey, input.displayNameKey, input.emailKey,
      input.phoneKey, input.altPhoneKey, input.gstKey, input.industryId, input.accountTypeId, actorId
    ]
  );
  if (input.channels) await replaceAccountChannels(id, input.channels, client);
}

export async function updateStatus(id: string, status: string, actorId: string, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE accounts SET lifecycle_status = $2, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [id, status, actorId]
  );
}

export async function deactivateAccount(id: string, actorId: string, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE accounts
     SET is_active = FALSE, lifecycle_status = 'INACTIVE', deactivated_at = CURRENT_TIMESTAMP,
         updated_by = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [id, actorId]
  );
}

export async function findActiveUser(id: string): Promise<{ id: string; team_id: string | null } | undefined> {
  const result = await query<{ id: string; team_id: string | null }>(
    'SELECT id, team_id FROM users WHERE id = $1 AND is_active = TRUE',
    [id]
  );
  return result.rows[0];
}

export async function listOwnerChoices(scope: PermissionScope, actor: { id: string; teamId: string | null }): Promise<OwnerChoice[]> {
  const params: unknown[] = [];
  let where = 'u.is_active = TRUE';
  if (scope === 'OWN') {
    params.push(actor.id);
    where += ` AND u.id = $${params.length}`;
  } else if (scope === 'TEAM') {
    if (!actor.teamId) return [];
    params.push(actor.teamId, actor.id);
    where += ` AND (u.team_id = $1 OR u.id = $2 OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $1))`;
  } else if (scope !== 'ALL') {
    return [];
  }
  const result = await query<{ id: string; name: string; team_id: string | null; team_name: string | null }>(
    `SELECT u.id, u.full_name AS name, u.team_id, t.name AS team_name
     FROM users u LEFT JOIN teams t ON t.id = u.team_id
     WHERE ${where}
     ORDER BY u.full_name ASC`,
    params
  );
  return result.rows.map((row) => ({ id: row.id, name: row.name, teamId: row.team_id, teamName: row.team_name }));
}
