import { Request } from 'express';
import { PoolClient } from 'pg';
import { formatMoney } from '@packages/shared';
import { normalizeProjectName, ProjectInput } from '@packages/validation';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { requestContext } from '../audit/audit.service';
import { insertAudit } from '../audit/audit.repository';
import { findActiveUser, listOwnerChoices, scopeClause } from '../accounts/accounts.repository';
import { insertProject, lockAccount, lockProject } from '../projects/projects.repository';
import { bestScope } from '../access/accessControl';
import { insertNotification } from './notifications.repository';
import { dispatchDueReminders as runDueReminders } from './reminders';
import { closeOpportunityFollowUps, handoffEnquiryFollowUp, syncFollowUp } from './followUp';
import { quotationPdf } from './quotationPdf';
import { pageWindow } from '../../utils/pagination';
import { quoteLineAmounts, sumQuoteLines } from '../../utils/money';

type Actor = { id: string; teamId: string | null };
const MASTER_TABLES = new Set(['enquiry_sources', 'enquiry_categories', 'enquiry_close_reasons', 'opportunity_stages', 'opportunity_loss_reasons', 'activity_types', 'task_priorities', 'complaint_categories', 'complaint_priorities', 'complaint_resolution_codes', 'quotation_terms', 'units', 'tax_categories', 'product_categories', 'interest_categories', 'interest_subcategories', 'industries', 'account_types']);
const CREATABLE_MASTERS = new Set(['industries', 'account_types', 'interest_categories', 'interest_subcategories']);

function audit(client: PoolClient, req: Request, actorId: string, action: string, entityType: string, entityId: string, metadata: Record<string, unknown>) {
  return insertAudit({ actorUserId: actorId, action, entityType, entityId, metadata, ...requestContext(req) }, client);
}

async function currency(client: PoolClient): Promise<string> {
  const result = await client.query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
  if (!result.rows[0]) throw new AppError('Record the organization currency before saving an amount', 409);
  return result.rows[0].currency_code;
}

async function ownerFor(scope: PermissionScope, actor: Actor, requested: string | null) {
  if (scope === 'OWN' || scope === 'ASSIGNED') {
    if (requested && requested !== actor.id) throw new AppError('You can only assign this record to yourself', 403);
    const self = await findActiveUser(actor.id);
    if (!self) throw new AppError('Your account is not active', 403);
    return self;
  }
  const owner = await findActiveUser(requested || actor.id);
  if (!owner) throw new AppError('Choose an active owner', 400);
  const allowed = await listOwnerChoices(scope, actor);
  if (!allowed.some((choice) => choice.id === owner.id)) throw new AppError('That owner is outside your team', 403);
  return owner;
}

export async function convertEnquiry(enquiryId: string, scope: PermissionScope, actor: Actor, req: Request) {
  const enquiryScope = bestScope(req.user?.permissions ?? [], 'enquiries.write');
  if (!enquiryScope || enquiryScope === 'NONE') throw new AppError('Insufficient permissions for this resource', 403);
  return executeTransaction(async (client) => {
    const params: unknown[] = [enquiryId];
    const locked = await client.query<{ id: string; account_id: string; contact_id: string | null; project_id: string | null; title: string; owner_user_id: string; status: string; expected_value: string | null; currency_code: string | null; product_interest: string | null; requirement: string; next_follow_up_at: Date | null; next_action_waived_reason: string | null; opportunity_id: string | null }>(
      `SELECT e.id, e.account_id, e.contact_id, e.project_id, e.title, e.owner_user_id, e.status, e.expected_value::text, e.currency_code, e.product_interest, e.requirement, e.next_follow_up_at, e.next_action_waived_reason, e.opportunity_id
       FROM enquiries e WHERE e.id = $1 AND ${scopeClause(enquiryScope, actor, params, 'e')} FOR UPDATE OF e`,
      params
    );
    const enquiry = locked.rows[0];
    if (!enquiry) throw new AppError('Enquiry not found', 404);
    if (enquiry.opportunity_id || enquiry.status === 'CONVERTED') throw new AppError('This enquiry has already been converted', 409);
    if (enquiry.status !== 'QUALIFIED') throw new AppError('Only a qualified enquiry can be converted', 400);
    const owner = await findActiveUser(enquiry.owner_user_id);
    if (!owner) throw new AppError('Choose an active owner', 400);
    const stage = await client.query<{ id: string; default_probability: number }>(`SELECT id, default_probability FROM opportunity_stages WHERE code = 'QUALIFICATION' AND is_active = TRUE`);
    if (!stage.rows[0]) throw new AppError('The qualification stage is not available', 409);
    const created = await client.query<{ id: string; opportunity_no: string }>(
      `INSERT INTO opportunities (
         opportunity_no, enquiry_id, account_id, contact_id, project_id, title, title_key, description, product_interest,
         expected_value, currency_code, probability, stage_id, owner_user_id, team_id, next_follow_up_at, next_action_waived_reason, created_by, updated_by
       ) VALUES (
         'OPP-' || lpad(nextval('opportunity_no_seq')::text, 6, '0'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17
       ) RETURNING id, opportunity_no`,
      [enquiry.id, enquiry.account_id, enquiry.contact_id, enquiry.project_id, enquiry.title, enquiry.title.trim().replace(/\s+/g, ' ').toLowerCase(), enquiry.requirement, enquiry.product_interest, enquiry.expected_value, enquiry.currency_code, stage.rows[0].default_probability, stage.rows[0].id, owner.id, owner.team_id, enquiry.next_follow_up_at, enquiry.next_action_waived_reason, actor.id]
    );
    await client.query(`UPDATE enquiries SET status = 'CONVERTED', converted_at = CURRENT_TIMESTAMP, opportunity_id = $2, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [enquiry.id, created.rows[0].id, actor.id]);
    await client.query(`INSERT INTO opportunity_stage_events (opportunity_id, to_stage_id, actor_user_id) VALUES ($1,$2,$3)`, [created.rows[0].id, stage.rows[0].id, actor.id]);
    const followUp = await handoffEnquiryFollowUp(client, {
      enquiryId: enquiry.id,
      opportunityId: created.rows[0].id,
      accountId: enquiry.account_id,
      title: enquiry.title,
      assigneeId: owner.id,
      teamId: owner.team_id,
      dueAt: enquiry.next_follow_up_at ? new Date(enquiry.next_follow_up_at).toISOString() : null,
      actorId: actor.id
    });
    await audit(client, req, actor.id, 'opportunity.created', 'opportunity', created.rows[0].id, { opportunityNo: created.rows[0].opportunity_no, enquiryId, accountId: enquiry.account_id, followUp });
    await audit(client, req, actor.id, 'enquiry.converted', 'enquiry', enquiry.id, { opportunityId: created.rows[0].id, opportunityNo: created.rows[0].opportunity_no, followUp });
    return { id: created.rows[0].id, opportunityNo: created.rows[0].opportunity_no };
  });
}

export async function createOpportunity(input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  const owner = await ownerFor(scope, actor, input.ownerUserId);
  const id = await executeTransaction(async (client) => {
    const accountParams: unknown[] = [input.accountId];
    const account = await client.query(`SELECT id, is_active FROM accounts a WHERE a.id = $1 AND ${scopeClause(scope === 'ASSIGNED' ? 'OWN' : scope, actor, accountParams, 'a')} FOR UPDATE`, accountParams);
    if (!account.rows[0]) throw new AppError('Account not found', 404);
    if (!account.rows[0].is_active) throw new AppError('Opportunities cannot be added to an inactive account', 409);
    await assertLinks(client, input);
    const stage = await client.query<{ id: string }>(`SELECT id FROM opportunity_stages WHERE code = 'QUALIFICATION' AND is_active = TRUE`);
    const code = input.expectedValue ? await currency(client) : null;
    const created = await client.query<{ id: string; opportunity_no: string }>(
      `INSERT INTO opportunities (opportunity_no, account_id, contact_id, project_id, enquiry_id, title, title_key, description, product_interest, expected_value, currency_code, probability, expected_close_date, stage_id, owner_user_id, team_id, next_follow_up_at, next_action_waived_reason, created_by, updated_by)
       VALUES ('OPP-' || lpad(nextval('opportunity_no_seq')::text, 6, '0'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18) RETURNING id, opportunity_no`,
      [input.accountId, input.contactId, input.projectId, input.enquiryId, input.title, input.titleKey, input.description, input.productInterest, input.expectedValue, code, input.probability, input.expectedCloseDate, stage.rows[0].id, owner.id, owner.team_id, input.nextFollowUpAt, input.nextActionWaivedReason, actor.id]
    );
    if (input.enquiryId) {
      const updated = await client.query(`UPDATE enquiries SET status = 'CONVERTED', converted_at = CURRENT_TIMESTAMP, opportunity_id = $2, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status = 'QUALIFIED' AND opportunity_id IS NULL`, [input.enquiryId, created.rows[0].id, actor.id]);
      if (updated.rowCount !== 1) throw new AppError('Only a qualified enquiry can be converted', 400);
      await handoffEnquiryFollowUp(client, {
        enquiryId: input.enquiryId,
        opportunityId: created.rows[0].id,
        accountId: input.accountId,
        title: input.title,
        assigneeId: owner.id,
        teamId: owner.team_id,
        dueAt: input.nextFollowUpAt ?? null,
        actorId: actor.id
      });
    } else {
      await syncFollowUp(client, { source: 'OPPORTUNITY_FOLLOW_UP', parentColumn: 'opportunity_id', parentId: created.rows[0].id, accountId: input.accountId, title: input.title, assigneeId: owner.id, teamId: owner.team_id, dueAt: input.nextFollowUpAt, actorId: actor.id });
    }
    await client.query(`INSERT INTO opportunity_stage_events (opportunity_id, to_stage_id, actor_user_id) VALUES ($1,$2,$3)`, [created.rows[0].id, stage.rows[0].id, actor.id]);
    await audit(client, req, actor.id, 'opportunity.created', 'opportunity', created.rows[0].id, { opportunityNo: created.rows[0].opportunity_no, accountId: input.accountId });
    return created.rows[0].id;
  });
  return getOpportunity(id, scope, actor);
}

async function assertLinks(client: PoolClient, input: Record<string, any>) {
  if (input.contactId) {
    const row = await client.query(`SELECT account_id, is_active FROM contacts WHERE id = $1`, [input.contactId]);
    if (!row.rows[0] || !row.rows[0].is_active || row.rows[0].account_id !== input.accountId) throw new AppError('Choose an active contact on this account', 400);
  }
  if (input.projectId) {
    const row = await client.query(`SELECT account_id, is_active FROM projects WHERE id = $1`, [input.projectId]);
    if (!row.rows[0] || !row.rows[0].is_active || row.rows[0].account_id !== input.accountId) throw new AppError('Choose an active project on this account', 400);
  }
  if (input.enquiryId) {
    const row = await client.query(`SELECT account_id, status, opportunity_id FROM enquiries WHERE id = $1 FOR UPDATE`, [input.enquiryId]);
    if (!row.rows[0] || row.rows[0].account_id !== input.accountId) throw new AppError('Choose a qualified enquiry on this account', 400);
    if (row.rows[0].status !== 'QUALIFIED' || row.rows[0].opportunity_id) throw new AppError('Only a qualified enquiry can be converted', 409);
  }
}

const RECORD_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


function pushUuid(params: unknown[], where: string[], column: string, value: string | undefined) {
  if (!value || !RECORD_UUID.test(value)) return;
  params.push(value);
  where.push(`${column} = $${params.length}`);
}

function pushDate(params: unknown[], where: string[], column: string, from: string | undefined, to: string | undefined) {
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    params.push(from);
    where.push(`${column} >= $${params.length}::date`);
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    params.push(to);
    where.push(`${column} <= $${params.length}::date`);
  }
}

export async function listOpportunities(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined>) {
  const { query } = await import('../../config/database');
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where = [scopeClause(scope, actor, params, 'o')];
  if (filters.q) { params.push(`%${filters.q.trim()}%`); where.push(`(o.opportunity_no ILIKE $${params.length} OR o.title ILIKE $${params.length})`); }
  pushUuid(params, where, 'o.account_id', filters.accountId);
  pushUuid(params, where, 'o.owner_user_id', filters.ownerUserId);
  pushUuid(params, where, 'o.team_id', filters.teamId);
  if (filters.status) { params.push(filters.status); where.push(`o.status = $${params.length}`); }
  if (filters.stage) { params.push(filters.stage); where.push(`s.code = $${params.length}`); }
  pushDate(params, where, 'o.expected_close_date', filters.closeFrom, filters.closeTo);
  const whereSql = where.join(' AND ');
  const from = `FROM opportunities o JOIN accounts a ON a.id = o.account_id JOIN opportunity_stages s ON s.id = o.stage_id JOIN users u ON u.id = o.owner_user_id WHERE ${whereSql}`;
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n ${from}`, params);
  const total = count.rows[0].n;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(
    `SELECT o.id, o.opportunity_no, o.title, o.status, o.probability, o.expected_value::text AS expected_value, o.currency_code, o.expected_close_date::text, o.closed_at, o.account_id, a.display_name AS account_name, s.label AS stage_label, s.code AS stage_code, u.full_name AS owner_name, o.owner_user_id
     ${from} ORDER BY o.created_at DESC, o.id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const items = result.rows.map((row: any) => ({
    id: row.id, opportunityNo: row.opportunity_no, title: row.title, status: row.status, probability: row.probability,
    expectedValue: row.expected_value, currencyCode: row.currency_code, expectedCloseDate: row.expected_close_date,
    accountId: row.account_id, accountName: row.account_name, stageLabel: row.stage_label, stageCode: row.stage_code,
    ownerName: row.owner_name, ownerUserId: row.owner_user_id, closedAt: row.closed_at
  }));
  return { items, page, pageSize, total, totalPages };
}

export async function getOpportunity(id: string, scope: PermissionScope, actor: Actor) {
  const { query } = await import('../../config/database');
  const params: unknown[] = [id];
  const result = await query(
    `SELECT o.*, o.expected_value::text, o.expected_close_date::text, o.closed_at, a.display_name AS account_name, a.account_code, s.code AS stage_code, s.label AS stage_label, u.full_name AS owner_name,
            lr.label AS loss_reason_label, p.name AS project_name, p.project_code, pu.full_name AS project_owner_name, p.owner_user_id AS project_owner_user_id
     FROM opportunities o
     JOIN accounts a ON a.id = o.account_id
     JOIN opportunity_stages s ON s.id = o.stage_id
     JOIN users u ON u.id = o.owner_user_id
     LEFT JOIN opportunity_loss_reasons lr ON lr.id = o.loss_reason_id
     LEFT JOIN projects p ON p.id = o.project_id
     LEFT JOIN users pu ON pu.id = p.owner_user_id
     WHERE o.id = $1 AND ${scopeClause(scope, actor, params, 'o')}`,
    params
  );
  if (!result.rows[0]) throw new AppError('Opportunity not found', 404);
  const history = await query(`SELECT e.created_at, fs.code AS from_code, ts.code AS to_code FROM opportunity_stage_events e LEFT JOIN opportunity_stages fs ON fs.id = e.from_stage_id JOIN opportunity_stages ts ON ts.id = e.to_stage_id WHERE e.opportunity_id = $1 ORDER BY e.created_at`, [id]);
  const accepted = await query(`SELECT id, quotation_no, grand_total::text, currency_code FROM quotations WHERE opportunity_id = $1 AND status = 'ACCEPTED' ORDER BY revision DESC LIMIT 1`, [id]);
  const quote = accepted.rows[0] as { id: string; quotation_no: string; grand_total: string; currency_code: string } | undefined;
  return {
    ...presentOpportunity(result.rows[0]),
    stageHistory: history.rows,
    acceptedQuotation: quote ? { id: quote.id, quotationNo: quote.quotation_no, grandTotal: quote.grand_total, currencyCode: quote.currency_code } : null
  };
}

function presentOpportunity(row: any) {
  return {
    id: row.id, opportunityNo: row.opportunity_no, enquiryId: row.enquiry_id, accountId: row.account_id, accountName: row.account_name, accountCode: row.account_code,
    contactId: row.contact_id, projectId: row.project_id, title: row.title, description: row.description, productInterest: row.product_interest,
    expectedValue: row.expected_value, currencyCode: row.currency_code, probability: row.probability, expectedCloseDate: row.expected_close_date,
    stageCode: row.stage_code, stageLabel: row.stage_label, status: row.status, ownerUserId: row.owner_user_id, ownerName: row.owner_name,
    nextFollowUpAt: row.next_follow_up_at, nextActionWaivedReason: row.next_action_waived_reason, wonExceptionReason: row.won_exception_reason,
    closedAt: row.closed_at ?? null, closureNote: row.closure_note ?? null, competitorName: row.competitor_name ?? null,
    lossReasonId: row.loss_reason_id ?? null, lossReasonLabel: row.loss_reason_label ?? null,
    projectName: row.project_name ?? null, projectCode: row.project_code ?? null, projectOwnerName: row.project_owner_name ?? null, projectOwnerUserId: row.project_owner_user_id ?? null
  };
}

const STAGE_NEXT: Record<string, string[]> = {
  QUALIFICATION: ['NEEDS_ANALYSIS', 'LOST'], NEEDS_ANALYSIS: ['PROPOSAL', 'LOST'], PROPOSAL: ['NEGOTIATION', 'LOST'], NEGOTIATION: ['WON', 'LOST'], WON: [], LOST: []
};

export async function updateOpportunity(id: string, input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  const owner = await ownerFor(scope, actor, input.ownerUserId);
  await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT * FROM opportunities o WHERE o.id = $1 AND ${scopeClause(scope, actor, params, 'o')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Opportunity not found', 404);
    if (current.rows[0].status !== 'OPEN') throw new AppError('A closed opportunity cannot be edited', 409);
    if (current.rows[0].account_id !== input.accountId) throw new AppError('The account on an opportunity cannot be changed', 400);
    await assertLinks(client, { ...input, enquiryId: null });
    const sameValue = current.rows[0].expected_value != null && input.expectedValue != null && Number(current.rows[0].expected_value) === Number(input.expectedValue);
    const code = input.expectedValue == null ? null : sameValue ? current.rows[0].currency_code : await currency(client);
    await client.query(
      `UPDATE opportunities SET contact_id = $2, project_id = $3, title = $4, title_key = $5, description = $6, product_interest = $7, expected_value = $8, currency_code = $9, probability = $10, expected_close_date = $11, owner_user_id = $12, team_id = $13, next_follow_up_at = $14, next_action_waived_reason = $15, updated_by = $16, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, input.contactId, input.projectId, input.title, input.titleKey, input.description, input.productInterest, input.expectedValue, code, input.probability, input.expectedCloseDate, owner.id, owner.team_id, input.nextFollowUpAt, input.nextActionWaivedReason, actor.id]
    );
    await syncFollowUp(client, { source: 'OPPORTUNITY_FOLLOW_UP', parentColumn: 'opportunity_id', parentId: id, accountId: input.accountId, title: input.title, assigneeId: owner.id, teamId: owner.team_id, dueAt: input.nextFollowUpAt, actorId: actor.id });
    await audit(client, req, actor.id, 'opportunity.updated', 'opportunity', id, { opportunityNo: current.rows[0].opportunity_no });
  });
  return getOpportunity(id, scope, actor);
}

