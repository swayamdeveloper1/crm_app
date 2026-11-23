import { PoolClient } from 'pg';
import { EnquiryInput, EnquiryStatus } from '@packages/validation';
import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { scopeClause } from '../accounts/accounts.repository';

type Actor = { id: string; teamId: string | null };

export type EnquiryRow = {
  id: string;
  enquiry_no: string;
  account_id: string;
  account_name: string;
  account_code: string;
  contact_id: string | null;
  contact_name: string | null;
  project_id: string | null;
  project_name: string | null;
  project_code: string | null;
  source_id: string;
  source_label: string;
  category_id: string;
  category_label: string;
  title: string;
  requirement: string;
  product_interest: string | null;
  priority: string;
  owner_user_id: string;
  owner_name: string;
  team_id: string | null;
  team_name: string | null;
  received_date: string;
  requested_response_date: string | null;
  next_follow_up_at: Date | null;
  next_action_waived_reason: string | null;
  status: string;
  close_reason_id: string | null;
  close_reason_label: string | null;
  converted_at: Date | null;
  opportunity_id: string | null;
  expected_value: string | null;
  currency_code: string | null;
  created_by: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
};

export type EnquiryMatch = { id: string; enquiry_no: string; title: string };
export type ReferenceRow = { id: string; code: string; label: string };
export type LockedAccount = { id: string; is_active: boolean };
export type LockedContact = { id: string; account_id: string; is_active: boolean };
export type LockedProject = { id: string; account_id: string; is_active: boolean };
export type LockedEnquiry = {
  id: string;
  enquiry_no: string;
  account_id: string;
  contact_id: string | null;
  project_id: string | null;
  owner_user_id: string;
  status: string;
  expected_value: string | null;
  currency_code: string | null;
};

const SELECT_ENQUIRY = `
  SELECT e.id, e.enquiry_no, e.account_id, a.display_name AS account_name, a.account_code,
         e.contact_id, c.full_name AS contact_name, e.project_id, p.name AS project_name, p.project_code,
         e.source_id, s.label AS source_label, e.category_id, cat.label AS category_label,
         e.title, e.requirement, e.product_interest, e.priority, e.owner_user_id, u.full_name AS owner_name,
         e.team_id, t.name AS team_name, e.received_date::text, e.requested_response_date::text,
         e.next_follow_up_at, e.next_action_waived_reason, e.status, e.close_reason_id, r.label AS close_reason_label,
         e.converted_at, e.opportunity_id, e.expected_value::text, e.currency_code, e.created_by, e.updated_by, e.created_at, e.updated_at
  FROM enquiries e
  JOIN accounts a ON a.id = e.account_id
  JOIN users u ON u.id = e.owner_user_id
  JOIN enquiry_sources s ON s.id = e.source_id
  JOIN enquiry_categories cat ON cat.id = e.category_id
  LEFT JOIN teams t ON t.id = e.team_id
  LEFT JOIN contacts c ON c.id = e.contact_id
  LEFT JOIN projects p ON p.id = e.project_id
  LEFT JOIN enquiry_close_reasons r ON r.id = e.close_reason_id
`;

const SORTS: Record<string, string> = {
  enquiryNo: 'e.enquiry_no',
  title: 'e.title',
  status: 'e.status',
  priority: 'e.priority',
  receivedDate: 'e.received_date',
  nextFollowUpAt: 'e.next_follow_up_at',
  createdAt: 'e.created_at'
};

