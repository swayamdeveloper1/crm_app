import { Request } from 'express';
import { PoolClient } from 'pg';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { query } from '../../config/database';
import { requestContext } from '../audit/audit.service';
import { insertAudit } from '../audit/audit.repository';
import { findActiveUser, listOwnerChoices, scopeClause } from '../accounts/accounts.repository';
import { pageWindow } from '../../utils/pagination';

type Actor = { id: string; teamId: string | null };

function audit(client: PoolClient, req: Request, actorId: string, action: string, entityType: string, entityId: string, metadata: Record<string, unknown>) {
  return insertAudit({ actorUserId: actorId, action, entityType, entityId, metadata, ...requestContext(req) }, client);
}

async function assigneeFor(scope: PermissionScope, actor: Actor, requested: string | null) {
  if (scope === 'OWN' || scope === 'ASSIGNED') {
    if (requested && requested !== actor.id) throw new AppError('You can only assign this record to yourself', 403);
    const self = await findActiveUser(actor.id);
    if (!self) throw new AppError('Your account is not active', 403);
    return self;
  }
  const person = await findActiveUser(requested || actor.id);
  if (!person) throw new AppError('Choose an active employee', 400);
  const allowed = await listOwnerChoices(scope, actor);
  if (!allowed.some((choice) => choice.id === person.id)) throw new AppError('That employee is outside your team', 403);
  return person;
}

async function assertSameAccount(
  client: PoolClient,
  accountId: string,
  links: { contactId?: string | null; projectId?: string | null; enquiryId?: string | null; opportunityId?: string | null; complaintId?: string | null; visitId?: string | null; activityId?: string | null },
  requireActive = true
) {
  const account = await client.query(`SELECT id, is_active FROM accounts WHERE id = $1`, [accountId]);
  if (!account.rows[0] || (requireActive && !account.rows[0].is_active)) throw new AppError('Choose an active account', 400);
  const checks: Array<[string | null | undefined, string, string]> = [
    [links.contactId, 'contacts', 'Choose an active contact on this account'],
    [links.projectId, 'projects', 'Choose an active project on this account'],
    [links.enquiryId, 'enquiries', 'Choose an enquiry on this account'],
    [links.opportunityId, 'opportunities', 'Choose an opportunity on this account'],
    [links.complaintId, 'complaints', 'Choose a complaint on this account'],
    [links.visitId, 'visits', 'Choose a visit on this account'],
    [links.activityId, 'activities', 'Choose an activity on this account']
  ];
  for (const [id, table, message] of checks) {
    if (!id) continue;
    const row = await client.query(`SELECT account_id FROM ${table} WHERE id = $1`, [id]);
    if (!row.rows[0] || row.rows[0].account_id !== accountId) throw new AppError(message, 400);
  }
}

const VISIT_SELECT = `
  SELECT s.*, a.display_name AS account_name, ct.full_name AS contact_name, p.name AS project_name,
         u.full_name AS assignee_name, owner.full_name AS owner_name
  FROM visits s
  JOIN accounts a ON a.id = s.account_id
  LEFT JOIN contacts ct ON ct.id = s.contact_id
  LEFT JOIN projects p ON p.id = s.project_id
  JOIN users u ON u.id = s.assignee_user_id
  JOIN users owner ON owner.id = s.owner_user_id
`;