type ClosureInput = {
  lossReasonId?: string | null;
  wonExceptionReason?: string | null;
  closureNote?: string | null;
  competitorName?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  projectOwnerUserId?: string | null;
};

function closureText(value: string | null | undefined, minimum: number, maximum: number, label: string): string | null {
  if (value == null || String(value).trim() === '') return null;
  const text = String(value).trim().replace(/\s+/g, ' ');
  if (text.length < minimum || text.length > maximum) throw new AppError(`${label} must be between ${minimum} and ${maximum} characters`, 400);
  return text;
}

async function projectOwner(scope: PermissionScope | null, actor: Actor, requested: string | null): Promise<{ id: string; teamId: string | null }> {
  if (!scope || scope === 'NONE') throw new AppError('You cannot create a project', 403);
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

export async function changeStage(id: string, stageCode: string, input: ClosureInput, scope: PermissionScope, projectRead: PermissionScope | null, projectWrite: PermissionScope | null, actor: Actor, req: Request) {
  return executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT o.id, o.opportunity_no, o.stage_id, o.status, s.code AS stage_code, o.account_id, o.title, o.project_id, o.owner_user_id, o.team_id FROM opportunities o JOIN opportunity_stages s ON s.id = o.stage_id WHERE o.id = $1 AND ${scopeClause(scope, actor, params, 'o')} FOR UPDATE OF o`, params);
    if (!current.rows[0]) throw new AppError('Opportunity not found', 404);
    if (current.rows[0].status === 'WON' || current.rows[0].status === 'LOST') throw new AppError('A closed opportunity cannot be reopened', 409);
    if (!(STAGE_NEXT[current.rows[0].stage_code] ?? []).includes(stageCode)) throw new AppError('That stage change is not allowed', 400);
    const next = await client.query<{ id: string; default_probability: number }>(`SELECT id, default_probability FROM opportunity_stages WHERE code = $1 AND is_active = TRUE`, [stageCode]);
    if (!next.rows[0]) throw new AppError('That stage is not available', 400);
    let status = 'OPEN';
    let lossId: string | null = null;
    let exception: string | null = null;
    let note: string | null = null;
    let competitor: string | null = null;
    let projectId: string | null = current.rows[0].project_id;
    let handoffOwner: string | null = null;
    let handoffCode: string | null = null;
    if (stageCode === 'LOST') {
      status = 'LOST';
      const reason = await client.query(`SELECT id FROM opportunity_loss_reasons WHERE id = $1 AND is_active = TRUE`, [input.lossReasonId]);
      if (!reason.rows[0]) throw new AppError('Choose a loss reason', 400);
      note = closureText(input.closureNote, 8, 500, 'Closure note');
      if (!note) throw new AppError('Enter a closure note of at least 8 characters', 400);
      competitor = closureText(input.competitorName, 2, 150, 'Competitor');
      lossId = input.lossReasonId ?? null;
    }
    if (stageCode === 'WON') {
      status = 'WON';
      if (input.competitorName && String(input.competitorName).trim()) throw new AppError('Competitor information is only recorded when an opportunity is lost', 400);
      note = closureText(input.closureNote, 8, 500, 'Closure note');
      const accepted = await client.query(`SELECT id, grand_total::text FROM quotations WHERE opportunity_id = $1 AND status = 'ACCEPTED' LIMIT 1`, [id]);
      if (!accepted.rows[0] && (!input.wonExceptionReason || input.wonExceptionReason.trim().length < 8)) throw new AppError('Link an accepted quotation or record why this opportunity was won without one', 400);
      exception = accepted.rows[0] ? null : input.wonExceptionReason!.trim();
      const requestedProject = input.projectId?.trim() || null;
      const requestedName = input.projectName?.trim() || null;
      if (requestedProject && requestedName) throw new AppError('Link an existing project or create a new one', 400);
      if (requestedName && current.rows[0].project_id) throw new AppError('This opportunity is already linked to a project', 409);
      if (requestedProject) {
        if (!projectRead || projectRead === 'NONE') throw new AppError('You cannot link a project', 403);
        const project = await lockProject(client, requestedProject, projectRead, actor);
        if (!project || project.account_id !== current.rows[0].account_id) throw new AppError('Choose a project on this account', 404);
        if (!project.is_active) throw new AppError('Choose an active project', 409);
        projectId = project.id;
        handoffOwner = project.owner_user_id;
        handoffCode = project.project_code;
      }
      if (requestedName) {
        const owner = await projectOwner(projectWrite, actor, input.projectOwnerUserId ?? null);
        const account = await lockAccount(client, current.rows[0].account_id, projectWrite === 'ASSIGNED' ? 'OWN' : projectWrite!, actor);
        if (!account) throw new AppError('Account not found', 404);
        if (!account.is_active) throw new AppError('Projects cannot be added to an inactive account', 409);
        const nameKey = normalizeProjectName(requestedName);
        const existing = await client.query(`SELECT id FROM projects WHERE account_id = $1 AND name_key = $2 AND is_active = TRUE LIMIT 1`, [current.rows[0].account_id, nameKey]);
        if (existing.rows[0]) throw new AppError('A project with this name already exists on this account. Link that project instead.', 409);
        const createdInput: ProjectInput = {
          accountId: current.rows[0].account_id, name: requestedName.replace(/\s+/g, ' ').trim(), nameKey,
          description: null, projectType: null, siteAddress: null, city: null, state: null, postalCode: null, countryCode: null,
          startDate: null, expectedEndDate: null, actualEndDate: null, primaryContactId: null, ownerUserId: owner.id
        };
        const created = await insertProject(createdInput, actor.id, owner.id, owner.teamId, null, client);
        await audit(client, req, actor.id, 'project.created', 'project', created.id, { projectCode: created.projectCode, name: createdInput.name, accountId: current.rows[0].account_id, ownerUserId: owner.id, source: 'opportunity.won' });
        projectId = created.id;
        handoffOwner = owner.id;
        handoffCode = created.projectCode;
      }
    }
    await client.query(
      `UPDATE opportunities SET stage_id = $2, status = $3::varchar, probability = $4, loss_reason_id = $5, won_exception_reason = $6, project_id = $7, closed_at = CASE WHEN $3::varchar = 'OPEN' THEN NULL ELSE CURRENT_TIMESTAMP END, closure_note = $8, competitor_name = $9, updated_by = $10, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, next.rows[0].id, status, next.rows[0].default_probability, lossId, exception, projectId, note, competitor, actor.id]
    );
    await client.query(`INSERT INTO opportunity_stage_events (opportunity_id, from_stage_id, to_stage_id, actor_user_id) VALUES ($1,$2,$3,$4)`, [id, current.rows[0].stage_id, next.rows[0].id, actor.id]);
    if (status === 'WON' || status === 'LOST') await closeOpportunityFollowUps(client, id, actor.id);
    await audit(client, req, actor.id, 'opportunity.stage_changed', 'opportunity', id, { from: current.rows[0].stage_code, to: stageCode, lossReasonId: lossId, projectId, closureNote: note, competitorName: competitor });
    if (handoffOwner) {
      await audit(client, req, actor.id, 'opportunity.handoff', 'opportunity', id, { projectId, projectCode: handoffCode, projectOwnerUserId: handoffOwner, ownerChanged: false });
      if (handoffOwner !== actor.id) {
        await insertNotification({
          userId: handoffOwner, kind: 'opportunity.handoff', title: 'Opportunity handed to delivery',
          body: `${current.rows[0].opportunity_no} is linked to ${handoffCode}. Project ownership was not changed.`,
          entityType: 'opportunity', entityId: id, dedupeKey: `opportunity.handoff:${id}:${projectId}`
        }, client);
      }
    }
    return true;
  }).then(() => getOpportunity(id, scope, actor));
}

export async function createActivity(input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  const owner = await ownerFor(scope, actor, null);
  return executeTransaction(async (client) => {
    if (scope === 'ASSIGNED' && !input.complaintId) throw new AppError('Choose an assigned complaint', 400);
    await assertRecordAccount(client, input);
    const type = await client.query(`SELECT id FROM activity_types WHERE id = $1 AND is_active = TRUE`, [input.activityTypeId]);
    if (!type.rows[0]) throw new AppError('Choose an activity type', 400);
    const created = await client.query<{ id: string }>(
      `INSERT INTO activities (activity_type_id, subject, description, outcome, occurred_at, account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, owner_user_id, team_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$12) RETURNING id`,
      [input.activityTypeId, input.subject, input.description, input.outcome, input.occurredAt, input.accountId, input.contactId, input.projectId, input.enquiryId, input.opportunityId, input.complaintId, owner.id, owner.team_id]
    );
    await audit(client, req, actor.id, 'activity.created', 'activity', created.rows[0].id, { subject: input.subject, accountId: input.accountId });
    return { id: created.rows[0].id };
  });
}

function pushRecordFilters(params: unknown[], where: string[], alias: string, filters: Record<string, string | undefined>) {
  for (const [key, column] of [['accountId', 'account_id'], ['contactId', 'contact_id'], ['projectId', 'project_id'], ['enquiryId', 'enquiry_id'], ['opportunityId', 'opportunity_id'], ['complaintId', 'complaint_id']] as const) {
    pushUuid(params, where, `${alias}.${column}`, filters[key]);
  }
}

function pushOccurred(params: unknown[], where: string[], column: string, filters: Record<string, string | undefined>) {
  if (filters.occurredFrom) {
    params.push(filters.occurredFrom);
    where.push(`${column} >= $${params.length}::timestamptz`);
  }
  if (filters.occurredTo) {
    params.push(filters.occurredTo);
    where.push(`${column} <= $${params.length}::timestamptz`);
  }
}

