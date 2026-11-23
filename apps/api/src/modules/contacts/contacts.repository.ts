import { PoolClient } from 'pg';
import { ContactInput } from '@packages/validation';
import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { scopeClause } from '../accounts/accounts.repository';

export type ContactRow = {
  id: string;
  account_id: string;
  account_name: string;
  account_code: string;
  full_name: string;
  designation: string | null;
  department: string | null;
  email: string | null;
  mobile: string | null;
  whatsapp_number: string | null;
  buying_role: string | null;
  is_primary: boolean;
  notes: string | null;
  is_active: boolean;
  email_key: string | null;
  mobile_key: string | null;
  whatsapp_key: string | null;
  owner_user_id: string;
  team_id: string | null;
  created_by: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
  deactivated_at: Date | null;
};

export type ContactDuplicateRow = Pick<ContactRow, 'id' | 'full_name' | 'account_id' | 'account_name' | 'email_key' | 'mobile_key' | 'whatsapp_key' | 'owner_user_id' | 'team_id'>;

const SELECT_CONTACT = `
  SELECT c.id, c.account_id, a.display_name AS account_name, a.account_code,
         c.full_name, c.designation, c.department, c.email, c.mobile, c.whatsapp_number,
         c.buying_role, c.is_primary, c.notes, c.is_active, c.email_key, c.mobile_key, c.whatsapp_key,
         a.owner_user_id, a.team_id, c.created_by, c.updated_by, c.created_at, c.updated_at, c.deactivated_at
  FROM contacts c
  JOIN accounts a ON a.id = c.account_id
`;

const SORTS: Record<string, string> = {
  fullName: 'c.full_name',
  accountName: 'a.display_name',
  buyingRole: 'c.buying_role',
  createdAt: 'c.created_at',
  updatedAt: 'c.updated_at'
};

export async function listContacts(options: {
  scope: PermissionScope;
  actor: { id: string; teamId: string | null };
  q?: string;
  accountId?: string;
  buyingRole?: string;
  isActive?: boolean;
  page: number;
  pageSize: number;
  sort: string;
  direction: 'asc' | 'desc';
}): Promise<{ rows: ContactRow[]; total: number }> {
  const params: unknown[] = [];
  const where = [scopeClause(options.scope, options.actor, params)];
  if (options.q) {
    params.push(`%${options.q}%`);
    const ref = `$${params.length}`;
    where.push(`(c.full_name ILIKE ${ref} OR c.email ILIKE ${ref} OR c.mobile ILIKE ${ref} OR c.whatsapp_number ILIKE ${ref})`);
  }
  if (options.accountId) {
    params.push(options.accountId);
    where.push(`c.account_id = $${params.length}`);
  }
  if (options.buyingRole) {
    params.push(options.buyingRole);
    where.push(`c.buying_role = $${params.length}`);
  }
  if (options.isActive !== undefined) {
    params.push(options.isActive);
    where.push(`c.is_active = $${params.length}`);
  }
  const whereSql = where.join(' AND ');
  const total = await query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM contacts c JOIN accounts a ON a.id = c.account_id WHERE ${whereSql}`,
    params
  );
  const sort = SORTS[options.sort] ?? 'c.created_at';
  const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
  params.push(options.pageSize, (options.page - 1) * options.pageSize);
  const rows = await query<ContactRow>(
    `${SELECT_CONTACT} WHERE ${whereSql} ORDER BY ${sort} ${direction} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { rows: rows.rows, total: parseInt(total.rows[0].count, 10) };
}

export async function findContact(id: string, scope: PermissionScope, actor: { id: string; teamId: string | null }): Promise<ContactRow | undefined> {
  const params: unknown[] = [id];
  const result = await query<ContactRow>(
    `${SELECT_CONTACT} WHERE c.id = $1 AND ${scopeClause(scope, actor, params)}`,
    params
  );
  return result.rows[0];
}

export async function findContactDuplicates(input: ContactInput, exceptId?: string): Promise<ContactDuplicateRow[]> {
  const params: unknown[] = [input.accountId, input.emailKey, input.mobileKey, input.whatsappKey];
  let except = '';
  if (exceptId) {
    params.push(exceptId);
    except = `AND c.id <> $${params.length}`;
  }
  const result = await query<ContactDuplicateRow>(
    `SELECT c.id, c.full_name, c.account_id, a.display_name AS account_name,
            c.email_key, c.mobile_key, c.whatsapp_key, a.owner_user_id, a.team_id
     FROM contacts c
     JOIN accounts a ON a.id = c.account_id
     WHERE c.account_id = $1
       AND c.is_active = TRUE
       AND (
         ($2::text IS NOT NULL AND c.email_key = $2)
         OR ($3::text IS NOT NULL AND (c.mobile_key = $3 OR c.whatsapp_key = $3))
         OR ($4::text IS NOT NULL AND (c.mobile_key = $4 OR c.whatsapp_key = $4))
       )
       ${except}`,
    params
  );
  return result.rows;
}

export async function lockAccounts(
  client: PoolClient,
  ids: string[],
  scope: PermissionScope,
  actor: { id: string; teamId: string | null }
): Promise<Map<string, { id: string; is_active: boolean }>> {
  const found = new Map<string, { id: string; is_active: boolean }>();
  for (const id of [...new Set(ids)].sort()) {
    const params: unknown[] = [id];
    const result = await client.query<{ id: string; is_active: boolean }>(
      `SELECT a.id, a.is_active FROM accounts a WHERE a.id = $1 AND ${scopeClause(scope, actor, params)} FOR UPDATE OF a`,
      params
    );
    if (result.rows[0]) found.set(id, result.rows[0]);
  }
  return found;
}

export async function clearPrimary(client: PoolClient, accountId: string, actorId: string, exceptId?: string): Promise<void> {
  await client.query(
    `UPDATE contacts
     SET is_primary = FALSE, updated_by = $3, updated_at = CURRENT_TIMESTAMP
     WHERE account_id = $1 AND is_primary = TRUE AND is_active = TRUE AND ($2::uuid IS NULL OR id <> $2)`,
    [accountId, exceptId ?? null, actorId]
  );
}

export async function insertContact(input: ContactInput, actorId: string, client: PoolClient): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO contacts (
       account_id, full_name, designation, department, email, mobile, whatsapp_number,
       buying_role, is_primary, notes, email_key, mobile_key, whatsapp_key, created_by, updated_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)
     RETURNING id`,
    [
      input.accountId, input.fullName, input.designation, input.department, input.email, input.mobile,
      input.whatsappNumber, input.buyingRole, input.isPrimary, input.notes, input.emailKey,
      input.mobileKey, input.whatsappKey, actorId
    ]
  );
  return result.rows[0].id;
}

export async function updateContact(id: string, input: ContactInput, actorId: string, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE contacts SET
       account_id = $2, full_name = $3, designation = $4, department = $5, email = $6, mobile = $7,
       whatsapp_number = $8, buying_role = $9, is_primary = $10, notes = $11, email_key = $12,
       mobile_key = $13, whatsapp_key = $14, updated_by = $15, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [
      id, input.accountId, input.fullName, input.designation, input.department, input.email, input.mobile,
      input.whatsappNumber, input.buyingRole, input.isPrimary, input.notes, input.emailKey,
      input.mobileKey, input.whatsappKey, actorId
    ]
  );
}

export async function deactivateContact(id: string, actorId: string, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE contacts
     SET is_primary = FALSE, is_active = FALSE, deactivated_at = CURRENT_TIMESTAMP,
         updated_by = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND is_active = TRUE`,
    [id, actorId]
  );
}