function presentVisit(row: any) {
  return {
    id: row.id, accountId: row.account_id, accountName: row.account_name, contactId: row.contact_id, contactName: row.contact_name,
    projectId: row.project_id, projectName: row.project_name, enquiryId: row.enquiry_id, opportunityId: row.opportunity_id, complaintId: row.complaint_id,
    visitType: row.visit_type, status: row.status, assigneeUserId: row.assignee_user_id, assigneeName: row.assignee_name,
    ownerUserId: row.owner_user_id, ownerName: row.owner_name, plannedAt: row.planned_at, checkedInAt: row.checked_in_at, checkedOutAt: row.checked_out_at,
    latitude: row.latitude, longitude: row.longitude, locationLabel: row.location_label, locationCaptured: row.latitude != null && row.longitude != null,
    notes: row.notes, discussionSummary: row.discussion_summary, outcome: row.outcome, nextAction: row.next_action,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

export async function listVisitAssignees(scope: PermissionScope, actor: Actor) {
  if (scope === 'OWN' || scope === 'ASSIGNED') {
    const self = await query<{ id: string; name: string; team_id: string | null; team_name: string | null }>(
      `SELECT u.id, u.full_name AS name, u.team_id, t.name AS team_name
       FROM users u LEFT JOIN teams t ON t.id = u.team_id
       WHERE u.id = $1 AND u.is_active = TRUE`,
      [actor.id]
    );
    return self.rows.map((row) => ({ id: row.id, name: row.name, teamId: row.team_id, teamName: row.team_name }));
  }
  return listOwnerChoices(scope, actor);
}

export async function listVisits(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined>) {
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where = [scopeClause(scope, actor, params, 's')];
  if (filters.q) { params.push(`%${filters.q}%`); where.push(`(a.display_name ILIKE $${params.length} OR COALESCE(s.outcome, '') ILIKE $${params.length} OR COALESCE(s.notes, '') ILIKE $${params.length})`); }
  if (filters.status) { params.push(filters.status); where.push(`s.status = $${params.length}`); }
  if (filters.visitType) { params.push(filters.visitType); where.push(`s.visit_type = $${params.length}`); }
  if (filters.accountId) { params.push(filters.accountId); where.push(`s.account_id = $${params.length}`); }
  const whereSql = where.join(' AND ');
  const count = await query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM visits s JOIN accounts a ON a.id = s.account_id WHERE ${whereSql}`, params);
  const total = count.rows[0]?.total ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(
    `${VISIT_SELECT} WHERE ${whereSql} ORDER BY COALESCE(s.planned_at, s.created_at) DESC, s.id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: result.rows.map(presentVisit), page, pageSize, total, totalPages };
}

export async function getVisit(id: string, scope: PermissionScope, actor: Actor) {
  const params: unknown[] = [id];
  const result = await query(`${VISIT_SELECT} WHERE s.id = $1 AND ${scopeClause(scope, actor, params, 's')}`, params);
  if (!result.rows[0]) throw new AppError('Visit not found', 404);
  return presentVisit(result.rows[0]);
}

export async function createVisit(input: any, scope: PermissionScope, actor: Actor, req: Request) {
  const person = await assigneeFor(scope, actor, input.assigneeUserId);
  const status = input.mode === 'LOG' ? 'COMPLETED' : 'PLANNED';
  const id = await executeTransaction(async (client) => {
    await assertSameAccount(client, input.accountId, input);
    const created = await client.query(
      `INSERT INTO visits (
        account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, visit_type, status,
        assignee_user_id, owner_user_id, team_id, planned_at, checked_in_at, checked_out_at,
        latitude, longitude, location_label, notes, discussion_summary, outcome, next_action, created_by, updated_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::varchar,$9,$9,$10,$11, CASE WHEN $8::varchar = 'COMPLETED' THEN CURRENT_TIMESTAMP ELSE NULL END, CASE WHEN $8::varchar = 'COMPLETED' THEN CURRENT_TIMESTAMP ELSE NULL END, $12,$13,$14,$15,$16,$17,$18,$19,$19)
      RETURNING id`,
      [input.accountId, input.contactId, input.projectId, input.enquiryId, input.opportunityId, input.complaintId, input.visitType, status, person.id, person.team_id, input.plannedAt, input.latitude, input.longitude, input.locationLabel, input.notes, input.discussionSummary, input.outcome, input.nextAction, actor.id]
    );
    await audit(client, req, actor.id, 'visit.created', 'visit', created.rows[0].id, { visitType: input.visitType, status, accountId: input.accountId });
    return created.rows[0].id as string;
  });
  return getVisit(id, scope, actor);
}

export async function checkInVisit(id: string, input: any, scope: PermissionScope, actor: Actor, req: Request) {
  await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query(`SELECT s.id, s.status FROM visits s WHERE s.id = $1 AND ${scopeClause(scope, actor, params, 's')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Visit not found', 404);
    if (current.rows[0].status !== 'PLANNED') throw new AppError('Only a planned visit can be checked in', 409);
    await client.query(
      `UPDATE visits SET status = 'CHECKED_IN', checked_in_at = CURRENT_TIMESTAMP, latitude = $2, longitude = $3, location_label = COALESCE($4, location_label), updated_by = $5, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, input.latitude, input.longitude, input.locationLabel, actor.id]
    );
    await audit(client, req, actor.id, 'visit.checked_in', 'visit', id, { locationCaptured: input.latitude != null });
  });
  return getVisit(id, scope, actor);
}