export async function listActivities(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined>, visitScope: PermissionScope | null = null) {
  const { query } = await import('../../config/database');
  const { page, pageSize } = pageWindow(filters);
  const activityParams: unknown[] = [];
  const activityWhere = [scopeClause(scope, actor, activityParams, 'v')];
  pushRecordFilters(activityParams, activityWhere, 'v', filters);
  pushUuid(activityParams, activityWhere, 'v.activity_type_id', filters.activityTypeId);
  pushOccurred(activityParams, activityWhere, 'v.occurred_at', filters);
  const includeVisits = (!visitScope || visitScope === 'NONE' || Boolean(filters.activityTypeId)) ? false : true;
  const visitParams: unknown[] = [];
  const visitWhere = includeVisits ? [scopeClause(visitScope!, actor, visitParams, 's'), `s.status = 'COMPLETED'`] : [];
  if (includeVisits) {
    pushRecordFilters(visitParams, visitWhere, 's', filters);
    pushOccurred(visitParams, visitWhere, 'COALESCE(s.checked_out_at, s.updated_at)', filters);
  }
  const activityCount = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM activities v WHERE ${activityWhere.join(' AND ')}`, activityParams);
  const visitCount = includeVisits
    ? await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM visits s WHERE ${visitWhere.join(' AND ')}`, visitParams)
    : { rows: [{ n: 0 }] };
  const total = activityCount.rows[0].n + visitCount.rows[0].n;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const params = [...activityParams];
  let visitSql = '';
  if (includeVisits) {
    const shifted = visitWhere.map((clause) => clause.replace(/\$(\d+)/g, (_match, index) => `$${Number(index) + activityParams.length}`));
    params.push(...visitParams);
    visitSql = `
      UNION ALL
      SELECT s.id, COALESCE(NULLIF(s.outcome, ''), NULLIF(s.notes, ''), s.visit_type) AS subject, s.notes AS description, s.outcome,
             COALESCE(s.checked_out_at, s.updated_at) AS occurred_at, ('Visit · ' || s.visit_type) AS type_label, 'VISIT' AS type_code,
             u.full_name AS owner_name, s.account_id, 'visit' AS record_kind
      FROM visits s JOIN users u ON u.id = s.owner_user_id
      WHERE ${shifted.join(' AND ')}`;
  }
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(
    `SELECT * FROM (
       SELECT v.id, v.subject, v.description, v.outcome, v.occurred_at, t.label AS type_label, t.code AS type_code, u.full_name AS owner_name, v.account_id, 'activity' AS record_kind
       FROM activities v JOIN activity_types t ON t.id = v.activity_type_id JOIN users u ON u.id = v.owner_user_id
       WHERE ${activityWhere.join(' AND ')}
       ${visitSql}
     ) timeline
     ORDER BY occurred_at DESC, id ASC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const items = result.rows.map((row: any) => ({
    id: row.id, subject: row.subject, description: row.description, outcome: row.outcome, occurredAt: row.occurred_at,
    typeLabel: row.type_label, typeCode: row.type_code, ownerName: row.owner_name, accountId: row.account_id,
    recordKind: row.record_kind === 'visit' ? 'visit' as const : 'activity' as const
  }));
  return { items, page, pageSize, total, totalPages };
}

async function assertRecordAccount(client: PoolClient, input: Record<string, any>) {
  await assertLinks(client, { accountId: input.accountId, contactId: input.contactId, projectId: input.projectId, enquiryId: null });
  if (input.enquiryId) {
    const row = await client.query(`SELECT account_id FROM enquiries WHERE id = $1`, [input.enquiryId]);
    if (row.rows[0]?.account_id !== input.accountId) throw new AppError('Choose a record on this account', 400);
  }
  if (input.opportunityId) {
    const row = await client.query(`SELECT account_id FROM opportunities WHERE id = $1`, [input.opportunityId]);
    if (row.rows[0]?.account_id !== input.accountId) throw new AppError('Choose a record on this account', 400);
  }
  if (input.complaintId) {
    const row = await client.query(`SELECT account_id, assignee_user_id FROM complaints WHERE id = $1`, [input.complaintId]);
    if (row.rows[0]?.account_id !== input.accountId) throw new AppError('Choose a record on this account', 400);
  }
}

export async function createTask(input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  const assignee = await ownerFor(scope, actor, input.assigneeUserId);
  return executeTransaction(async (client) => {
    if (scope === 'ASSIGNED' && !input.complaintId) throw new AppError('Choose an assigned complaint', 400);
    await assertRecordAccount(client, input);
    const created = await client.query<{ id: string }>(
      `INSERT INTO tasks (title, description, priority_id, assignee_user_id, owner_user_id, team_id, due_at, reminder_at, account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$5,$5) RETURNING id`,
      [input.title, input.description, input.priorityId, assignee.id, actor.id, assignee.team_id, input.dueAt, input.reminderAt, input.accountId, input.contactId, input.projectId, input.enquiryId, input.opportunityId, input.complaintId]
    );
    await client.query(`INSERT INTO task_events (task_id, to_status, actor_user_id) VALUES ($1,'OPEN',$2)`, [created.rows[0].id, actor.id]);
    if (assignee.id !== actor.id) await insertNotification({ userId: assignee.id, kind: 'task.assigned', title: 'Task assigned', body: input.title, entityType: 'task', entityId: created.rows[0].id }, client);
    await audit(client, req, actor.id, 'task.created', 'task', created.rows[0].id, { title: input.title, assigneeId: assignee.id });
    return { id: created.rows[0].id };
  });
}

const TASK_NEXT: Record<string, string[]> = { OPEN: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'], COMPLETED: [], CANCELLED: [] };

export async function changeTaskStatus(id: string, status: string, scope: PermissionScope, actor: Actor, req: Request, outcome = '') {
  const note = outcome.trim().slice(0, 2000);
  return executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const task = await client.query<any>(`SELECT k.id, k.status, k.title, k.account_id, k.contact_id, k.project_id, k.enquiry_id, k.opportunity_id, k.complaint_id, k.source, k.team_id FROM tasks k WHERE k.id = $1 AND ${scopeClause(scope, actor, params, 'k')} FOR UPDATE`, params);
    if (!task.rows[0]) throw new AppError('Task not found', 404);
    if (!(TASK_NEXT[task.rows[0].status] ?? []).includes(status)) throw new AppError('That status change is not allowed', 400);
    await client.query(
      `UPDATE tasks SET status = $2::varchar,
         completed_at = CASE WHEN $2::varchar = 'COMPLETED' THEN CURRENT_TIMESTAMP ELSE NULL END,
         description = CASE WHEN $4 = '' THEN description ELSE LEFT(CONCAT_WS(E'\\n', NULLIF(description, ''), 'Outcome: ' || $4), 4000) END,
         updated_by = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, status, actor.id, status === 'COMPLETED' ? note : '']
    );
    await client.query(`INSERT INTO task_events (task_id, from_status, to_status, actor_user_id) VALUES ($1,$2,$3,$4)`, [id, task.rows[0].status, status, actor.id]);
    const action = status === 'COMPLETED' ? 'task.completed' : status === 'CANCELLED' ? 'task.cancelled' : 'task.status_changed';
    await audit(client, req, actor.id, action, 'task', id, { from: task.rows[0].status, to: status, source: task.rows[0].source, hasOutcome: Boolean(note) });
    if (status === 'COMPLETED' && String(task.rows[0].source).includes('FOLLOW_UP')) {
      await audit(client, req, actor.id, 'follow-up.completed', 'task', id, { source: task.rows[0].source, hasOutcome: Boolean(note) });
    }
    return { id, status };
  });
}

export async function getTask(id: string, scope: PermissionScope, actor: Actor) {
  const { query } = await import('../../config/database');
  const params: unknown[] = [id];
  const result = await query(`SELECT k.*, p.label AS priority_label, u.full_name AS assignee_name FROM tasks k JOIN task_priorities p ON p.id = k.priority_id JOIN users u ON u.id = k.assignee_user_id WHERE k.id = $1 AND ${scopeClause(scope, actor, params, 'k')}`, params);
  if (!result.rows[0]) throw new AppError('Task not found', 404);
  const row = result.rows[0] as any;
  const events = await query(`SELECT from_status, to_status, created_at FROM task_events WHERE task_id = $1 ORDER BY created_at`, [id]);
  return {
    id: row.id, title: row.title, description: row.description, status: row.status, dueAt: row.due_at, reminderAt: row.reminder_at,
    priorityId: row.priority_id, priorityLabel: row.priority_label, assigneeUserId: row.assignee_user_id, assigneeName: row.assignee_name,
    accountId: row.account_id, contactId: row.contact_id, projectId: row.project_id, enquiryId: row.enquiry_id, opportunityId: row.opportunity_id,
    complaintId: row.complaint_id, source: row.source, overdue: ['OPEN', 'IN_PROGRESS'].includes(row.status) && new Date(row.due_at).getTime() < Date.now(),
    events: events.rows
  };
}

export async function updateTask(id: string, input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  const assignee = await ownerFor(scope, actor, input.assigneeUserId);
  await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT * FROM tasks k WHERE k.id = $1 AND ${scopeClause(scope, actor, params, 'k')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Task not found', 404);
    if (!['OPEN', 'IN_PROGRESS'].includes(current.rows[0].status)) throw new AppError('A finished task cannot be edited', 409);
    if (current.rows[0].account_id !== input.accountId) throw new AppError('The account on a task cannot be changed', 400);
    await client.query(
      `UPDATE tasks SET title = $2, description = $3, priority_id = $4, assignee_user_id = $5, team_id = $6, due_at = $7, reminder_at = $8, updated_by = $9, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, input.title, input.description, input.priorityId, assignee.id, assignee.team_id, input.dueAt, input.reminderAt, actor.id]
    );
    if (assignee.id !== current.rows[0].assignee_user_id) {
      await client.query(
        `UPDATE notifications SET reminder_status = 'STOPPED', stop_reason = 'REASSIGNED', snooze_until = NULL, dedupe_key = NULL
         WHERE entity_type = 'task' AND entity_id = $1 AND user_id = $2 AND reminder_status IN ('PENDING', 'SNOOZED')`,
        [id, current.rows[0].assignee_user_id]
      );
      if (assignee.id !== actor.id) await insertNotification({ userId: assignee.id, kind: 'task.assigned', title: 'Task assigned', body: input.title, entityType: 'task', entityId: id }, client);
      await audit(client, req, actor.id, 'task.assigned', 'task', id, { assigneeId: assignee.id });
    }
    await audit(client, req, actor.id, 'task.updated', 'task', id, { title: input.title });
  });
  return getTask(id, scope, actor);
}

const TASK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listTasks(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined>) {
  const { query } = await import('../../config/database');
  const page = Math.max(parseInt(filters.page ?? '1', 10) || 1, 1);
  const requestedSize = parseInt(filters.pageSize ?? '25', 10);
  const pageSize = Math.min(Math.max(Number.isFinite(requestedSize) && requestedSize > 0 ? requestedSize : 25, 1), 100);
  const params: unknown[] = [];
  const where = [scopeClause(scope, actor, params, 'k')];
  if (filters.status) { params.push(filters.status); where.push(`k.status = $${params.length}`); }
  if (filters.overdue === 'true') where.push(`k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP`);
  if (filters.accountId && TASK_UUID.test(filters.accountId)) { params.push(filters.accountId); where.push(`k.account_id = $${params.length}`); }
  if (filters.enquiryId && TASK_UUID.test(filters.enquiryId)) { params.push(filters.enquiryId); where.push(`k.enquiry_id = $${params.length}`); }
  if (filters.opportunityId && TASK_UUID.test(filters.opportunityId)) { params.push(filters.opportunityId); where.push(`k.opportunity_id = $${params.length}`); }
  if (filters.complaintId && TASK_UUID.test(filters.complaintId)) { params.push(filters.complaintId); where.push(`k.complaint_id = $${params.length}`); }
  if (filters.priorityId && TASK_UUID.test(filters.priorityId)) { params.push(filters.priorityId); where.push(`k.priority_id = $${params.length}`); }
  if (filters.assigneeId && TASK_UUID.test(filters.assigneeId)) { params.push(filters.assigneeId); where.push(`k.assignee_user_id = $${params.length}`); }
  if (filters.q) { params.push(`%${filters.q.trim()}%`); where.push(`k.title ILIKE $${params.length}`); }
  if (filters.due === 'today') where.push(`(k.due_at AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))::date = (CURRENT_TIMESTAMP AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))::date`);
  if (filters.mine === 'true') { params.push(actor.id); where.push(`k.assignee_user_id = $${params.length}`); }
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM tasks k WHERE ${where.join(' AND ')}`, params);
  const total = count.rows[0].n;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(`SELECT k.id, k.title, k.status, k.due_at, k.source, p.label AS priority_label, u.full_name AS assignee_name, (k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP) AS overdue FROM tasks k JOIN task_priorities p ON p.id = k.priority_id JOIN users u ON u.id = k.assignee_user_id WHERE ${where.join(' AND ')} ORDER BY k.due_at ASC, k.id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  const items = result.rows.map((row: any) => ({ id: row.id, title: row.title, status: row.status, dueAt: row.due_at, source: row.source, priorityLabel: row.priority_label, assigneeName: row.assignee_name, overdue: row.overdue }));
  return { items, page, pageSize, total, totalPages };
}


export async function createQuotation(input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  const owner = await ownerFor(scope, actor, null);
  const id = await executeTransaction(async (client) => {
    const opportunityParams: unknown[] = [input.opportunityId];
    const opportunity = await client.query<any>(`SELECT o.id, o.account_id, o.status FROM opportunities o WHERE o.id = $1 AND ${scopeClause(scope, actor, opportunityParams, 'o')} FOR UPDATE`, opportunityParams);
    if (!opportunity.rows[0]) throw new AppError('Opportunity not found', 404);
    if (opportunity.rows[0].account_id !== input.accountId) throw new AppError('Choose the opportunity account', 400);
    if (opportunity.rows[0].status === 'LOST') throw new AppError('A lost opportunity cannot be quoted', 409);
    await assertLinks(client, input);
    const code = await currency(client);
    const priced = await priceLines(client, input.lines);
    const created = await client.query<{ id: string; quotation_no: string }>(
      `INSERT INTO quotations (quotation_no, revision, account_id, contact_id, project_id, opportunity_id, quote_date, valid_until, currency_code, terms_id, subtotal, discount_total, tax_total, grand_total, owner_user_id, team_id, created_by, updated_by)
       VALUES ('QUO-' || lpad(nextval('quotation_no_seq')::text, 6, '0'), 1, $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$13,$13) RETURNING id, quotation_no`,
      [input.accountId, input.contactId, input.projectId, input.opportunityId, input.quoteDate, input.validUntil, code, input.termsId, priced.subtotal, priced.discount, priced.tax, priced.total, owner.id, owner.team_id]
    );
    await insertLines(client, created.rows[0].id, priced.lines);
    await audit(client, req, actor.id, 'quotation.created', 'quotation', created.rows[0].id, { quotationNo: created.rows[0].quotation_no, revision: 1 });
    return created.rows[0].id;
  });
  return getQuotation(id, scope, actor);
}

async function priceLines(client: PoolClient, lines: Array<{ productId: string; description: string; quantity: string; rate: string; discountPct: string }>) {
  const priced = [];
  for (const line of lines) {
    const product = await client.query<any>(`SELECT p.id, p.name, p.is_active, u.id AS unit_id, t.rate FROM products p JOIN units u ON u.id = p.unit_id JOIN tax_categories t ON t.id = p.tax_category_id WHERE p.id = $1`, [line.productId]);
    if (!product.rows[0] || !product.rows[0].is_active) throw new AppError('Choose an active product', 400);
    const amounts = quoteLineAmounts(line.quantity, line.rate, line.discountPct, String(product.rows[0].rate));
    priced.push({ ...line, description: line.description || product.rows[0].name, unitId: product.rows[0].unit_id, taxRate: product.rows[0].rate, ...amounts });
  }
  return { lines: priced, ...sumQuoteLines(priced) };
}

async function insertLines(client: PoolClient, quotationId: string, lines: any[]) {
  let lineNo = 1;
  for (const line of lines) {
    await client.query(
      `INSERT INTO quotation_lines (quotation_id, line_no, product_id, description, quantity, unit_id, rate, discount_pct, tax_rate, line_subtotal, discount_amount, tax_amount, line_total)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [quotationId, lineNo, line.productId, line.description, line.quantity, line.unitId, line.rate, line.discountPct, line.taxRate, line.subtotal, line.discount, line.tax, line.total]
    );
    lineNo += 1;
  }
}