export async function listEnquiries(options: {
  scope: PermissionScope;
  actor: Actor;
  q?: string;
  accountId?: string;
  contactId?: string;
  projectId?: string;
  status?: string;
  sourceId?: string;
  categoryId?: string;
  priority?: string;
  ownerId?: string;
  receivedFrom?: string;
  receivedTo?: string;
  page: number;
  pageSize: number;
  sort: string;
  direction: 'asc' | 'desc';
}): Promise<{ rows: EnquiryRow[]; total: number }> {
  const params: unknown[] = [];
  const where = [scopeClause(options.scope, options.actor, params, 'e')];
  if (options.q) {
    params.push(`%${options.q}%`);
    const ref = `$${params.length}`;
    where.push(`(e.enquiry_no ILIKE ${ref} OR e.title ILIKE ${ref})`);
  }
  const equals: Array<[string | undefined, string]> = [
    [options.accountId, 'e.account_id'],
    [options.contactId, 'e.contact_id'],
    [options.projectId, 'e.project_id'],
    [options.status, 'e.status'],
    [options.sourceId, 'e.source_id'],
    [options.categoryId, 'e.category_id'],
    [options.priority, 'e.priority'],
    [options.ownerId, 'e.owner_user_id']
  ];
  for (const [value, column] of equals) {
    if (!value) continue;
    params.push(value);
    where.push(`${column} = $${params.length}`);
  }
  if (options.receivedFrom) {
    params.push(options.receivedFrom);
    where.push(`e.received_date >= $${params.length}`);
  }
  if (options.receivedTo) {
    params.push(options.receivedTo);
    where.push(`e.received_date <= $${params.length}`);
  }
  const whereSql = where.join(' AND ');
  const total = await query<{ count: string }>(`SELECT COUNT(*) AS count FROM enquiries e WHERE ${whereSql}`, params);
  const sort = SORTS[options.sort] ?? 'e.created_at';
  const direction = options.direction === 'asc' ? 'ASC' : 'DESC';
  params.push(options.pageSize, (options.page - 1) * options.pageSize);
  const rows = await query<EnquiryRow>(
    `${SELECT_ENQUIRY} WHERE ${whereSql} ORDER BY ${sort} ${direction} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { rows: rows.rows, total: parseInt(total.rows[0].count, 10) };
}

export async function findEnquiry(id: string, scope: PermissionScope, actor: Actor): Promise<EnquiryRow | undefined> {
  const params: unknown[] = [id];
  const result = await query<EnquiryRow>(
    `${SELECT_ENQUIRY} WHERE e.id = $1 AND ${scopeClause(scope, actor, params, 'e')}`,
    params
  );
  return result.rows[0];
}

export async function findTitleMatches(accountId: string, titleKey: string, exceptId?: string, client?: PoolClient): Promise<EnquiryMatch[]> {
  const params: unknown[] = [accountId, titleKey];
  let except = '';
  if (exceptId) {
    params.push(exceptId);
    except = `AND e.id <> $${params.length}`;
  }
  const sql = `SELECT e.id, e.enquiry_no, e.title
     FROM enquiries e
     WHERE e.account_id = $1 AND e.title_key = $2
       AND e.status NOT IN ('NOT_QUALIFIED', 'CONVERTED', 'CLOSED')
       ${except}
     ORDER BY e.enquiry_no ASC, e.id ASC`;
  const result = client
    ? await client.query<EnquiryMatch>(sql, params)
    : await query<EnquiryMatch>(sql, params);
  return result.rows;
}

export async function listReferences(table: 'enquiry_sources' | 'enquiry_categories' | 'enquiry_close_reasons'): Promise<ReferenceRow[]> {
  const result = await query<ReferenceRow>(`SELECT id, code, label FROM ${table} WHERE is_active = TRUE ORDER BY label ASC`);
  return result.rows;
}

export async function readEnquiryAccountId(client: PoolClient, id: string): Promise<string | undefined> {
  const result = await client.query<{ account_id: string }>('SELECT account_id FROM enquiries WHERE id = $1', [id]);
  return result.rows[0]?.account_id;
}

export async function lockAccountById(client: PoolClient, id: string): Promise<LockedAccount | undefined> {
  const result = await client.query<LockedAccount>('SELECT id, is_active FROM accounts WHERE id = $1 FOR UPDATE', [id]);
  return result.rows[0];
}

export async function lockAccount(client: PoolClient, id: string, scope: PermissionScope, actor: Actor): Promise<LockedAccount | undefined> {
  const params: unknown[] = [id];
  const result = await client.query<LockedAccount>(
    `SELECT a.id, a.is_active FROM accounts a WHERE a.id = $1 AND ${scopeClause(scope, actor, params, 'a')} FOR UPDATE OF a`,
    params
  );
  return result.rows[0];
}

export async function lockContactById(client: PoolClient, id: string): Promise<LockedContact | undefined> {
  const result = await client.query<LockedContact>(
    'SELECT id, account_id, is_active FROM contacts WHERE id = $1 FOR UPDATE',
    [id]
  );
  return result.rows[0];
}

export async function lockContact(client: PoolClient, id: string, scope: PermissionScope, actor: Actor): Promise<LockedContact | undefined> {
  const params: unknown[] = [id];
  const result = await client.query<LockedContact>(
    `SELECT c.id, c.account_id, c.is_active
     FROM contacts c JOIN accounts a ON a.id = c.account_id
     WHERE c.id = $1 AND ${scopeClause(scope, actor, params, 'a')}
     FOR UPDATE OF c`,
    params
  );
  return result.rows[0];
}

export async function lockProjectById(client: PoolClient, id: string): Promise<LockedProject | undefined> {
  const result = await client.query<LockedProject>(
    'SELECT id, account_id, is_active FROM projects WHERE id = $1 FOR UPDATE',
    [id]
  );
  return result.rows[0];
}

export async function lockProject(client: PoolClient, id: string, scope: PermissionScope, actor: Actor): Promise<LockedProject | undefined> {
  const params: unknown[] = [id];
  const result = await client.query<LockedProject>(
    `SELECT p.id, p.account_id, p.is_active
     FROM projects p JOIN accounts a ON a.id = p.account_id
     WHERE p.id = $1 AND ${scopeClause(scope, actor, params, 'p')} AND ${scopeClause(scope, actor, params, 'a')}
     FOR UPDATE OF p`,
    params
  );
  return result.rows[0];
}

export async function lockEnquiry(client: PoolClient, id: string, scope: PermissionScope, actor: Actor): Promise<LockedEnquiry | undefined> {
  const params: unknown[] = [id];
  const result = await client.query<LockedEnquiry>(
    `SELECT e.id, e.enquiry_no, e.account_id, e.contact_id, e.project_id, e.owner_user_id, e.status,
            e.expected_value::text, e.currency_code
     FROM enquiries e
     WHERE e.id = $1 AND ${scopeClause(scope, actor, params, 'e')}
     FOR UPDATE OF e`,
    params
  );
  return result.rows[0];
}

export async function activeReference(client: PoolClient, table: 'enquiry_sources' | 'enquiry_categories' | 'enquiry_close_reasons', id: string): Promise<boolean> {
  const result = await client.query(`SELECT 1 FROM ${table} WHERE id = $1 AND is_active = TRUE`, [id]);
  return result.rowCount === 1;
}

export async function currentCurrency(): Promise<string | null> {
  const result = await query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
  return result.rows[0]?.currency_code ?? null;
}

export async function organizationCurrency(client: PoolClient): Promise<string | undefined> {
  const result = await client.query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
  return result.rows[0]?.currency_code;
}

export async function insertEnquiry(input: EnquiryInput, actorId: string, ownerId: string, teamId: string | null, currencyCode: string | null, client: PoolClient): Promise<{ id: string; enquiryNo: string }> {
  const result = await client.query<{ id: string; enquiry_no: string }>(
    `INSERT INTO enquiries (
       enquiry_no, account_id, contact_id, project_id, source_id, category_id, title, title_key, requirement,
       product_interest, priority, owner_user_id, team_id, received_date, requested_response_date,
       next_follow_up_at, next_action_waived_reason, expected_value, currency_code, created_by, updated_by
     ) VALUES (
       'ENQ-' || lpad(nextval('enquiry_no_seq')::text, 6, '0'),
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19
     ) RETURNING id, enquiry_no`,
    [
      input.accountId, input.contactId, input.projectId, input.sourceId, input.categoryId, input.title, input.titleKey,
      input.requirement, input.productInterest, input.priority, ownerId, teamId, input.receivedDate,
      input.requestedResponseDate, input.nextFollowUpAt, input.nextActionWaivedReason, input.expectedValue, currencyCode, actorId
    ]
  );
  return { id: result.rows[0].id, enquiryNo: result.rows[0].enquiry_no };
}

export async function updateEnquiry(id: string, input: EnquiryInput, actorId: string, ownerId: string, teamId: string | null, currencyCode: string | null, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE enquiries SET
       account_id = $2, contact_id = $3, project_id = $4, source_id = $5, category_id = $6, title = $7, title_key = $8,
       requirement = $9, product_interest = $10, priority = $11, owner_user_id = $12, team_id = $13,
       received_date = $14, requested_response_date = $15, next_follow_up_at = $16, next_action_waived_reason = $17,
       expected_value = $18, currency_code = $19, updated_by = $20, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [
      id, input.accountId, input.contactId, input.projectId, input.sourceId, input.categoryId, input.title, input.titleKey,
      input.requirement, input.productInterest, input.priority, ownerId, teamId, input.receivedDate,
      input.requestedResponseDate, input.nextFollowUpAt, input.nextActionWaivedReason, input.expectedValue, currencyCode, actorId
    ]
  );
}

export async function updateEnquiryStatus(id: string, status: EnquiryStatus, closeReasonId: string | null, actorId: string, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE enquiries SET status = $2, close_reason_id = $3, updated_by = $4, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [id, status, closeReasonId, actorId]
  );
}