export async function checkOutVisit(id: string, input: any, scope: PermissionScope, actor: Actor, req: Request) {
  await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query(`SELECT s.id, s.status FROM visits s WHERE s.id = $1 AND ${scopeClause(scope, actor, params, 's')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Visit not found', 404);
    if (current.rows[0].status !== 'CHECKED_IN') throw new AppError('Check in before checking out', 409);
    await client.query(
      `UPDATE visits SET status = 'COMPLETED', checked_out_at = CURRENT_TIMESTAMP, notes = COALESCE($2, notes), discussion_summary = COALESCE($3, discussion_summary), outcome = COALESCE($4, outcome), next_action = COALESCE($5, next_action), updated_by = $6, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, input.notes, input.discussionSummary, input.outcome, input.nextAction, actor.id]
    );
    await audit(client, req, actor.id, 'visit.checked_out', 'visit', id, { hasOutcome: Boolean(input.outcome) });
  });
  return getVisit(id, scope, actor);
}

export async function updateVisitOutcome(id: string, input: any, scope: PermissionScope, actor: Actor, req: Request) {
  await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query(`SELECT s.id FROM visits s WHERE s.id = $1 AND ${scopeClause(scope, actor, params, 's')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Visit not found', 404);
    await client.query(
      `UPDATE visits SET notes = COALESCE($2, notes), discussion_summary = COALESCE($3, discussion_summary), outcome = COALESCE($4, outcome), next_action = COALESCE($5, next_action), updated_by = $6, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, input.notes, input.discussionSummary, input.outcome, input.nextAction, actor.id]
    );
    await audit(client, req, actor.id, 'visit.updated', 'visit', id, { hasOutcome: Boolean(input.outcome) });
  });
  return getVisit(id, scope, actor);
}

export async function listInterestCategories() {
  const categories = await query(`SELECT id, code, label FROM interest_categories WHERE is_active = TRUE ORDER BY label`);
  const subs = await query(`SELECT id, category_id, label FROM interest_subcategories WHERE is_active = TRUE ORDER BY label`);
  return categories.rows.map((category: any) => ({
    id: category.id, code: category.code, label: category.label,
    subcategories: subs.rows.filter((row: any) => row.category_id === category.id).map((row: any) => ({ id: row.id, label: row.label }))
  }));
}

let cachedProductLink: { value: boolean; checkedAt: number } | null = null;