export async function getQuotation(id: string, scope: PermissionScope, actor: Actor) {
  const { query } = await import('../../config/database');
  const params: unknown[] = [id];
  const result = await query(`SELECT q.*, a.display_name AS account_name, o.opportunity_no FROM quotations q JOIN accounts a ON a.id = q.account_id JOIN opportunities o ON o.id = q.opportunity_id WHERE q.id = $1 AND ${scopeClause(scope, actor, params, 'q')}`, params);
  if (!result.rows[0]) throw new AppError('Quotation not found', 404);
  const lines = await query(`SELECT line_no, product_id, description, quantity::text, rate::text, discount_pct::text, tax_rate::text, line_total::text FROM quotation_lines WHERE quotation_id = $1 ORDER BY line_no`, [id]);
  const decisions = await query(`SELECT action, remarks, created_at FROM quotation_decisions WHERE quotation_id = $1 ORDER BY created_at`, [id]);
  const row = result.rows[0] as any;
  const policy = await query<{ max_line_discount_pct: string | null }>(`SELECT max_line_discount_pct::text FROM discount_policies LIMIT 1`);
  const limit = policy.rows[0]?.max_line_discount_pct;
  const exceedsDiscountPolicy = limit != null && lines.rows.some((line: any) => Number(line.discount_pct) > Number(limit));
  return { id: row.id, quotationNo: row.quotation_no, revision: row.revision, status: row.status, accountId: row.account_id, accountName: row.account_name, contactId: row.contact_id, projectId: row.project_id, opportunityId: row.opportunity_id, opportunityNo: row.opportunity_no, currencyCode: row.currency_code, subtotal: row.subtotal, discountTotal: row.discount_total, taxTotal: row.tax_total, grandTotal: row.grand_total, quoteDate: row.quote_date, validUntil: row.valid_until, termsId: row.terms_id, ownerUserId: row.owner_user_id, createdBy: row.created_by, lines: lines.rows, decisions: decisions.rows, discountLimit: limit, exceedsDiscountPolicy };
}

export async function updateDraftQuotation(id: string, input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT id, status FROM quotations q WHERE q.id = $1 AND ${scopeClause(scope, actor, params, 'q')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Quotation not found', 404);
    if (current.rows[0].status !== 'DRAFT') throw new AppError('Only a draft quotation can be edited. Create a revision instead.', 409);
    const priced = await priceLines(client, input.lines);
    await client.query(`UPDATE quotations SET contact_id = $2, project_id = $3, quote_date = $4, valid_until = $5, terms_id = $6, subtotal = $7, discount_total = $8, tax_total = $9, grand_total = $10, updated_by = $11, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id, input.contactId, input.projectId, input.quoteDate, input.validUntil, input.termsId, priced.subtotal, priced.discount, priced.tax, priced.total, actor.id]);
    await client.query(`DELETE FROM quotation_lines WHERE quotation_id = $1`, [id]);
    await insertLines(client, id, priced.lines);
    await audit(client, req, actor.id, 'quotation.updated', 'quotation', id, { status: 'DRAFT' });
  });
  return getQuotation(id, scope, actor);
}

export async function submitQuotation(id: string, scope: PermissionScope, actor: Actor, req: Request) {
  return quotationTransition(id, scope, actor, req, 'DRAFT', 'SUBMITTED', 'quotation.submitted');
}

export async function decideQuotation(id: string, action: 'APPROVED' | 'REJECTED', remarks: string | null, scope: PermissionScope, actor: Actor, req: Request) {
  return executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT q.id, q.status, q.created_by, q.owner_user_id, q.quotation_no FROM quotations q WHERE q.id = $1 AND ${scopeClause(scope, actor, params, 'q')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Quotation not found', 404);
    if (current.rows[0].status !== 'SUBMITTED') throw new AppError('That status change is not allowed', 400);
    if (current.rows[0].created_by === actor.id || current.rows[0].owner_user_id === actor.id) throw new AppError('You cannot approve your own quotation', 403);
    if (action === 'REJECTED' && (!remarks || remarks.trim().length < 8)) throw new AppError('Enter the reason for rejection', 400);
    await client.query(`UPDATE quotations SET status = $2, decided_at = CURRENT_TIMESTAMP, decided_by = $3, decision_remarks = $4, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id, action, actor.id, remarks]);
    await client.query(`INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks) VALUES ($1,$2,$3,$4)`, [id, action, actor.id, remarks]);
    await insertNotification({ userId: current.rows[0].owner_user_id, kind: `quotation.${action.toLowerCase()}`, title: `Quotation ${action.toLowerCase()}`, body: current.rows[0].quotation_no, entityType: 'quotation', entityId: id }, client);
    await audit(client, req, actor.id, `quotation.${action.toLowerCase()}`, 'quotation', id, { action });
    return true;
  }).then(() => getQuotation(id, scope, actor));
}