async function hasProductLinkColumn(): Promise<boolean> {
  const now = Date.now();
  if (process.env.NODE_ENV !== 'test' && cachedProductLink && (cachedProductLink.value || now - cachedProductLink.checkedAt < 30000)) {
    return cachedProductLink.value;
  }
  try {
    const res = await query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'product_interests' AND column_name = 'product_id' LIMIT 1`
    );
    const exists = res.rows.length > 0;
    if (process.env.NODE_ENV !== 'test') cachedProductLink = { value: exists, checkedAt: now };
    return exists;
  } catch {
    return false;
  }
}

function interestFrom(withProduct: boolean) {
  return `
  FROM product_interests i
  JOIN accounts a ON a.id = i.account_id
  JOIN interest_categories c ON c.id = i.category_id
  LEFT JOIN interest_subcategories s ON s.id = i.subcategory_id
  ${withProduct ? 'LEFT JOIN products prod ON prod.id = i.product_id' : ''}
  LEFT JOIN projects p ON p.id = i.project_id
  JOIN users u ON u.id = i.owner_user_id
`;
}

function interestSelectColumns(withProduct: boolean) {
  return withProduct
    ? `i.product_id, prod.code AS product_code, prod.name AS product_name, prod.default_price::text AS product_default_price,`
    : `NULL::uuid AS product_id, NULL::text AS product_code, NULL::text AS product_name, NULL::text AS product_default_price,`;
}

function interestFilters(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined>, withProduct: boolean) {
  const params: unknown[] = [];
  const where = [scopeClause(scope, actor, params, 'i')];
  if (filters.accountId) { params.push(filters.accountId); where.push(`i.account_id = $${params.length}`); }
  if (filters.categoryId) { params.push(filters.categoryId); where.push(`i.category_id = $${params.length}`); }
  if (filters.productId) {
    if (withProduct) { params.push(filters.productId); where.push(`i.product_id = $${params.length}`); }
    else where.push('1 = 0');
  }
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(
      withProduct
        ? `(a.display_name ILIKE $${params.length} OR COALESCE(prod.name, '') ILIKE $${params.length} OR COALESCE(prod.code, '') ILIKE $${params.length})`
        : `a.display_name ILIKE $${params.length}`
    );
  }
  return { params, whereSql: where.join(' AND ') };
}

export async function listInterests(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined>, withProduct?: boolean) {
  const linkProduct = withProduct ?? (await hasProductLinkColumn());
  const { page, pageSize } = pageWindow(filters);
  const { params, whereSql } = interestFilters(scope, actor, filters, linkProduct);
  const fromSql = interestFrom(linkProduct);
  const count = await query<{ total: number }>(`SELECT COUNT(*)::int AS total ${fromSql} WHERE ${whereSql}`, params);
  const total = count.rows[0]?.total ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const listParams = [...params, pageSize, (page - 1) * pageSize];
  const result = await query(
    `SELECT i.id, i.account_id, a.display_name AS account_name, a.account_type, a.industry, a.is_active AS account_is_active, i.project_id, p.name AS project_name,
            i.opportunity_id, i.category_id, c.label AS category_label, c.code AS category_code, i.subcategory_id, s.label AS subcategory_label,
            ${interestSelectColumns(linkProduct)}
            i.interest_level, i.activity_id, i.visit_id, i.updated_at, u.full_name AS recorded_by
     ${fromSql}
     WHERE ${whereSql} ORDER BY a.display_name ASC, c.label ASC, i.id ASC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );
  return { items: result.rows.map(presentInterest), page, pageSize, total, totalPages };
}

function presentInterest(row: any) {
  return {
    id: row.id, accountId: row.account_id, accountName: row.account_name, accountType: row.account_type, industry: row.industry,
    accountIsActive: row.account_is_active ?? true,
    projectId: row.project_id, projectName: row.project_name, opportunityId: row.opportunity_id,
    categoryId: row.category_id, categoryLabel: row.category_label, categoryCode: row.category_code,
    subcategoryId: row.subcategory_id, subcategoryLabel: row.subcategory_label,
    productId: row.product_id ?? null, productCode: row.product_code ?? null, productName: row.product_name ?? null,
    productDefaultPrice: row.product_default_price ?? null, interestLevel: row.interest_level,
    activityId: row.activity_id, visitId: row.visit_id, updatedAt: row.updated_at, recordedBy: row.recorded_by
  };
}

export async function interestSummary(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined> = {}) {
  const linkProduct = await hasProductLinkColumn();
  const listed = await listInterests(scope, actor, filters, linkProduct);
  const categories = await listInterestCategories();
  const { params, whereSql } = interestFilters(scope, actor, filters, linkProduct);
  const levels = await query<{ account_id: string; account_name: string; account_type: string | null; industry: string | null; account_is_active: boolean; code: string; rank: number }>(
    `SELECT i.account_id, a.display_name AS account_name, a.account_type, a.industry, a.is_active AS account_is_active, c.code,
            MAX(CASE i.interest_level WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 WHEN 'LOW' THEN 1 ELSE 0 END)::int AS rank
     FROM product_interests i
     JOIN accounts a ON a.id = i.account_id
     JOIN interest_categories c ON c.id = i.category_id
     ${linkProduct ? 'LEFT JOIN products prod ON prod.id = i.product_id' : ''}
     WHERE ${whereSql}
     GROUP BY i.account_id, a.display_name, a.account_type, a.industry, a.is_active, c.code
     ORDER BY a.display_name ASC, i.account_id ASC, c.code ASC`,
    params
  );
  const rankLabel = ['NONE', 'LOW', 'MEDIUM', 'HIGH'];
  const accounts = new Map<string, { accountId: string; accountName: string; accountType: string | null; industry: string | null; accountIsActive: boolean; levels: Record<string, string> }>();
  for (const row of levels.rows) {
    const current = accounts.get(row.account_id) ?? {
      accountId: row.account_id,
      accountName: row.account_name,
      accountType: row.account_type,
      industry: row.industry,
      accountIsActive: row.account_is_active ?? true,
      levels: {} as Record<string, string>
    };
    current.levels[row.code] = rankLabel[Number(row.rank)] ?? 'NONE';
    accounts.set(row.account_id, current);
  }
  const crossSell = [...accounts.values()]
    .filter((account) => account.accountIsActive !== false)
    .flatMap((account) => {
      const recorded = categories.filter((category) => account.levels[category.code] && account.levels[category.code] !== 'NONE');
      const gaps = categories.filter((category) => !account.levels[category.code] || account.levels[category.code] === 'NONE');
      if (!recorded.length || !gaps.length) return [];
      return [`${account.accountName} has recorded interest in ${recorded.map((category) => category.label).join(', ')} and no recorded interest in ${gaps.map((category) => category.label).join(', ')}.`];
    });
  return { categories, accounts: [...accounts.values()], crossSell, records: listed.items, page: listed.page, pageSize: listed.pageSize, total: listed.total, totalPages: listed.totalPages };
}