async function quotationTransition(id: string, scope: PermissionScope, actor: Actor, req: Request, from: string, to: string, action: string) {
  await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT q.id, q.status, q.owner_user_id, q.quotation_no, q.team_id, q.opportunity_id FROM quotations q WHERE q.id = $1 AND ${scopeClause(scope, actor, params, 'q')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Quotation not found', 404);
    if (current.rows[0].status !== from) throw new AppError('That status change is not allowed', 400);
    if (to === 'ACCEPTED') {
      await client.query(`SELECT id FROM opportunities WHERE id = $1 FOR UPDATE`, [current.rows[0].opportunity_id]);
      const accepted = await client.query(`SELECT id FROM quotations WHERE opportunity_id = $1 AND status = 'ACCEPTED' AND id <> $2 FOR UPDATE`, [current.rows[0].opportunity_id, id]);
      if (accepted.rows[0]) throw new AppError('This opportunity already has an accepted quotation', 409);
    }
    const stamp = to === 'SUBMITTED' ? 'submitted_at' : to === 'SENT' ? 'sent_at' : 'response_at';
    await client.query(`UPDATE quotations SET status = $2, ${stamp} = CURRENT_TIMESTAMP, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id, to, actor.id]);
    if (to === 'SUBMITTED') {
      await client.query(`INSERT INTO quotation_decisions (quotation_id, action, actor_user_id) VALUES ($1,'SUBMITTED',$2)`, [id, actor.id]);
      const approvers = await client.query<{ id: string }>(
        `SELECT DISTINCT u.id
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN role_permissions rp ON rp.role_id = ur.role_id
         JOIN permissions p ON p.id = rp.permission_id AND p.code = 'quotations.approve'
         WHERE u.is_active = TRUE AND u.id <> $1 AND rp.scope IN ('ALL', 'TEAM')
           AND (rp.scope = 'ALL' OR (u.team_id IS NOT NULL AND u.team_id = $2))`,
        [current.rows[0].owner_user_id, current.rows[0].team_id]
      );
      for (const approver of approvers.rows) {
        await insertNotification({
          userId: approver.id,
          kind: 'quotation.submitted',
          title: 'Quotation submitted',
          body: current.rows[0].quotation_no,
          entityType: 'quotation',
          entityId: id,
          dedupeKey: `quotation.submitted:${id}:${approver.id}`
        }, client);
      }
    }
    await audit(client, req, actor.id, action, 'quotation', id, { from, to });
  });
  return getQuotation(id, scope, actor);
}

export async function sendQuotation(id: string, scope: PermissionScope, actor: Actor, req: Request) {
  return quotationTransition(id, scope, actor, req, 'APPROVED', 'SENT', 'quotation.sent');
}

export async function respondQuotation(id: string, status: 'ACCEPTED' | 'DECLINED' | 'EXPIRED', scope: PermissionScope, actor: Actor, req: Request) {
  return quotationTransition(id, scope, actor, req, 'SENT', status, 'quotation.responded');
}

export async function reviseQuotation(id: string, scope: PermissionScope, actor: Actor, req: Request) {
  const createdId = await executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT * FROM quotations q WHERE q.id = $1 AND ${scopeClause(scope, actor, params, 'q')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Quotation not found', 404);
    if (!['APPROVED', 'SENT', 'REJECTED', 'DECLINED'].includes(current.rows[0].status)) throw new AppError('This quotation cannot be revised', 409);
    const revision = await client.query<{ revision: number }>(`SELECT COALESCE(MAX(revision), 0) + 1 AS revision FROM quotations WHERE quotation_no = $1`, [current.rows[0].quotation_no]);
    const copy = await client.query<{ id: string }>(
      `INSERT INTO quotations (quotation_no, revision, previous_quotation_id, account_id, contact_id, project_id, opportunity_id, quote_date, valid_until, currency_code, terms_id, subtotal, discount_total, tax_total, grand_total, owner_user_id, team_id, created_by, updated_by)
       SELECT quotation_no, $2, id, account_id, contact_id, project_id, opportunity_id, quote_date, valid_until, currency_code, terms_id, subtotal, discount_total, tax_total, grand_total, owner_user_id, team_id, $3, $3 FROM quotations WHERE id = $1 RETURNING id`,
      [id, revision.rows[0].revision, actor.id]
    );
    await client.query(`INSERT INTO quotation_lines (quotation_id, line_no, product_id, description, quantity, unit_id, rate, discount_pct, tax_rate, line_subtotal, discount_amount, tax_amount, line_total) SELECT $2, line_no, product_id, description, quantity, unit_id, rate, discount_pct, tax_rate, line_subtotal, discount_amount, tax_amount, line_total FROM quotation_lines WHERE quotation_id = $1`, [id, copy.rows[0].id]);
    await audit(client, req, actor.id, 'quotation.revised', 'quotation', copy.rows[0].id, { from: id, revision: revision.rows[0].revision });
    return copy.rows[0].id;
  });
  return getQuotation(createdId, scope, actor);
}

export async function quotationDocument(id: string, scope: PermissionScope, actor: Actor) {
  const quotation = await getQuotation(id, scope, actor);
  return quotationPdf([
    `Quotation ${quotation.quotationNo} revision ${quotation.revision}`,
    `Account: ${quotation.accountName}`,
    `Opportunity: ${quotation.opportunityNo}`,
    `Currency: ${quotation.currencyCode}`,
    `Status: ${quotation.status}`,
    ...quotation.lines.map((line: any) => `${line.line_no}. ${line.description} x ${line.quantity} @ ${formatMoney(quotation.currencyCode, line.rate)} = ${formatMoney(quotation.currencyCode, line.line_total)}`),
    `Subtotal ${formatMoney(quotation.currencyCode, quotation.subtotal)}`,
    `Discount ${formatMoney(quotation.currencyCode, quotation.discountTotal)}`,
    `Tax ${formatMoney(quotation.currencyCode, quotation.taxTotal)}`,
    `Total ${formatMoney(quotation.currencyCode, quotation.grandTotal)}`
  ]);
}

export async function listQuotations(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined> = {}) {
  const { query } = await import('../../config/database');
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where = [scopeClause(scope, actor, params, 'q')];
  if (filters.q) { params.push(`%${filters.q.trim()}%`); where.push(`(q.quotation_no ILIKE $${params.length} OR a.display_name ILIKE $${params.length})`); }
  pushUuid(params, where, 'q.account_id', filters.accountId);
  pushUuid(params, where, 'q.opportunity_id', filters.opportunityId);
  if (filters.status) { params.push(filters.status); where.push(`q.status = $${params.length}`); }
  pushDate(params, where, 'q.quote_date', filters.from, filters.to);
  const whereSql = where.join(' AND ');
  const from = `FROM quotations q JOIN accounts a ON a.id = q.account_id WHERE ${whereSql}`;
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n ${from}`, params);
  const total = count.rows[0].n;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(
    `SELECT q.id, q.quotation_no, q.revision, q.status, q.grand_total::text, q.currency_code, q.quote_date::text, q.account_id, q.opportunity_id, a.display_name AS account_name
     ${from} ORDER BY q.created_at DESC, q.id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const items = result.rows.map((row: any) => ({ id: row.id, quotationNo: row.quotation_no, revision: row.revision, status: row.status, grandTotal: row.grand_total, currencyCode: row.currency_code, quoteDate: row.quote_date, accountId: row.account_id, accountName: row.account_name, opportunityId: row.opportunity_id }));
  return { items, page, pageSize, total, totalPages };
}

const COMPLAINT_NEXT: Record<string, string[]> = {
  NEW: ['ASSIGNED'], ASSIGNED: ['IN_PROGRESS'], IN_PROGRESS: ['WAITING', 'RESOLVED'], WAITING: ['IN_PROGRESS'], RESOLVED: ['CLOSURE_REQUESTED'], CLOSURE_REQUESTED: ['CLOSED', 'IN_PROGRESS'], CLOSED: ['REOPENED'], REOPENED: ['IN_PROGRESS']
};

export async function createComplaint(input: Record<string, any>, scope: PermissionScope, actor: Actor, req: Request) {
  const assigneeId = scope === 'ASSIGNED' ? actor.id : input.assigneeUserId;
  return executeTransaction(async (client) => {
    const assignee = await serviceUser(client, assigneeId || actor.id);
    if (scope === 'ASSIGNED' && assignee.id !== actor.id) throw new AppError('You can only assign a complaint to yourself', 403);
    const account = await client.query(`SELECT id, is_active FROM accounts WHERE id = $1 FOR UPDATE`, [input.accountId]);
    if (!account.rows[0]?.is_active) throw new AppError('Choose an active account', input.accountId && account.rows[0] ? 409 : 404);
    await assertLinks(client, input);
    const created = await client.query<{ id: string; complaint_no: string }>(
      `INSERT INTO complaints (complaint_no, account_id, contact_id, project_id, category_id, priority_id, subject, description, impact, received_date, assignee_user_id, owner_user_id, team_id, status, created_by, updated_by)
       VALUES ('TCK-' || lpad(nextval('complaint_no_seq')::text, 6, '0'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,'ASSIGNED',$12,$12) RETURNING id, complaint_no`,
      [input.accountId, input.contactId, input.projectId, input.categoryId, input.priorityId, input.subject, input.description, input.impact, input.receivedDate, assignee.id, assignee.team_id, actor.id]
    );
    await client.query(`INSERT INTO complaint_events (complaint_id, to_status, actor_user_id) VALUES ($1,'ASSIGNED',$2)`, [created.rows[0].id, actor.id]);
    if (assignee.id !== actor.id) await insertNotification({ userId: assignee.id, kind: 'complaint.assigned', title: 'Complaint assigned', body: created.rows[0].complaint_no, entityType: 'complaint', entityId: created.rows[0].id }, client);
    await audit(client, req, actor.id, 'complaint.created', 'complaint', created.rows[0].id, { complaintNo: created.rows[0].complaint_no, accountId: input.accountId });
    return { id: created.rows[0].id, complaintNo: created.rows[0].complaint_no };
  });
}

async function serviceUser(client: PoolClient, id: string) {
  const result = await client.query<{ id: string; team_id: string | null }>(
    `SELECT u.id, u.team_id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE u.id = $1 AND u.is_active = TRUE AND r.code = 'SERVICE_EXECUTIVE'`,
    [id]
  );
  if (!result.rows[0]) throw new AppError('Choose an active service executive', 400);
  return result.rows[0];
}

export async function changeComplaintStatus(id: string, status: string, note: string | null, scope: PermissionScope, actor: Actor, req: Request, canClose: boolean) {
  return executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<any>(`SELECT c.id, c.status, c.waiting_started_at, c.sla_paused_seconds FROM complaints c WHERE c.id = $1 AND ${scopeClause(scope, actor, params, 'c')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Complaint not found', 404);
    if (!(COMPLAINT_NEXT[current.rows[0].status] ?? []).includes(status)) throw new AppError('That status change is not allowed', 400);
    if (status === 'CLOSED' && !canClose) throw new AppError('Only an administrator can confirm closure', 403);
    if (status === 'WAITING' && (!note || note.trim().length < 8)) throw new AppError('Record why the complaint is waiting and the next review date in the note', 400);
    if (status === 'CLOSURE_REQUESTED' && (!note || note.trim().length < 8)) throw new AppError('Enter the resolution summary', 400);
    let paused = Number(current.rows[0].sla_paused_seconds);
    let waitingStarted: Date | null = current.rows[0].waiting_started_at;
    if (current.rows[0].status === 'WAITING' && status !== 'WAITING' && waitingStarted) {
      paused += Math.max(0, Math.floor((Date.now() - new Date(waitingStarted).getTime()) / 1000));
      waitingStarted = null;
    }
    if (status === 'WAITING') waitingStarted = new Date();
    await client.query(
      `UPDATE complaints SET status = $2::varchar, waiting_reason = CASE WHEN $2::varchar = 'WAITING' THEN $3::varchar ELSE waiting_reason END, next_review_date = CASE WHEN $2::varchar = 'WAITING' THEN CURRENT_DATE + 7 ELSE next_review_date END, resolution_summary = CASE WHEN $2::varchar = 'CLOSURE_REQUESTED' THEN $3::text ELSE resolution_summary END, waiting_started_at = $4, sla_paused_seconds = $5, closure_requested_at = CASE WHEN $2::varchar = 'CLOSURE_REQUESTED' THEN CURRENT_TIMESTAMP ELSE closure_requested_at END, closed_at = CASE WHEN $2::varchar = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE NULL END, closed_by = CASE WHEN $2::varchar = 'CLOSED' THEN $6::uuid ELSE NULL END,
       first_response_at = CASE WHEN $2::varchar = 'IN_PROGRESS' AND first_response_at IS NULL THEN CURRENT_TIMESTAMP ELSE first_response_at END,
       pause_seconds_at_resolution = CASE WHEN $2::varchar = 'RESOLVED' AND first_resolved_at IS NULL THEN $5 ELSE pause_seconds_at_resolution END,
       first_resolved_at = CASE WHEN $2::varchar = 'RESOLVED' AND first_resolved_at IS NULL THEN CURRENT_TIMESTAMP ELSE first_resolved_at END,
       updated_by = $6::uuid, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id, status, note, waitingStarted, paused, actor.id]
    );
    await client.query(`INSERT INTO complaint_events (complaint_id, from_status, to_status, actor_user_id, note) VALUES ($1,$2,$3,$4,$5)`, [id, current.rows[0].status, status, actor.id, note]);
    await audit(client, req, actor.id, 'complaint.status_changed', 'complaint', id, { from: current.rows[0].status, to: status });
    return { id, status };
  });
}

export async function reassignComplaint(id: string, assigneeUserId: string, scope: PermissionScope, actor: Actor, req: Request) {
  return executeTransaction(async (client) => {
    const params: unknown[] = [id];
    const current = await client.query<{ assignee_user_id: string; complaint_no: string }>(`SELECT c.assignee_user_id, c.complaint_no FROM complaints c WHERE c.id = $1 AND ${scopeClause(scope, actor, params, 'c')} FOR UPDATE`, params);
    if (!current.rows[0]) throw new AppError('Complaint not found', 404);
    const assignee = await serviceUser(client, assigneeUserId);
    if (scope === 'ASSIGNED' && assignee.id !== actor.id) throw new AppError('You can only assign a complaint to yourself', 403);
    if (assignee.id === current.rows[0].assignee_user_id) return { id, assigneeUserId: assignee.id };
    await client.query(`UPDATE complaints SET assignee_user_id = $2, team_id = $3, updated_by = $4, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id, assignee.id, assignee.team_id, actor.id]);
    await audit(client, req, actor.id, 'complaint.reassigned', 'complaint', id, { from: current.rows[0].assignee_user_id, to: assignee.id });
    if (assignee.id !== actor.id) {
      await insertNotification({ userId: assignee.id, kind: 'complaint.assigned', title: 'Complaint assigned', body: current.rows[0].complaint_no, entityType: 'complaint', entityId: id, dedupeKey: `complaint.assigned:${id}:${assignee.id}` }, client);
    }
    return { id, assigneeUserId: assignee.id };
  });
}

export async function listComplaints(scope: PermissionScope, actor: Actor, filters: Record<string, string | undefined> = {}) {
  const { query } = await import('../../config/database');
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where = [scopeClause(scope, actor, params, 'c')];
  if (filters.q) { params.push(`%${filters.q.trim()}%`); where.push(`(c.complaint_no ILIKE $${params.length} OR c.subject ILIKE $${params.length})`); }
  if (filters.status) { params.push(filters.status); where.push(`c.status = $${params.length}`); }
  pushUuid(params, where, 'c.priority_id', filters.priorityId);
  pushUuid(params, where, 'c.assignee_user_id', filters.assigneeId);
  pushUuid(params, where, 'c.account_id', filters.accountId);
  pushUuid(params, where, 'c.team_id', filters.teamId);
  if (filters.sla === 'breached') {
    where.push(`c.first_resolved_at IS NULL AND c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED') AND c.created_at + make_interval(hours => p.resolution_hours) + make_interval(secs => c.sla_paused_seconds + CASE WHEN c.status = 'WAITING' AND c.waiting_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - c.waiting_started_at))))::int ELSE 0 END) < CURRENT_TIMESTAMP`);
  }
  const whereSql = where.join(' AND ');
  const from = `FROM complaints c JOIN accounts a ON a.id = c.account_id JOIN users u ON u.id = c.assignee_user_id JOIN complaint_priorities p ON p.id = c.priority_id WHERE ${whereSql}`;
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n ${from}`, params);
  const total = count.rows[0].n;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(
    `SELECT c.id, c.complaint_no, c.subject, c.status, c.received_date::text, c.first_resolved_at, a.display_name AS account_name, u.full_name AS assignee_name,
            c.created_at + make_interval(hours => p.resolution_hours) + make_interval(secs => COALESCE(c.pause_seconds_at_resolution, c.sla_paused_seconds + CASE WHEN c.status = 'WAITING' AND c.waiting_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - c.waiting_started_at))))::int ELSE 0 END)) AS resolution_deadline
     ${from} ORDER BY c.created_at DESC, c.id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const items = result.rows.map((row: any) => ({
    id: row.id, complaintNo: row.complaint_no, subject: row.subject, status: row.status, receivedDate: row.received_date, accountName: row.account_name, assigneeName: row.assignee_name,
    resolutionState: slaState(new Date(row.resolution_deadline), row.first_resolved_at ? new Date(row.first_resolved_at) : null, 4 * 60 * 60 * 1000)
  }));
  return { items, page, pageSize, total, totalPages };
}

export async function getComplaint(id: string, scope: PermissionScope, actor: Actor) {
  const { query } = await import('../../config/database');
  const params: unknown[] = [id];
  const result = await query(`SELECT c.*, c.received_date::text, c.created_at, c.first_response_at, c.first_resolved_at, a.display_name AS account_name, p.label AS priority_label, p.response_hours, p.resolution_hours, cat.label AS category_label,
    c.created_at + make_interval(hours => p.response_hours) AS response_deadline,
    c.created_at + make_interval(hours => p.resolution_hours) + make_interval(secs => COALESCE(c.pause_seconds_at_resolution, c.sla_paused_seconds + CASE WHEN c.status = 'WAITING' AND c.waiting_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - c.waiting_started_at))))::int ELSE 0 END)) AS resolution_deadline
    FROM complaints c JOIN accounts a ON a.id = c.account_id JOIN complaint_priorities p ON p.id = c.priority_id JOIN complaint_categories cat ON cat.id = c.category_id WHERE c.id = $1 AND ${scopeClause(scope, actor, params, 'c')}`, params);
  if (!result.rows[0]) throw new AppError('Complaint not found', 404);
  const row = result.rows[0] as any;
  const events = await query(`SELECT from_status, to_status, note, created_at FROM complaint_events WHERE complaint_id = $1 ORDER BY created_at`, [id]);
  const notices = await query(`SELECT kind, created_at FROM complaint_sla_notices WHERE complaint_id = $1 ORDER BY created_at`, [id]);
  const responseDeadline = new Date(row.response_deadline);
  const resolutionDeadline = new Date(row.resolution_deadline);
  return {
    id: row.id, complaintNo: row.complaint_no, subject: row.subject, description: row.description, impact: row.impact, status: row.status,
    accountId: row.account_id, accountName: row.account_name, contactId: row.contact_id, projectId: row.project_id,
    priorityLabel: row.priority_label, categoryLabel: row.category_label, receivedDate: row.received_date, createdAt: row.created_at,
    responseHours: row.response_hours, resolutionHours: row.resolution_hours, slaPausedSeconds: row.sla_paused_seconds,
    firstResponseAt: row.first_response_at, firstResolvedAt: row.first_resolved_at,
    responseDeadline, resolutionDeadline,
    responseState: slaState(responseDeadline, row.first_response_at ? new Date(row.first_response_at) : null, 60 * 60 * 1000),
    resolutionState: slaState(resolutionDeadline, row.first_resolved_at ? new Date(row.first_resolved_at) : null, 4 * 60 * 60 * 1000),
    waitingReason: row.waiting_reason, nextReviewDate: row.next_review_date, resolutionSummary: row.resolution_summary,
    events: events.rows, slaNotices: notices.rows
  };
}

function slaState(deadline: Date, completedAt: Date | null, warningMs: number): 'met' | 'breached' | 'due_soon' | 'on_track' {
  if (completedAt) return completedAt.getTime() <= deadline.getTime() ? 'met' : 'breached';
  const now = Date.now();
  if (now >= deadline.getTime()) return 'breached';
  if (now >= deadline.getTime() - warningMs) return 'due_soon';
  return 'on_track';
}

export async function referenceLists() {
  const { query } = await import('../../config/database');
  const tables = ['enquiry_sources', 'enquiry_categories', 'enquiry_close_reasons', 'opportunity_stages', 'opportunity_loss_reasons', 'activity_types', 'task_priorities', 'complaint_categories', 'complaint_priorities', 'complaint_resolution_codes', 'units', 'tax_categories', 'product_categories', 'interest_categories', 'quotation_terms', 'industries', 'account_types'];
  const lists: Record<string, unknown[]> = {};
  for (const table of tables) {
    const result = await query(`SELECT id, code, label, is_active FROM ${table} ORDER BY label`);
    lists[table] = result.rows;
  }
  const subResult = await query(`SELECT s.id, s.category_id, c.label AS category_label, s.label, s.is_active FROM interest_subcategories s JOIN interest_categories c ON c.id = s.category_id ORDER BY c.label, s.label`);
  lists.interest_subcategories = subResult.rows;
  return lists;
}

export async function updateMaster(kind: string, id: string, label: string, isActive: boolean, actorId: string, req: Request) {
  if (!MASTER_TABLES.has(kind)) throw new AppError('That list cannot be edited here', 404);
  const { query } = await import('../../config/database');
  try {
    const result = await query(`UPDATE ${kind} SET label = $2, is_active = $3 WHERE id = $1 RETURNING id`, [id, label, isActive]);
    if (result.rowCount !== 1) throw new AppError('Master value not found', 404);
    await insertAudit({ actorUserId: actorId, action: 'master.updated', entityType: kind, entityId: id, metadata: { label, isActive }, ...requestContext(req) });
    return { id, label, isActive };
  } catch (error: any) {
    if (error?.code === '23505') throw new AppError('That value already exists', 409);
    throw error;
  }
}

export async function createMaster(kind: string, label: string, actorId: string, req: Request, categoryId?: string | null) {
  if (!CREATABLE_MASTERS.has(kind)) throw new AppError('That list cannot be extended here', 404);
  const { query } = await import('../../config/database');
  if (kind === 'interest_subcategories') {
    if (!categoryId) throw new AppError('Choose an interest category first', 400);
    const parent = await query<{ id: string }>(`SELECT id FROM interest_categories WHERE id = $1`, [categoryId]);
    if (!parent.rows[0]) throw new AppError('Choose a valid interest category', 400);
    try {
      const created = await query<{ id: string }>(`INSERT INTO interest_subcategories (category_id, label) VALUES ($1,$2) RETURNING id`, [categoryId, label]);
      await insertAudit({ actorUserId: actorId, action: 'master.created', entityType: kind, entityId: created.rows[0].id, metadata: { categoryId, label }, ...requestContext(req) });
      return { id: created.rows[0].id, categoryId, label, isActive: true };
    } catch (error: any) {
      if (error?.code === '23505') throw new AppError('That value already exists', 409);
      throw error;
    }
  }
  const code = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
  if (!/^[A-Z0-9_]{2,40}$/.test(code)) throw new AppError('Enter a name that can be stored as a code', 400);
  try {
    const created = await query<{ id: string }>(`INSERT INTO ${kind} (code, label) VALUES ($1,$2) RETURNING id`, [code, label]);
    await insertAudit({ actorUserId: actorId, action: 'master.created', entityType: kind, entityId: created.rows[0].id, metadata: { code, label }, ...requestContext(req) });
    return { id: created.rows[0].id, code, label, isActive: true };
  } catch (error: any) {
    if (error?.code === '23505') throw new AppError('That value already exists', 409);
    throw error;
  }
}

export async function discountPolicy() {
  const { query } = await import('../../config/database');
  const result = await query<{ max_line_discount_pct: string | null }>(`SELECT max_line_discount_pct::text FROM discount_policies LIMIT 1`);
  return { maxLineDiscountPct: result.rows[0]?.max_line_discount_pct ?? null };
}

export async function saveDiscountPolicy(value: string | null, actorId: string, req: Request) {
  if (value != null && !/^(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)$/.test(value)) throw new AppError('Discount limit must be from 0 to 100', 400);
  const { query } = await import('../../config/database');
  await query(`UPDATE discount_policies SET max_line_discount_pct = $1, updated_by = $2, updated_at = CURRENT_TIMESTAMP WHERE id = TRUE`, [value, actorId]);
  await insertAudit({ actorUserId: actorId, action: 'discount_policy.updated', entityType: 'discount_policy', entityId: null, metadata: { maxLineDiscountPct: value }, ...requestContext(req) });
  return discountPolicy();
}

export async function notificationTemplates() {
  const { query } = await import('../../config/database');
  const result = await query(`SELECT kind, title, body, is_active FROM notification_templates ORDER BY kind`);
  return result.rows;
}

export async function saveNotificationTemplate(kind: string, title: string, body: string, isActive: boolean, actorId: string, req: Request) {
  if (title.trim().length < 2 || title.trim().length > 120) throw new AppError('Enter a title', 400);
  if (!body.includes('{{body}}') || body.length > 400) throw new AppError('Keep {{body}} in the message', 400);
  const { query } = await import('../../config/database');
  const result = await query(`UPDATE notification_templates SET title = $2, body = $3, is_active = $4, updated_at = CURRENT_TIMESTAMP WHERE kind = $1 RETURNING kind`, [kind, title.trim(), body, isActive]);
  if (result.rowCount !== 1) throw new AppError('Template not found', 404);
  await insertAudit({ actorUserId: actorId, action: 'notification_template.updated', entityType: 'notification_template', entityId: null, metadata: { kind }, ...requestContext(req) });
  return { kind, title: title.trim(), body, isActive };
}

export async function complaintAccountLookup(term: string) {
  const q = term.trim();
  if (q.length < 2) return [];
  const { query } = await import('../../config/database');
  const result = await query(`SELECT id, account_code, display_name FROM accounts WHERE is_active = TRUE AND (account_code ILIKE $1 OR display_name ILIKE $1) ORDER BY display_name LIMIT 20`, [`%${q}%`]);
  return result.rows.map((row: any) => ({ id: row.id, accountCode: row.account_code, displayName: row.display_name }));
}

export async function complaintAccountLinks(accountId: string, filters: Record<string, string | undefined> = {}) {
  const { query } = await import('../../config/database');
  const { page, pageSize } = pageWindow(filters);
  const account = await query(`SELECT id FROM accounts WHERE id = $1 AND is_active = TRUE`, [accountId]);
  if (!account.rows[0]) throw new AppError('Choose an active account', 404);
  const offset = (page - 1) * pageSize;
  const [contacts, contactCount, projects, projectCount] = await Promise.all([
    query(`SELECT id, full_name FROM contacts WHERE account_id = $1 AND is_active = TRUE ORDER BY full_name ASC, id ASC LIMIT $2 OFFSET $3`, [accountId, pageSize, offset]),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM contacts WHERE account_id = $1 AND is_active = TRUE`, [accountId]),
    query(`SELECT id, project_code, name FROM projects WHERE account_id = $1 AND is_active = TRUE ORDER BY name ASC, id ASC LIMIT $2 OFFSET $3`, [accountId, pageSize, offset]),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM projects WHERE account_id = $1 AND is_active = TRUE`, [accountId])
  ]);
  const contactTotal = contactCount.rows[0].n;
  const projectTotal = projectCount.rows[0].n;
  return {
    contacts: contacts.rows.map((row: any) => ({ id: row.id, name: row.full_name })),
    projects: projects.rows.map((row: any) => ({ id: row.id, code: row.project_code, name: row.name })),
    pagination: {
      contacts: { page, pageSize, total: contactTotal, totalPages: contactTotal === 0 ? 0 : Math.ceil(contactTotal / pageSize) },
      projects: { page, pageSize, total: projectTotal, totalPages: projectTotal === 0 ? 0 : Math.ceil(projectTotal / pageSize) }
    }
  };
}

export async function complaintAssignees() {
  const { query } = await import('../../config/database');
  const result = await query(`SELECT u.id, u.full_name FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE r.code = 'SERVICE_EXECUTIVE' AND u.is_active = TRUE ORDER BY u.full_name`);
  return result.rows.map((row: any) => ({ id: row.id, name: row.full_name }));
}

export async function createProduct(input: Record<string, any>, actorId: string, req: Request) {
  const { query } = await import('../../config/database');
  try {
    const created = await query<{ id: string }>(
      `INSERT INTO products (code, name, description, category_id, unit_id, tax_category_id, default_price, is_active, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING id`,
      [input.code, input.name, input.description, input.categoryId, input.unitId, input.taxCategoryId, input.defaultPrice, input.isActive, actorId]
    );
    await insertAudit({ actorUserId: actorId, action: 'product.created', entityType: 'product', entityId: created.rows[0].id, metadata: { code: input.code }, ...requestContext(req) });
    return { id: created.rows[0].id };
  } catch (error) {
    if ((error as { code?: string })?.code === '23505') {
      throw new AppError('A product with this code already exists', 409);
    }
    throw error;
  }
}