export async function saveInterest(input: any, scope: PermissionScope, actor: Actor, req: Request, id?: string) {
  const linkProduct = await hasProductLinkColumn();
  if (!linkProduct && input.productId) {
    throw new AppError('Linking a specific catalogue product requires database migration 031 to be applied first', 409);
  }
  const person = await assigneeFor(scope, actor, actor.id);
  const saved = await executeTransaction(async (client) => {
    await assertSameAccount(client, input.accountId, input, !id);
    const category = await client.query(`SELECT id FROM interest_categories WHERE id = $1 AND is_active = TRUE`, [input.categoryId]);
    if (!category.rows[0]) throw new AppError('Choose an active product category', 400);
    let subcategoryKey = '';
    if (input.subcategoryId) {
      const sub = await client.query(`SELECT label FROM interest_subcategories WHERE id = $1 AND category_id = $2 AND is_active = TRUE`, [input.subcategoryId, input.categoryId]);
      if (!sub.rows[0]) throw new AppError('Choose a subcategory in this category', 400);
      subcategoryKey = String(sub.rows[0].label).toLowerCase();
    } else if (linkProduct && input.productId) {
      subcategoryKey = `product:${input.productId}`;
    }
    let currentRow: { id: string; product_id: string | null } | null = null;
    if (id) {
      const params: unknown[] = [id];
      const current = await client.query<{ id: string; product_id?: string | null }>(
        linkProduct
          ? `SELECT i.id, i.product_id FROM product_interests i WHERE i.id = $1 AND ${scopeClause(scope, actor, params, 'i')} FOR UPDATE`
          : `SELECT i.id FROM product_interests i WHERE i.id = $1 AND ${scopeClause(scope, actor, params, 'i')} FOR UPDATE`,
        params
      );
      if (!current.rows[0]) throw new AppError('Product interest not found', 404);
      currentRow = { id: current.rows[0].id, product_id: current.rows[0].product_id ?? null };
    }
    if (linkProduct && input.productId) {
      const unchangedProduct = currentRow && currentRow.product_id === input.productId;
      const product = await client.query(
        unchangedProduct ? `SELECT id FROM products WHERE id = $1` : `SELECT id FROM products WHERE id = $1 AND is_active = TRUE`,
        [input.productId]
      );
      if (!product.rows[0]) throw new AppError('Choose an active catalogue product', 400);
    }
    if (id) {
      try {
        if (linkProduct) {
          await client.query(
            `UPDATE product_interests SET project_id = $2, opportunity_id = $3, category_id = $4, subcategory_id = $5, product_id = $6, subcategory_key = $7, interest_level = $8, activity_id = $9, visit_id = $10, updated_by = $11, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [id, input.projectId, input.opportunityId, input.categoryId, input.subcategoryId, input.productId ?? null, subcategoryKey, input.interestLevel, input.activityId, input.visitId, actor.id]
          );
        } else {
          await client.query(
            `UPDATE product_interests SET project_id = $2, opportunity_id = $3, category_id = $4, subcategory_id = $5, subcategory_key = $6, interest_level = $7, activity_id = $8, visit_id = $9, updated_by = $10, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [id, input.projectId, input.opportunityId, input.categoryId, input.subcategoryId, subcategoryKey, input.interestLevel, input.activityId, input.visitId, actor.id]
          );
        }
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new AppError('That product interest is already recorded. Update the existing row.', 409);
        throw error;
      }
      await audit(client, req, actor.id, 'product_interest.updated', 'product_interest', id, { accountId: input.accountId, interestLevel: input.interestLevel, productId: input.productId ?? null });
      return id;
    }
    let created;
    try {
      if (linkProduct) {
        created = await client.query(
          `INSERT INTO product_interests (account_id, project_id, opportunity_id, category_id, subcategory_id, product_id, subcategory_key, interest_level, activity_id, visit_id, owner_user_id, team_id, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13) RETURNING id`,
          [input.accountId, input.projectId, input.opportunityId, input.categoryId, input.subcategoryId, input.productId ?? null, subcategoryKey, input.interestLevel, input.activityId, input.visitId, person.id, person.team_id, actor.id]
        );
      } else {
        created = await client.query(
          `INSERT INTO product_interests (account_id, project_id, opportunity_id, category_id, subcategory_id, subcategory_key, interest_level, activity_id, visit_id, owner_user_id, team_id, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12) RETURNING id`,
          [input.accountId, input.projectId, input.opportunityId, input.categoryId, input.subcategoryId, subcategoryKey, input.interestLevel, input.activityId, input.visitId, person.id, person.team_id, actor.id]
        );
      }
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new AppError('That product interest is already recorded. Update the existing row.', 409);
      throw error;
    }
    await audit(client, req, actor.id, 'product_interest.created', 'product_interest', created.rows[0].id, { accountId: input.accountId, interestLevel: input.interestLevel, productId: input.productId ?? null });
    return created.rows[0].id as string;
  });
  const fromSql = interestFrom(linkProduct);
  const rows = await query(
    `SELECT i.id, i.account_id, a.display_name AS account_name, a.account_type, a.industry, a.is_active AS account_is_active, i.project_id, p.name AS project_name,
            i.opportunity_id, i.category_id, c.label AS category_label, c.code AS category_code, i.subcategory_id, s.label AS subcategory_label,
            ${interestSelectColumns(linkProduct)}
            i.interest_level, i.activity_id, i.visit_id, i.updated_at, u.full_name AS recorded_by
     ${fromSql}
     WHERE i.id = $1`,
    [saved]
  );
  return rows.rows[0] ? presentInterest(rows.rows[0]) : { id: saved };
}

export async function listCompetitors(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined>) {
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where = [scopeClause(scope, actor, params, 'n')];
  if (filters.q) { params.push(`%${filters.q}%`); where.push(`(n.competitor_name ILIKE $${params.length} OR a.display_name ILIKE $${params.length} OR COALESCE(n.brand_range, '') ILIKE $${params.length})`); }
  if (filters.accountId) { params.push(filters.accountId); where.push(`n.account_id = $${params.length}`); }
  if (filters.projectId) { params.push(filters.projectId); where.push(`n.project_id = $${params.length}`); }
  if (filters.competitor) { params.push(filters.competitor.toLowerCase()); where.push(`n.competitor_key = $${params.length}`); }
  if (filters.from) { params.push(filters.from); where.push(`n.observed_on >= $${params.length}::date`); }
  if (filters.to) { params.push(filters.to); where.push(`n.observed_on <= $${params.length}::date`); }
  const whereSql = where.join(' AND ');
  const totals = await query<{ observations: number; accounts: number; competitors: number }>(
    `SELECT COUNT(*)::int AS observations, COUNT(DISTINCT n.account_id)::int AS accounts, COUNT(DISTINCT n.competitor_key)::int AS competitors
     FROM competitor_observations n
     JOIN accounts a ON a.id = n.account_id
     WHERE ${whereSql}`,
    params
  );
  const observationCount = totals.rows[0]?.observations ?? 0;
  const totalPages = observationCount === 0 ? 0 : Math.ceil(observationCount / pageSize);
  const listParams = [...params, pageSize, (page - 1) * pageSize];
  const result = await query(
    `SELECT n.*, a.display_name AS account_name, p.name AS project_name, u.full_name AS recorded_by
     FROM competitor_observations n
     JOIN accounts a ON a.id = n.account_id
     LEFT JOIN projects p ON p.id = n.project_id
     JOIN users u ON u.id = n.owner_user_id
     WHERE ${whereSql} ORDER BY n.observed_on DESC, n.created_at DESC, n.id ASC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );
  return {
    observations: result.rows.map(presentCompetitor),
    observationCount,
    accountCount: totals.rows[0]?.accounts ?? 0,
    competitorCount: totals.rows[0]?.competitors ?? 0,
    page,
    pageSize,
    total: observationCount,
    totalPages
  };
}

function dateOnly(value: unknown) {
  if (value instanceof Date) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }
  return String(value ?? '').slice(0, 10);
}

function presentCompetitor(row: any) {
  return {
    id: row.id, competitorName: row.competitor_name, competitorKey: row.competitor_key, brandRange: row.brand_range,
    pricingPosition: row.pricing_position, pricingNote: row.pricing_note, leadTime: row.lead_time,
    strengths: row.strengths, weaknesses: row.weaknesses, accountId: row.account_id, accountName: row.account_name,
    projectId: row.project_id, projectName: row.project_name, visitId: row.visit_id, observedOn: dateOnly(row.observed_on),
    notes: row.notes, recordedBy: row.recorded_by, updatedAt: row.updated_at
  };
}

export async function getCompetitor(id: string, scope: PermissionScope, actor: Actor) {
  const params: unknown[] = [id];
  const result = await query(
    `SELECT n.*, a.display_name AS account_name, p.name AS project_name, u.full_name AS recorded_by
     FROM competitor_observations n JOIN accounts a ON a.id = n.account_id LEFT JOIN projects p ON p.id = n.project_id JOIN users u ON u.id = n.owner_user_id
     WHERE n.id = $1 AND ${scopeClause(scope, actor, params, 'n')}`,
    params
  );
  if (!result.rows[0]) throw new AppError('Competitor observation not found', 404);
  return presentCompetitor(result.rows[0]);
}

export async function saveCompetitor(input: any, scope: PermissionScope, actor: Actor, req: Request, id?: string) {
  const person = await assigneeFor(scope, actor, actor.id);
  const saved = await executeTransaction(async (client) => {
    await assertSameAccount(client, input.accountId, input);
    if (id) {
      const params: unknown[] = [id];
      const current = await client.query(`SELECT n.id FROM competitor_observations n WHERE n.id = $1 AND ${scopeClause(scope, actor, params, 'n')} FOR UPDATE`, params);
      if (!current.rows[0]) throw new AppError('Competitor observation not found', 404);
      await client.query(
        `UPDATE competitor_observations SET competitor_name = $2, competitor_key = $3, brand_range = $4, pricing_position = $5, pricing_note = $6, lead_time = $7, strengths = $8, weaknesses = $9, project_id = $10, visit_id = $11, observed_on = $12, notes = $13, updated_by = $14, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [id, input.competitorName, input.competitorKey, input.brandRange, input.pricingPosition, input.pricingNote, input.leadTime, input.strengths, input.weaknesses, input.projectId, input.visitId, input.observedOn, input.notes, actor.id]
      );
      await audit(client, req, actor.id, 'competitor_observation.updated', 'competitor_observation', id, { competitorName: input.competitorName, accountId: input.accountId });
      return id;
    }
    const created = await client.query(
      `INSERT INTO competitor_observations (competitor_name, competitor_key, brand_range, pricing_position, pricing_note, lead_time, strengths, weaknesses, account_id, project_id, visit_id, observed_on, notes, owner_user_id, team_id, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16) RETURNING id`,
      [input.competitorName, input.competitorKey, input.brandRange, input.pricingPosition, input.pricingNote, input.leadTime, input.strengths, input.weaknesses, input.accountId, input.projectId, input.visitId, input.observedOn, input.notes, person.id, person.team_id, actor.id]
    );
    await audit(client, req, actor.id, 'competitor_observation.created', 'competitor_observation', created.rows[0].id, { competitorName: input.competitorName, accountId: input.accountId });
    return created.rows[0].id as string;
  });
  return getCompetitor(saved, scope, actor);
}