export async function createProductWithAttachments(
  input: Record<string, any>,
  files: Array<{ filename: string; contentType: string; bytes: Buffer }>,
  actorId: string,
  req: Request
) {
  const { checkDocumentFile } = await import('../documents/documents.files');
  const { insertDocumentInTransaction } = await import('../documents/documents.service');
  for (const file of files) {
    try {
      checkDocumentFile(file.filename, file.contentType, file.bytes);
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'The file is not allowed', 400);
    }
  }
  const cleanups: Array<() => Promise<void>> = [];
  try {
    return await executeTransaction(async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO products (code, name, description, category_id, unit_id, tax_category_id, default_price, is_active, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING id`,
        [input.code, input.name, input.description, input.categoryId, input.unitId, input.taxCategoryId, input.defaultPrice, input.isActive, actorId]
      );
      const productId = created.rows[0].id;
      await insertAudit({ actorUserId: actorId, action: 'product.created', entityType: 'product', entityId: productId, metadata: { code: input.code }, ...requestContext(req) }, client);
      for (const file of files) {
        const stored = await insertDocumentInTransaction(client, actorId, 'PRODUCT', productId, file.filename, file.contentType, file.bytes, req);
        if (stored.cleanup) cleanups.push(stored.cleanup);
      }
      return { id: productId };
    });
  } catch (error) {
    for (const cleanup of cleanups) await cleanup();
    if ((error as { code?: string })?.code === '23505') {
      throw new AppError('A product with this code already exists', 409);
    }
    throw error;
  }
}

export async function updateProduct(id: string, input: Record<string, any>, actorId: string, req: Request) {
  const { query } = await import('../../config/database');
  const current = await query<{ id: string; code: string }>(`SELECT id, code FROM products WHERE id = $1`, [id]);
  if (!current.rows[0]) throw new AppError('Product not found', 404);
  if (String(input.code).toUpperCase() !== current.rows[0].code) throw new AppError('The product code cannot be changed', 409);
  await query(
    `UPDATE products
     SET name = $2, description = $3, category_id = $4, unit_id = $5, tax_category_id = $6, default_price = $7, is_active = $8, updated_by = $9, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [id, input.name, input.description, input.categoryId, input.unitId, input.taxCategoryId, input.defaultPrice, input.isActive, actorId]
  );
  await insertAudit({ actorUserId: actorId, action: 'product.updated', entityType: 'product', entityId: id, metadata: { code: current.rows[0].code, isActive: input.isActive }, ...requestContext(req) });
  return { id, code: current.rows[0].code, isActive: input.isActive };
}

export async function listProducts(filters: Record<string, string | undefined>) {
  const { query } = await import('../../config/database');
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where: string[] = [];
  if (filters.active !== 'false') where.push('p.is_active = TRUE');
  const term = filters.q?.trim();
  if (term) {
    params.push(`%${term}%`);
    where.push(`(p.code ILIKE $${params.length} OR p.name ILIKE $${params.length})`);
  }
  if (filters.categoryId && RECORD_UUID.test(filters.categoryId)) {
    params.push(filters.categoryId);
    where.push(`p.category_id = $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM products p ${whereSql}`, params);
  const total = count.rows[0]?.total ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(
    `SELECT p.id, p.code, p.name, p.description, p.default_price::text, p.is_active, p.category_id, p.unit_id, p.tax_category_id, u.label AS unit_label, t.rate::text AS tax_rate
     FROM products p
     JOIN units u ON u.id = p.unit_id
     JOIN tax_categories t ON t.id = p.tax_category_id
     ${whereSql}
     ORDER BY p.name ASC, p.id ASC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const items = result.rows.map((row: any) => ({
    id: row.id, code: row.code, name: row.name, description: row.description, defaultPrice: row.default_price, isActive: row.is_active,
    categoryId: row.category_id, unitId: row.unit_id, taxCategoryId: row.tax_category_id, unitLabel: row.unit_label, taxRate: row.tax_rate,
    attachments: [] as Array<{
      id: string;
      documentNo: string;
      originalFilename: string;
      fileExtension: string;
      mimeType: string;
      fileSize: number;
      downloadable: boolean;
      url: string | null;
    }>
  }));
  if (items.length > 0) {
    const docs = await query<{
      id: string;
      document_no: string;
      parent_id: string;
      original_filename: string;
      file_extension: string;
      mime_type: string;
      file_size: number;
      storage_provider: string;
      storage_status: string;
    }>(
      `SELECT id, document_no, parent_id, original_filename, file_extension, mime_type, file_size, storage_provider, storage_status
       FROM documents
       WHERE parent_type = 'PRODUCT' AND parent_id = ANY($1::uuid[]) AND deleted_at IS NULL
       ORDER BY created_at ASC, id ASC`,
      [items.map((item) => item.id)]
    );
    const byProduct = new Map<string, typeof items[number]['attachments']>();
    for (const doc of docs.rows) {
      const downloadable = doc.storage_status === 'STORED' && doc.storage_provider !== 'MOCK';
      const entry = {
        id: doc.id,
        documentNo: doc.document_no,
        originalFilename: doc.original_filename,
        fileExtension: doc.file_extension,
        mimeType: doc.mime_type,
        fileSize: doc.file_size,
        downloadable,
        url: downloadable ? `/documents/${doc.id}/download` : null
      };
      const list = byProduct.get(doc.parent_id);
      if (list) list.push(entry);
      else byProduct.set(doc.parent_id, [entry]);
    }
    for (const item of items) item.attachments = byProduct.get(item.id) ?? [];
  }
  const currency = await query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
  return { items, page, pageSize, total, totalPages, currencyCode: currency.rows[0]?.currency_code ?? null };
}

type ReportFilters = {
  from?: string | null;
  to?: string | null;
  ownerId?: string | null;
  teamId?: string | null;
  status?: string | null;
  assigneeId?: string | null;
  priorityId?: string | null;
  salesExecutiveId?: string | null;
  serviceExecutiveId?: string | null;
  accountId?: string | null;
};

function dubaiWindow(column: string, params: unknown[], from: string | null, to: string | null) {
  params.push(from, to);
  const start = params.length - 1;
  const end = params.length;
  const zone = `(SELECT timezone FROM organization_profile LIMIT 1)`;
  return `($${start}::date IS NULL OR ${column} >= ($${start}::timestamp AT TIME ZONE ${zone})) AND ($${end}::date IS NULL OR ${column} < (($${end}::date + 1)::timestamp AT TIME ZONE ${zone}))`;
}

function dateSpan(column: string, params: unknown[], from: string | null, to: string | null) {
  params.push(from, to);
  const start = params.length - 1;
  const end = params.length;
  return `($${start}::date IS NULL OR ${column} >= $${start}::date) AND ($${end}::date IS NULL OR ${column} <= $${end}::date)`;
}

export async function salesReport(scope: PermissionScope, actor: Actor, filters: ReportFilters = {}) {
  const from = filters.from ?? null;
  const to = filters.to ?? null;
  const salesId = filters.salesExecutiveId ?? filters.ownerId ?? null;
  const serviceId = filters.serviceExecutiveId ?? null;
  const accountId = filters.accountId ?? null;
  const { query } = await import('../../config/database');
  const narrow = (params: unknown[], alias: 'e' | 'o' | 'v' | 'k' | 'q' | 's', ownerColumn: string, withStatus = false) => {
    const clause = scopeClause(scope, actor, params, alias);
    params.push(salesId, filters.teamId ?? null, accountId);
    const owner = params.length - 2;
    const team = params.length - 1;
    const acct = params.length;
    let sql = `${clause} AND ($${owner}::uuid IS NULL OR ${ownerColumn} = $${owner}::uuid) AND ($${team}::uuid IS NULL OR ${alias}.team_id = $${team}::uuid) AND ($${acct}::uuid IS NULL OR ${alias}.account_id = $${acct}::uuid)`;
    if (alias === 'k' && salesId) {
      sql += ` AND k.complaint_id IS NULL`;
    } else if (alias === 'v' && salesId) {
      sql += ` AND v.complaint_id IS NULL`;
    }
    if (withStatus) {
      params.push(filters.status ?? null);
      sql += ` AND ($${params.length}::varchar IS NULL OR ${alias}.status = $${params.length}::varchar)`;
    }
    return sql;
  };
  const narrowTasks = (params: unknown[]) => {
    const clause = scopeClause(scope, actor, params, 'k');
    params.push(salesId, serviceId, filters.teamId ?? null, accountId);
    const sIdx = params.length - 3;
    const svcIdx = params.length - 2;
    const teamIdx = params.length - 1;
    const acctIdx = params.length;
    let execSql = 'TRUE';
    if (salesId && serviceId) {
      execSql = `((k.assignee_user_id = $${sIdx}::uuid AND k.complaint_id IS NULL) OR (k.assignee_user_id = $${svcIdx}::uuid AND k.complaint_id IS NOT NULL))`;
    } else if (salesId) {
      execSql = `k.assignee_user_id = $${sIdx}::uuid AND k.complaint_id IS NULL`;
    } else if (serviceId) {
      execSql = `k.assignee_user_id = $${svcIdx}::uuid AND k.complaint_id IS NOT NULL`;
    }
    return `${clause} AND ${execSql} AND ($${teamIdx}::uuid IS NULL OR k.team_id = $${teamIdx}::uuid) AND ($${acctIdx}::uuid IS NULL OR k.account_id = $${acctIdx}::uuid)`;
  };
  const opportunityParams: unknown[] = [];
  const taskParams: unknown[] = [];
  const quotationParams: unknown[] = [];
  const enquiryParams: unknown[] = [];
  const sourceParams: unknown[] = [];
  const categoryParams: unknown[] = [];
  const ownerParams: unknown[] = [];
  const openOwnerParams: unknown[] = [];
  const openTeamParams: unknown[] = [];
  const activityParams: unknown[] = [];
  const revenueParams: unknown[] = [];
  const ageingParams: unknown[] = [];
  const closureParams: unknown[] = [];
  const performanceParams: unknown[] = [];
  const forecastMonthParams: unknown[] = [];
  const forecastStageParams: unknown[] = [];
  const forecastOwnerParams: unknown[] = [];
  const wonParams: unknown[] = [];
  const enquiryOwnerParams: unknown[] = [];
  const createdParams: unknown[] = [];
  const activityOwnerParams: unknown[] = [];
  const visitParams: unknown[] = [];
  const followParams: unknown[] = [];
  const inBatches = async <T>(jobs: Array<() => Promise<T>>) => {
    const results: T[] = [];
    for (let index = 0; index < jobs.length; index += 4) results.push(...await Promise.all(jobs.slice(index, index + 4).map((job) => job())));
    return results;
  };
  const [pipeline, tasks, quotes, enquiries, sources, categories, owners, openOwners, openTeams, activities, revenue, ageing, closureMonths, performance, forecastMonths, forecastStages, forecastOwners, wonValue, enquiryOwners, created, activityOwners, visits, followUps] = await inBatches([
    () => query(`SELECT s.code, s.label, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o JOIN opportunity_stages s ON s.id = o.stage_id WHERE ${narrow(opportunityParams, 'o', 'o.owner_user_id', true)} GROUP BY s.code, s.label ORDER BY s.code`, opportunityParams),
    () => query(`SELECT COUNT(*) FILTER (WHERE k.status IN ('OPEN','IN_PROGRESS'))::int AS open, COUNT(*) FILTER (WHERE k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP)::int AS overdue, COUNT(*) FILTER (WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP)::int AS overdue_follow_ups, COUNT(*) FILTER (WHERE k.source = 'ENQUIRY_FOLLOW_UP' AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP)::int AS overdue_enquiry_follow_ups FROM tasks k WHERE ${narrowTasks(taskParams)}`, taskParams),
    () => query(`SELECT q.status, COUNT(*)::int AS count, COALESCE(SUM(q.grand_total), 0)::text AS value FROM quotations q WHERE ${narrow(quotationParams, 'q', 'q.owner_user_id')} GROUP BY q.status ORDER BY q.status`, quotationParams),
    () => query(`SELECT e.status, COUNT(*)::int AS count FROM enquiries e WHERE ${narrow(enquiryParams, 'e', 'e.owner_user_id')} GROUP BY e.status ORDER BY e.status`, enquiryParams),
    () => query(`SELECT s.label, COUNT(*)::int AS count FROM enquiries e JOIN enquiry_sources s ON s.id = e.source_id WHERE ${narrow(sourceParams, 'e', 'e.owner_user_id')} GROUP BY s.label ORDER BY s.label`, sourceParams),
    () => query(`SELECT c.label, COUNT(*)::int AS count FROM enquiries e JOIN enquiry_categories c ON c.id = e.category_id WHERE ${narrow(categoryParams, 'e', 'e.owner_user_id')} GROUP BY c.label ORDER BY c.label`, categoryParams),
    () => query(`SELECT u.full_name AS owner, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o JOIN users u ON u.id = o.owner_user_id WHERE ${narrow(ownerParams, 'o', 'o.owner_user_id', true)} GROUP BY u.full_name ORDER BY u.full_name`, ownerParams),
    () => query(`SELECT u.full_name AS owner, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o JOIN users u ON u.id = o.owner_user_id WHERE o.status = 'OPEN' AND ${narrow(openOwnerParams, 'o', 'o.owner_user_id', true)} GROUP BY u.full_name ORDER BY u.full_name`, openOwnerParams),
    () => query(`SELECT COALESCE(t.name, 'No team') AS team, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o LEFT JOIN teams t ON t.id = o.team_id WHERE o.status = 'OPEN' AND ${narrow(openTeamParams, 'o', 'o.owner_user_id', true)} GROUP BY t.name ORDER BY t.name`, openTeamParams),
    () => query(`SELECT COUNT(*)::int AS count FROM activities v WHERE ${narrow(activityParams, 'v', 'v.owner_user_id')} AND ${dubaiWindow('v.occurred_at', activityParams, from, to)}`, activityParams),
    () => query(`SELECT COALESCE(SUM(o.expected_value), 0)::text AS value, COUNT(*)::int AS count FROM opportunities o WHERE o.status = 'OPEN' AND ${narrow(revenueParams, 'o', 'o.owner_user_id', true)}`, revenueParams),
    () => query(`SELECT s.code, s.label AS stage, COUNT(*)::int AS count, COALESCE(ROUND((AVG(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - COALESCE(entered.created_at, o.created_at))) / 86400))::numeric, 1), 0)::text AS average_days FROM opportunities o JOIN opportunity_stages s ON s.id = o.stage_id LEFT JOIN LATERAL (SELECT e.created_at FROM opportunity_stage_events e WHERE e.opportunity_id = o.id AND e.to_stage_id = o.stage_id ORDER BY e.created_at DESC LIMIT 1) entered ON TRUE WHERE o.status = 'OPEN' AND ${narrow(ageingParams, 'o', 'o.owner_user_id', true)} GROUP BY s.code, s.label ORDER BY s.code`, ageingParams),
    () => query(`SELECT to_char(o.expected_close_date, 'YYYY-MM') AS period, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o WHERE o.status = 'OPEN' AND ${narrow(closureParams, 'o', 'o.owner_user_id', true)} AND ${dateSpan('o.expected_close_date', closureParams, from, to)} GROUP BY 1 ORDER BY 1`, closureParams),
    () => query(`SELECT COUNT(*) FILTER (WHERE o.status = 'WON')::int AS won, COUNT(*) FILTER (WHERE o.status = 'LOST')::int AS lost, COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'WON'), 0)::text AS won_expected_value, COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'LOST'), 0)::text AS lost_expected_value, COALESCE(AVG(EXTRACT(EPOCH FROM (o.closed_at - o.created_at))) FILTER (WHERE o.status IN ('WON','LOST') AND o.closed_at IS NOT NULL), 0)::text AS average_closure_seconds FROM opportunities o WHERE o.status IN ('WON','LOST') AND ${narrow(performanceParams, 'o', 'o.owner_user_id', true)} AND ${dubaiWindow('o.closed_at', performanceParams, from, to)}`, performanceParams),
    () => query(`SELECT to_char(o.expected_close_date, 'YYYY-MM') AS period, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS expected_value, COALESCE(SUM(o.expected_value * o.probability / 100.0), 0)::text AS weighted_value FROM opportunities o WHERE o.status = 'OPEN' AND ${narrow(forecastMonthParams, 'o', 'o.owner_user_id', true)} AND ${dateSpan('o.expected_close_date', forecastMonthParams, from, to)} GROUP BY 1 ORDER BY 1`, forecastMonthParams),
    () => query(`SELECT s.label AS stage, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS expected_value, COALESCE(SUM(o.expected_value * o.probability / 100.0), 0)::text AS weighted_value FROM opportunities o JOIN opportunity_stages s ON s.id = o.stage_id WHERE o.status = 'OPEN' AND ${narrow(forecastStageParams, 'o', 'o.owner_user_id', true)} AND ${dateSpan('o.expected_close_date', forecastStageParams, from, to)} GROUP BY s.label, s.code ORDER BY s.code`, forecastStageParams),
    () => query(`SELECT u.full_name AS owner, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS expected_value, COALESCE(SUM(o.expected_value * o.probability / 100.0), 0)::text AS weighted_value FROM opportunities o JOIN users u ON u.id = o.owner_user_id WHERE o.status = 'OPEN' AND ${narrow(forecastOwnerParams, 'o', 'o.owner_user_id', true)} AND ${dateSpan('o.expected_close_date', forecastOwnerParams, from, to)} GROUP BY u.full_name ORDER BY u.full_name`, forecastOwnerParams),
    () => query(`SELECT COALESCE(SUM(o.expected_value), 0)::text AS won_expected_value, COUNT(*)::int AS count FROM opportunities o WHERE o.status = 'WON' AND ${narrow(wonParams, 'o', 'o.owner_user_id', true)} AND ${dubaiWindow('o.closed_at', wonParams, from, to)}`, wonParams),
    () => query(`SELECT u.full_name AS owner, COUNT(*)::int AS owned, COUNT(*) FILTER (WHERE e.status = 'ASSIGNED')::int AS assigned, COUNT(*) FILTER (WHERE e.status IN ('QUALIFIED','CONVERTED'))::int AS qualified FROM enquiries e JOIN users u ON u.id = e.owner_user_id WHERE ${narrow(enquiryOwnerParams, 'e', 'e.owner_user_id')} AND ${dubaiWindow('e.created_at', enquiryOwnerParams, from, to)} GROUP BY u.full_name ORDER BY u.full_name`, enquiryOwnerParams),
    () => query(`SELECT u.full_name AS creator, COUNT(*)::int AS count FROM opportunities o JOIN users u ON u.id = o.created_by WHERE ${narrow(createdParams, 'o', 'o.owner_user_id', true)} AND ${dubaiWindow('o.created_at', createdParams, from, to)} GROUP BY u.full_name ORDER BY u.full_name`, createdParams),
    () => query(`SELECT u.full_name AS owner, COUNT(*)::int AS count FROM activities v JOIN users u ON u.id = v.owner_user_id WHERE ${narrow(activityOwnerParams, 'v', 'v.owner_user_id')} AND ${dubaiWindow('v.occurred_at', activityOwnerParams, from, to)} GROUP BY u.full_name ORDER BY u.full_name`, activityOwnerParams),
    () => query(`SELECT u.full_name AS assignee, COUNT(*)::int AS count FROM visits s JOIN users u ON u.id = s.assignee_user_id WHERE s.status = 'COMPLETED' AND ${narrow(visitParams, 's', 's.assignee_user_id')} AND ${dubaiWindow('COALESCE(s.checked_out_at, s.updated_at)', visitParams, from, to)} GROUP BY u.full_name ORDER BY u.full_name`, visitParams),
    () => query(`SELECT u.full_name AS assignee, COUNT(*)::int AS count FROM tasks k JOIN users u ON u.id = k.assignee_user_id WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP AND ${narrowTasks(followParams)} GROUP BY u.full_name ORDER BY u.full_name`, followParams)
  ]);
  const lostPeriod = (params: unknown[]) => `${narrow(params, 'o', 'o.owner_user_id', true)} AND o.status = 'LOST' AND ${dubaiWindow('o.closed_at', params, from, to)}`;
  const reasonParams: unknown[] = [];
  const ownerLossParams: unknown[] = [];
  const teamLossParams: unknown[] = [];
  const monthParams: unknown[] = [];
  const quarterParams: unknown[] = [];
  const competitorParams: unknown[] = [];
  const [lostReasons, lostOwners, lostTeams, lostPeriods, lostQuarters, competitors] = await inBatches([
    () => query(`SELECT r.label AS reason, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o JOIN opportunity_loss_reasons r ON r.id = o.loss_reason_id WHERE ${lostPeriod(reasonParams)} GROUP BY r.label ORDER BY r.label`, reasonParams),
    () => query(`SELECT u.full_name AS owner, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o JOIN users u ON u.id = o.owner_user_id WHERE ${lostPeriod(ownerLossParams)} GROUP BY u.full_name ORDER BY u.full_name`, ownerLossParams),
    () => query(`SELECT COALESCE(t.name, 'No team') AS team, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o LEFT JOIN teams t ON t.id = o.team_id WHERE ${lostPeriod(teamLossParams)} GROUP BY t.name ORDER BY t.name`, teamLossParams),
    () => query(`SELECT to_char(o.closed_at AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1), 'YYYY-MM') AS period, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o WHERE ${lostPeriod(monthParams)} GROUP BY 1 ORDER BY 1`, monthParams),
    () => query(`SELECT to_char(o.closed_at AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1), 'YYYY-"Q"Q') AS period, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o WHERE ${lostPeriod(quarterParams)} GROUP BY 1 ORDER BY 1`, quarterParams),
    () => query(`SELECT o.competitor_name AS competitor, COUNT(*)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o WHERE o.competitor_name IS NOT NULL AND ${lostPeriod(competitorParams)} GROUP BY o.competitor_name ORDER BY o.competitor_name`, competitorParams)
  ]);
  const taskStatusParams: unknown[] = [];
  const taskAssigneeParams: unknown[] = [];
  const taskTeamParams: unknown[] = [];
  const followSummaryParams: unknown[] = [];
  const activityTypeParams: unknown[] = [];
  const activityAccountParams: unknown[] = [];
  const activityProjectParams: unknown[] = [];
  const [taskStatuses, taskAssignees, taskTeams, followSummary, activityTypes, activityAccounts, activityProjects] = await inBatches([
    () => query(`SELECT k.status, COUNT(*)::int AS count FROM tasks k WHERE ${narrowTasks(taskStatusParams)} GROUP BY k.status ORDER BY k.status`, taskStatusParams),
    () => query(`SELECT u.full_name AS assignee, COUNT(*)::int AS count FROM tasks k JOIN users u ON u.id = k.assignee_user_id WHERE ${narrowTasks(taskAssigneeParams)} GROUP BY u.full_name ORDER BY u.full_name`, taskAssigneeParams),
    () => query(`SELECT COALESCE(t.name, 'No team') AS team, COUNT(*)::int AS count FROM tasks k LEFT JOIN teams t ON t.id = k.team_id WHERE ${narrowTasks(taskTeamParams)} GROUP BY t.name ORDER BY t.name`, taskTeamParams),
    () => query(`SELECT COUNT(*) FILTER (WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at >= CURRENT_TIMESTAMP)::int AS upcoming, COUNT(*) FILTER (WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP)::int AS overdue, COUNT(*) FILTER (WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status = 'COMPLETED')::int AS completed FROM tasks k WHERE ${narrowTasks(followSummaryParams)}`, followSummaryParams),
    () => query(`SELECT t.label, COUNT(*)::int AS count FROM activities v JOIN activity_types t ON t.id = v.activity_type_id WHERE ${narrow(activityTypeParams, 'v', 'v.owner_user_id')} AND ${dubaiWindow('v.occurred_at', activityTypeParams, from, to)} GROUP BY t.label ORDER BY t.label`, activityTypeParams),
    () => query(`SELECT a.display_name AS account, COUNT(*)::int AS count FROM activities v JOIN accounts a ON a.id = v.account_id WHERE ${narrow(activityAccountParams, 'v', 'v.owner_user_id')} AND ${dubaiWindow('v.occurred_at', activityAccountParams, from, to)} GROUP BY a.display_name ORDER BY count DESC LIMIT 50`, activityAccountParams),
    () => query(`SELECT COALESCE(p.name, 'No project') AS project, COUNT(*)::int AS count FROM activities v LEFT JOIN projects p ON p.id = v.project_id WHERE ${narrow(activityProjectParams, 'v', 'v.owner_user_id')} AND ${dubaiWindow('v.occurred_at', activityProjectParams, from, to)} GROUP BY p.name ORDER BY count DESC LIMIT 50`, activityProjectParams)
  ]);
  const taskCounts = Object.fromEntries((taskStatuses.rows as Array<{ status: string; count: number }>).map((row) => [row.status, Number(row.count)]));
  const taskDecided = (taskCounts.OPEN ?? 0) + (taskCounts.IN_PROGRESS ?? 0) + (taskCounts.COMPLETED ?? 0);
  const follow = followSummary.rows[0] as { upcoming: number; overdue: number; completed: number };
  const followDecided = Number(follow.upcoming) + Number(follow.overdue) + Number(follow.completed);
  const orgCurrency = await query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
  const closed = performance.rows[0] as { won: number; lost: number; won_expected_value: string; lost_expected_value: string; average_closure_seconds: string };
  const decided = closed.won + closed.lost;
  return {
    currencyCode: orgCurrency.rows[0]?.currency_code ?? null,
    pipeline: pipeline.rows, tasks: tasks.rows[0], quotations: quotes.rows, enquiries: enquiries.rows,
    enquirySources: sources.rows, enquiryCategories: categories.rows, owners: owners.rows,
    openByOwner: openOwners.rows, openByTeam: openTeams.rows,
    activities: activities.rows[0], openPipeline: revenue.rows[0],
    ageing: ageing.rows, expectedClosure: closureMonths.rows,
    performance: {
      won: closed.won, lost: closed.lost,
      wonExpectedValue: closed.won_expected_value, lostExpectedValue: closed.lost_expected_value,
      conversionRate: decided === 0 ? null : Math.round((closed.won / decided) * 1000) / 10,
      averageClosureHours: (Number(closed.average_closure_seconds) / 3600).toFixed(2)
    },
    forecast: { months: forecastMonths.rows, stages: forecastStages.rows, owners: forecastOwners.rows, wonExpectedValue: wonValue.rows[0] },
    enquiryOwners: enquiryOwners.rows, opportunitiesCreated: created.rows, activityOwners: activityOwners.rows,
    visitsCompleted: visits.rows, overdueFollowUps: followUps.rows,
    taskStatuses: taskStatuses.rows, taskAssignees: taskAssignees.rows, taskTeams: taskTeams.rows,
    taskCompletionRate: taskDecided === 0 ? null : Math.round(((taskCounts.COMPLETED ?? 0) / taskDecided) * 1000) / 10,
    followUps: { ...follow, completionRate: followDecided === 0 ? null : Math.round((Number(follow.completed) / followDecided) * 1000) / 10 },
    activityTypes: activityTypes.rows, activityAccounts: activityAccounts.rows, activityProjects: activityProjects.rows,
    lostReasons: lostReasons.rows, lostOwners: lostOwners.rows, lostTeams: lostTeams.rows, lostPeriods: lostPeriods.rows, lostQuarters: lostQuarters.rows, competitors: competitors.rows
  };
}

export async function taskActivityReport(taskScope: PermissionScope, activityScope: PermissionScope | null, actor: Actor, filters: ReportFilters = {}) {
  const { query } = await import('../../config/database');
  const from = filters.from ?? null;
  const to = filters.to ?? null;
  const serviceId = filters.serviceExecutiveId ?? filters.assigneeId ?? null;
  const salesId = filters.salesExecutiveId ?? filters.ownerId ?? null;
  const accountId = filters.accountId ?? null;
  const teamId = filters.teamId ?? null;
  const taskFilter = (params: unknown[]) => {
    const base = scopeClause(taskScope, actor, params, 'k');
    params.push(serviceId, salesId, teamId, accountId);
    const svc = params.length - 3;
    const sls = params.length - 2;
    const tm = params.length - 1;
    const acct = params.length;
    let execSql = 'TRUE';
    if (salesId && serviceId) {
      execSql = `((k.assignee_user_id = $${sls}::uuid AND k.complaint_id IS NULL) OR (k.assignee_user_id = $${svc}::uuid AND k.complaint_id IS NOT NULL))`;
    } else if (serviceId) {
      execSql = `k.assignee_user_id = $${svc}::uuid`;
    } else if (salesId) {
      execSql = `k.assignee_user_id = $${sls}::uuid AND k.complaint_id IS NULL`;
    }
    return `${base} AND ${execSql} AND ($${tm}::uuid IS NULL OR k.team_id = $${tm}::uuid) AND ($${acct}::uuid IS NULL OR k.account_id = $${acct}::uuid)`;
  };
  const taskStatusParams: unknown[] = [];
  const followSummaryParams: unknown[] = [];
  const taskWhere = taskFilter(taskStatusParams);
  const followWhere = taskFilter(followSummaryParams);
  const statuses = await query(`SELECT k.status, COUNT(*)::int AS count FROM tasks k WHERE ${taskWhere} GROUP BY k.status ORDER BY k.status`, taskStatusParams);
  const follow = await query<{ upcoming: number; overdue: number; completed: number }>(`SELECT COUNT(*) FILTER (WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at >= CURRENT_TIMESTAMP)::int AS upcoming, COUNT(*) FILTER (WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP)::int AS overdue, COUNT(*) FILTER (WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status = 'COMPLETED')::int AS completed FROM tasks k WHERE ${followWhere}`, followSummaryParams);
  let activityTypes: Array<{ label: string; count: number }> = [];
  if (activityScope && activityScope !== 'NONE') {
    const activityParams: unknown[] = [];
    const baseAct = scopeClause(activityScope, actor, activityParams, 'v');
    activityParams.push(salesId, serviceId, teamId, accountId);
    const sls = activityParams.length - 3;
    const svc = activityParams.length - 2;
    const tm = activityParams.length - 1;
    const acct = activityParams.length;
    let execAct = 'TRUE';
    if (salesId && serviceId) {
      execAct = `((v.owner_user_id = $${sls}::uuid AND v.complaint_id IS NULL) OR (v.owner_user_id = $${svc}::uuid AND v.complaint_id IS NOT NULL))`;
    } else if (serviceId) {
      execAct = `v.owner_user_id = $${svc}::uuid AND v.complaint_id IS NOT NULL`;
    } else if (salesId) {
      execAct = `v.owner_user_id = $${sls}::uuid AND v.complaint_id IS NULL`;
    }
    const activityWhere = `${baseAct} AND ${execAct} AND ($${tm}::uuid IS NULL OR v.team_id = $${tm}::uuid) AND ($${acct}::uuid IS NULL OR v.account_id = $${acct}::uuid)`;
    const types = await query<{ label: string; count: number }>(`SELECT t.label, COUNT(*)::int AS count FROM activities v JOIN activity_types t ON t.id = v.activity_type_id WHERE ${activityWhere} AND ${dubaiWindow('v.occurred_at', activityParams, from, to)} GROUP BY t.label ORDER BY t.label`, activityParams);
    activityTypes = types.rows;
  }
  const counts = Object.fromEntries((statuses.rows as Array<{ status: string; count: number }>).map((row) => [row.status, Number(row.count)]));
  const decided = (counts.OPEN ?? 0) + (counts.IN_PROGRESS ?? 0) + (counts.COMPLETED ?? 0);
  const row = follow.rows[0];
  const followDecided = Number(row.upcoming) + Number(row.overdue) + Number(row.completed);
  return {
    taskStatuses: statuses.rows,
    taskCompletionRate: decided === 0 ? null : Math.round(((counts.COMPLETED ?? 0) / decided) * 1000) / 10,
    followUps: { ...row, completionRate: followDecided === 0 ? null : Math.round((Number(row.completed) / followDecided) * 1000) / 10 },
    activityTypes
  };
}

export async function serviceReport(scope: PermissionScope, actor: Actor, filters: ReportFilters = {}) {
  const { query } = await import('../../config/database');
  const params: unknown[] = [];
  const where = scopeClause(scope, actor, params, 'c');
  const serviceAssignee = filters.serviceExecutiveId ?? filters.assigneeId ?? null;
  params.push(filters.from ?? null, filters.to ?? null, serviceAssignee, filters.teamId ?? null, filters.priorityId ?? null, filters.accountId ?? null);
  const start = params.length - 5;
  const end = params.length - 4;
  const assignee = params.length - 3;
  const team = params.length - 2;
  const priority = params.length - 1;
  const account = params.length;
  const zone = `(SELECT timezone FROM organization_profile LIMIT 1)`;
  const periodSql = `${where} AND ($${start}::date IS NULL OR c.created_at >= ($${start}::timestamp AT TIME ZONE ${zone})) AND ($${end}::date IS NULL OR c.created_at < (($${end}::date + 1)::timestamp AT TIME ZONE ${zone})) AND ($${assignee}::uuid IS NULL OR c.assignee_user_id = $${assignee}::uuid) AND ($${team}::uuid IS NULL OR c.team_id = $${team}::uuid) AND ($${priority}::uuid IS NULL OR c.priority_id = $${priority}::uuid) AND ($${account}::uuid IS NULL OR c.account_id = $${account}::uuid)`;
  const responseDeadline = `c.created_at + make_interval(hours => p.response_hours)`;
  const resolutionPause = `COALESCE(c.pause_seconds_at_resolution, c.sla_paused_seconds + CASE WHEN c.status = 'WAITING' AND c.waiting_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - c.waiting_started_at))))::int ELSE 0 END)`;
  const resolutionDeadline = `c.created_at + make_interval(hours => p.resolution_hours) + make_interval(secs => ${resolutionPause})`;
  const base = `FROM complaints c JOIN complaint_priorities p ON p.id = c.priority_id WHERE ${periodSql}`;
  const [complaints, summary, priorities, assignees, teams] = await Promise.all([
    query(`SELECT c.status, COUNT(*)::int AS count FROM complaints c WHERE ${periodSql} GROUP BY c.status`, params),
    query(`SELECT
      COUNT(*) FILTER (WHERE c.status <> 'CLOSED')::int AS open,
      COUNT(*) FILTER (WHERE c.first_resolved_at IS NULL AND c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED') AND CURRENT_TIMESTAMP >= ${resolutionDeadline})::int AS overdue,
      COUNT(*) FILTER (WHERE (c.first_response_at IS NOT NULL AND c.first_response_at > ${responseDeadline}) OR (c.first_response_at IS NULL AND CURRENT_TIMESTAMP >= ${responseDeadline}))::int AS response_breaches,
      COUNT(*) FILTER (WHERE (c.first_resolved_at IS NOT NULL AND c.first_resolved_at > ${resolutionDeadline}) OR (c.first_resolved_at IS NULL AND CURRENT_TIMESTAMP >= ${resolutionDeadline} AND c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED')))::int AS resolution_breaches,
      COUNT(*) FILTER (WHERE c.first_response_at IS NOT NULL AND c.first_response_at <= ${responseDeadline})::int AS response_met,
      COUNT(*) FILTER (WHERE c.first_response_at IS NOT NULL)::int AS response_done,
      COUNT(*) FILTER (WHERE c.first_resolved_at IS NOT NULL AND c.first_resolved_at <= ${resolutionDeadline})::int AS resolution_met,
      COUNT(*) FILTER (WHERE c.first_resolved_at IS NOT NULL)::int AS resolution_done,
      COUNT(*) FILTER (WHERE c.first_resolved_at IS NOT NULL)::int AS resolved,
      COALESCE(AVG(EXTRACT(EPOCH FROM (c.first_response_at - c.created_at))) FILTER (WHERE c.first_response_at IS NOT NULL), 0)::text AS average_response_seconds,
      COALESCE(AVG(EXTRACT(EPOCH FROM (c.first_resolved_at - c.created_at)) - c.pause_seconds_at_resolution) FILTER (WHERE c.first_resolved_at IS NOT NULL), 0)::text AS average_resolution_seconds
      ${base}`, params),
    query(`SELECT p.label AS priority, COUNT(*)::int AS count ${base} GROUP BY p.label ORDER BY p.label`, params),
    query(`SELECT u.full_name AS assignee, COUNT(*)::int AS count FROM complaints c JOIN users u ON u.id = c.assignee_user_id WHERE ${periodSql} GROUP BY u.full_name ORDER BY u.full_name`, params),
    query(`SELECT COALESCE(t.name, 'No team') AS team, COUNT(*)::int AS count FROM complaints c LEFT JOIN teams t ON t.id = c.team_id WHERE ${periodSql} GROUP BY t.name ORDER BY t.name`, params)
  ]);
  const row = summary.rows[0] as { open: number; overdue: number; response_breaches: number; resolution_breaches: number; response_met: number; response_done: number; resolution_met: number; resolution_done: number; resolved: number; average_response_seconds: string; average_resolution_seconds: string };
  const percent = (met: number, decided: number) => decided === 0 ? null : Math.round((met / decided) * 1000) / 10;
  return {
    complaints: complaints.rows,
    open: row.open, overdue: row.overdue, resolved: row.resolved, responseBreaches: row.response_breaches, resolutionBreaches: row.resolution_breaches,
    responseAttainment: percent(row.response_met, row.response_met + row.response_breaches),
    resolutionAttainment: percent(row.resolution_met, row.resolution_met + row.resolution_breaches),
    averageResponseHours: (Number(row.average_response_seconds) / 3600).toFixed(2),
    averageResolutionHours: (Number(row.average_resolution_seconds) / 3600).toFixed(2),
    priorities: priorities.rows, assignees: assignees.rows, teams: teams.rows
  };
}

export async function dispatchDueReminders(): Promise<void> {
  await runDueReminders();
}

export { quotationPdf };
