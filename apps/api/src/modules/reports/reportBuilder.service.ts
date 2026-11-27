import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope } from '../access/accessControl';
import { scopeClause } from '../accounts/accounts.repository';
import { resolveExecutiveAccess } from '../dashboard/executives';
import { REPORT_TEMPLATES, getTemplate, catalogForPermissions, type ReportTemplate } from './reportBuilder.catalog';

type Actor = { id: string; teamId: string | null };

export type BuilderFilters = {
  from?: string | null;
  to?: string | null;
  status?: string | null;
  accountId?: string | null;
  ownerId?: string | null;
  salesExecutiveId?: string | null;
  serviceExecutiveId?: string | null;
  text?: string | null;
};

export type RunInput = {
  templateId: string;
  columns?: string[];
  filters?: BuilderFilters;
  groupBy?: string | null;
  sortField?: string | null;
  sortDirection?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
};

const UUID = /^[0-9a-f-]{36}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function readable(scope: PermissionScope | null | undefined): scope is PermissionScope {
  return Boolean(scope && scope !== 'NONE');
}

function cleanDate(value: string | null | undefined) {
  if (!value) return null;
  if (!ISO_DATE.test(value)) throw new AppError('Use a valid date', 400);
  return value;
}

function cleanId(value: string | null | undefined, label: string) {
  if (!value) return null;
  if (!UUID.test(value)) throw new AppError(`Choose a valid ${label}`, 400);
  return value;
}

function zoneWindow(column: string, params: unknown[], from: string | null, to: string | null, timezone: string) {
  if (!from && !to) return 'TRUE';
  params.push(timezone);
  const tz = params.length;
  if (from && to) {
    params.push(from, to);
    return `((${column} AT TIME ZONE $${tz})::date BETWEEN $${params.length - 1}::date AND $${params.length}::date)`;
  }
  if (from) {
    params.push(from);
    return `((${column} AT TIME ZONE $${tz})::date >= $${params.length}::date)`;
  }
  params.push(to);
  return `((${column} AT TIME ZONE $${tz})::date <= $${params.length}::date)`;
}

function dateOnlyWindow(column: string, params: unknown[], from: string | null, to: string | null) {
  if (!from && !to) return 'TRUE';
  if (from && to) {
    params.push(from, to);
    return `(${column} BETWEEN $${params.length - 1}::date AND $${params.length}::date)`;
  }
  if (from) {
    params.push(from);
    return `(${column} >= $${params.length}::date)`;
  }
  params.push(to);
  return `(${column} <= $${params.length}::date)`;
}

async function orgClock() {
  const result = await query<{ timezone: string; currency_code: string | null }>(
    `SELECT timezone, currency_code FROM organization_profile LIMIT 1`
  );
  return {
    timezone: result.rows[0]?.timezone ?? 'UTC',
    currencyCode: result.rows[0]?.currency_code ?? null
  };
}

function permissionCodes(grants: PermissionGrant[]) {
  return [...new Set(grants.map((grant) => grant.code))];
}

function assertTemplateAccess(template: ReportTemplate, grants: PermissionGrant[]) {
  const scope = bestScope(grants, template.permission);
  if (!readable(scope)) throw new AppError('You do not have access to this report', 403);
  return scope;
}

function pickColumns(template: ReportTemplate, requested?: string[]) {
  const allowed = new Set(template.fields.map((field) => field.id));
  const columns = (requested?.length ? requested : template.defaultColumns).filter((id) => allowed.has(id));
  if (columns.length === 0) throw new AppError('Select at least one valid column', 400);
  return columns;
}

function sortSql(template: ReportTemplate, field: string | null | undefined, direction: 'asc' | 'desc' | undefined, map: Record<string, string>) {
  const chosen = field && map[field] ? field : template.defaultSort.field;
  const dir = direction === 'asc' ? 'ASC' : direction === 'desc' ? 'DESC' : template.defaultSort.direction === 'asc' ? 'ASC' : 'DESC';
  const expr = map[chosen] ?? map[template.defaultSort.field];
  if (!expr) return '1 ASC';
  return `${expr} ${dir} NULLS LAST`;
}

export function getCatalog(grants: PermissionGrant[]) {
  const codes = permissionCodes(grants);
  const templates = catalogForPermissions(codes);
  const categories = [...new Set(templates.map((template) => template.category))];
  return { categories, templates };
}

type QueryParts = {
  select: string;
  from: string;
  where: string;
  params: unknown[];
  sortMap: Record<string, string>;
  groupSelect?: string;
  groupBySql?: string;
  moneyField?: string;
  countLabel?: string;
};

type ValidatedExecutiveFilters = {
  ownerId: string | null;
  salesExecutiveId: string | null;
  serviceExecutiveId: string | null;
};

async function validateExecutiveFilters(
  templateId: string,
  actor: Actor,
  grants: PermissionGrant[],
  filters: BuilderFilters
): Promise<ValidatedExecutiveFilters> {
  const isServiceTemplate = templateId === 'complaints';
  const isSharedTemplate = templateId === 'tasks_followups' || templateId === 'visits_activities';

  const ownerKind = isServiceTemplate ? 'service' : 'sales';
  const [salesExecutiveId, serviceExecutiveId, ownerId] = await Promise.all([
    resolveExecutiveAccess(actor, grants, 'sales', filters.salesExecutiveId ?? null),
    resolveExecutiveAccess(actor, grants, 'service', filters.serviceExecutiveId ?? null),
    resolveExecutiveAccess(
      actor,
      grants,
      ownerKind,
      filters.ownerId ?? null,
      { requireMatchingRole: false }
    )
  ]);

  // If a user with only OWN/ASSIGNED scope runs tasks_followups or visits_activities with legacy ownerId,
  // resolveExecutiveAccess already restricted non-self IDs cleanly.
  void isSharedTemplate;

  return { ownerId, salesExecutiveId, serviceExecutiveId };
}

async function buildQuery(
  template: ReportTemplate,
  scope: PermissionScope,
  actor: Actor,
  input: RunInput,
  timezone: string,
  currencyCode: string | null,
  execs: ValidatedExecutiveFilters
): Promise<QueryParts> {
  const filters = input.filters ?? {};
  const from = cleanDate(filters.from);
  const to = cleanDate(filters.to);
  const accountId = cleanId(filters.accountId, 'account');
  const { ownerId, salesExecutiveId, serviceExecutiveId } = execs;
  const salesFilterIds = [salesExecutiveId, ownerId].filter((value): value is string => Boolean(value));
  const serviceFilterIds = [serviceExecutiveId, ownerId].filter((value): value is string => Boolean(value));
  const status = filters.status?.trim() || null;
  const text = filters.text?.trim().slice(0, 100) || null;
  const groupBy = input.groupBy?.trim() || null;

  const pushSalesOwner = (where: string[], params: unknown[], column: string) => {
    for (const id of new Set(salesFilterIds)) {
      params.push(id);
      where.push(`${column} = $${params.length}`);
    }
  };

  if (template.id === 'sales_booked') {
    const params: unknown[] = [];
    const where = [
      `o.status = 'WON'`,
      scopeClause(scope, actor, params, 'o'),
      zoneWindow('o.closed_at', params, from, to, timezone)
    ];
    if (currencyCode) {
      params.push(currencyCode);
      where.push(`o.currency_code = $${params.length}`);
    }
    if (accountId) { params.push(accountId); where.push(`o.account_id = $${params.length}`); }
    pushSalesOwner(where, params, 'o.owner_user_id');
    if (groupBy === 'month') {
      return {
        select: `to_char((o.closed_at AT TIME ZONE '${timezone.replace(/'/g, '')}') , 'YYYY-MM') AS "month", COUNT(*)::int AS "records", COALESCE(SUM(o.expected_value), 0)::text AS "amount"`,
        from: `opportunities o`,
        where: where.join(' AND '),
        params,
        sortMap: { month: '1', amount: '3', records: '2' },
        groupBySql: `1`,
        moneyField: 'amount'
      };
    }
    if (groupBy === 'ownerName' || groupBy === 'accountName') {
      const label = groupBy === 'ownerName' ? `u.full_name AS "ownerName"` : `a.display_name AS "accountName"`;
      const join = groupBy === 'ownerName' ? `JOIN users u ON u.id = o.owner_user_id` : `JOIN accounts a ON a.id = o.account_id`;
      return {
        select: `${label}, COUNT(*)::int AS "records", COALESCE(SUM(o.expected_value), 0)::text AS "amount"`,
        from: `opportunities o ${join}`,
        where: where.join(' AND '),
        params,
        sortMap: { ownerName: '1', accountName: '1', amount: '3', records: '2' },
        groupBySql: `1`,
        moneyField: 'amount'
      };
    }
    return {
      select: `o.id AS "id", o.opportunity_no AS "opportunityNo", o.title AS "title", a.display_name AS "accountName", u.full_name AS "ownerName",
               COALESCE(o.expected_value, 0)::text AS "amount", o.currency_code AS "currencyCode", o.closed_at AS "closedAt", s.label AS "stageLabel"`,
      from: `opportunities o JOIN accounts a ON a.id = o.account_id JOIN users u ON u.id = o.owner_user_id JOIN opportunity_stages s ON s.id = o.stage_id`,
      where: where.join(' AND '),
      params,
      sortMap: {
        opportunityNo: 'o.opportunity_no', title: 'o.title', accountName: 'a.display_name', ownerName: 'u.full_name',
        amount: 'o.expected_value', closedAt: 'o.closed_at', stageLabel: 's.label'
      },
      moneyField: 'amount'
    };
  }

  if (template.id === 'opportunity_pipeline' || template.id === 'won_lost') {
    const params: unknown[] = [];
    const where = [scopeClause(scope, actor, params, 'o')];
    if (template.id === 'opportunity_pipeline') {
      if (status) { params.push(status); where.push(`o.status = $${params.length}`); }
      else where.push(`o.status = 'OPEN'`);
      where.push(zoneWindow('o.created_at', params, from, to, timezone));
    } else {
      if (status === 'WON' || status === 'LOST') { params.push(status); where.push(`o.status = $${params.length}`); }
      else where.push(`o.status IN ('WON','LOST')`);
      where.push(zoneWindow('o.closed_at', params, from, to, timezone));
    }
    if (accountId) { params.push(accountId); where.push(`o.account_id = $${params.length}`); }
    pushSalesOwner(where, params, 'o.owner_user_id');
    if (groupBy === 'stageLabel' || groupBy === 'status' || groupBy === 'ownerName' || groupBy === 'lossReason' || groupBy === 'month') {
      const expressions: Record<string, string> = {
        stageLabel: 's.label',
        status: 'o.status',
        ownerName: 'u.full_name',
        lossReason: `COALESCE(r.label, 'No reason')`,
        month: template.id === 'won_lost'
          ? `to_char((o.closed_at AT TIME ZONE '${timezone.replace(/'/g, '')}'), 'YYYY-MM')`
          : `to_char((o.created_at AT TIME ZONE '${timezone.replace(/'/g, '')}'), 'YYYY-MM')`
      };
      const expr = expressions[groupBy];
      return {
        select: `${expr} AS "${groupBy}", COUNT(*)::int AS "records", COALESCE(SUM(o.expected_value), 0)::text AS "expectedValue"`,
        from: `opportunities o JOIN opportunity_stages s ON s.id = o.stage_id JOIN users u ON u.id = o.owner_user_id LEFT JOIN opportunity_loss_reasons r ON r.id = o.loss_reason_id`,
        where: where.join(' AND '),
        params,
        sortMap: { [groupBy]: '1', records: '2', expectedValue: '3' },
        groupBySql: '1',
        moneyField: 'expectedValue'
      };
    }
    return {
      select: `o.id AS "id", o.opportunity_no AS "opportunityNo", o.title AS "title", a.display_name AS "accountName", u.full_name AS "ownerName",
               s.label AS "stageLabel", o.status AS "status", COALESCE(o.expected_value, 0)::text AS "expectedValue", o.probability AS "probability",
               o.expected_close_date AS "expectedCloseDate", o.created_at AS "createdAt", o.closed_at AS "closedAt",
               r.label AS "lossReason", o.competitor_name AS "competitorName"`,
      from: `opportunities o
             JOIN accounts a ON a.id = o.account_id
             JOIN users u ON u.id = o.owner_user_id
             JOIN opportunity_stages s ON s.id = o.stage_id
             LEFT JOIN opportunity_loss_reasons r ON r.id = o.loss_reason_id`,
      where: where.join(' AND '),
      params,
      sortMap: {
        opportunityNo: 'o.opportunity_no', title: 'o.title', accountName: 'a.display_name', ownerName: 'u.full_name',
        stageLabel: 's.label', status: 'o.status', expectedValue: 'o.expected_value', expectedCloseDate: 'o.expected_close_date',
        createdAt: 'o.created_at', closedAt: 'o.closed_at', lossReason: 'r.label', competitorName: 'o.competitor_name', probability: 'o.probability'
      },
      moneyField: 'expectedValue'
    };
  }

  if (template.id === 'enquiries') {
    const params: unknown[] = [];
    const where = [scopeClause(scope, actor, params, 'e'), dateOnlyWindow('e.received_date', params, from, to)];
    if (status) { params.push(status); where.push(`e.status = $${params.length}`); }
    if (accountId) { params.push(accountId); where.push(`e.account_id = $${params.length}`); }
    pushSalesOwner(where, params, 'e.owner_user_id');
    if (groupBy === 'status' || groupBy === 'source' || groupBy === 'ownerName' || groupBy === 'month') {
      const expressions: Record<string, string> = {
        status: 'e.status',
        source: 'src.label',
        ownerName: 'u.full_name',
        month: `to_char(e.received_date, 'YYYY-MM')`
      };
      return {
        select: `${expressions[groupBy]} AS "${groupBy}", COUNT(*)::int AS "records", COALESCE(SUM(e.expected_value), 0)::text AS "expectedValue"`,
        from: `enquiries e JOIN users u ON u.id = e.owner_user_id JOIN enquiry_sources src ON src.id = e.source_id`,
        where: where.join(' AND '),
        params,
        sortMap: { [groupBy]: '1', records: '2', expectedValue: '3' },
        groupBySql: '1',
        moneyField: 'expectedValue'
      };
    }
    return {
      select: `e.id AS "id", e.enquiry_no AS "enquiryNo", e.title AS "title", a.display_name AS "accountName", u.full_name AS "ownerName",
               e.status AS "status", src.label AS "source", cat.label AS "category", e.priority AS "priority",
               COALESCE(e.expected_value, 0)::text AS "expectedValue", e.received_date AS "receivedDate"`,
      from: `enquiries e
             JOIN accounts a ON a.id = e.account_id
             JOIN users u ON u.id = e.owner_user_id
             JOIN enquiry_sources src ON src.id = e.source_id
             JOIN enquiry_categories cat ON cat.id = e.category_id`,
      where: where.join(' AND '),
      params,
      sortMap: {
        enquiryNo: 'e.enquiry_no', title: 'e.title', accountName: 'a.display_name', ownerName: 'u.full_name',
        status: 'e.status', source: 'src.label', category: 'cat.label', priority: 'e.priority',
        expectedValue: 'e.expected_value', receivedDate: 'e.received_date'
      },
      moneyField: 'expectedValue'
    };
  }

  if (template.id === 'quotations') {
    const params: unknown[] = [];
    const where = [scopeClause(scope, actor, params, 'q'), dateOnlyWindow('q.quote_date', params, from, to)];
    if (status) { params.push(status); where.push(`q.status = $${params.length}`); }
    if (accountId) { params.push(accountId); where.push(`q.account_id = $${params.length}`); }
    pushSalesOwner(where, params, 'q.owner_user_id');
    if (groupBy === 'status' || groupBy === 'ownerName' || groupBy === 'month') {
      const expressions: Record<string, string> = {
        status: 'q.status',
        ownerName: 'u.full_name',
        month: `to_char(q.quote_date, 'YYYY-MM')`
      };
      return {
        select: `${expressions[groupBy]} AS "${groupBy}", COUNT(*)::int AS "records", COALESCE(SUM(q.grand_total), 0)::text AS "grandTotal"`,
        from: `quotations q JOIN users u ON u.id = q.owner_user_id`,
        where: where.join(' AND '),
        params,
        sortMap: { [groupBy]: '1', records: '2', grandTotal: '3' },
        groupBySql: '1',
        moneyField: 'grandTotal'
      };
    }
    return {
      select: `q.id AS "id", q.quotation_no AS "quotationNo", a.display_name AS "accountName", o.opportunity_no AS "opportunityNo",
               q.status AS "status", COALESCE(q.grand_total, 0)::text AS "grandTotal", u.full_name AS "ownerName",
               q.quote_date AS "quoteDate", q.revision AS "revision"`,
      from: `quotations q
             JOIN accounts a ON a.id = q.account_id
             JOIN opportunities o ON o.id = q.opportunity_id
             JOIN users u ON u.id = q.owner_user_id`,
      where: where.join(' AND '),
      params,
      sortMap: {
        quotationNo: 'q.quotation_no', accountName: 'a.display_name', opportunityNo: 'o.opportunity_no',
        status: 'q.status', grandTotal: 'q.grand_total', ownerName: 'u.full_name', quoteDate: 'q.quote_date', revision: 'q.revision'
      },
      moneyField: 'grandTotal'
    };
  }

  if (template.id === 'tasks_followups') {
    const params: unknown[] = [];
    const where = [scopeClause(scope, actor, params, 'k'), zoneWindow('k.due_at', params, from, to, timezone)];
    if (status) { params.push(status); where.push(`k.status = $${params.length}`); }
    if (ownerId) { params.push(ownerId); where.push(`k.assignee_user_id = $${params.length}`); }
    if (salesExecutiveId && serviceExecutiveId) {
      params.push(salesExecutiveId, serviceExecutiveId);
      where.push(`((k.assignee_user_id = $${params.length - 1} AND k.complaint_id IS NULL) OR k.assignee_user_id = $${params.length})`);
    } else if (salesExecutiveId) {
      params.push(salesExecutiveId);
      where.push(`k.assignee_user_id = $${params.length} AND k.complaint_id IS NULL`);
    } else if (serviceExecutiveId) {
      params.push(serviceExecutiveId);
      where.push(`k.assignee_user_id = $${params.length}`);
    }
    if (accountId) { params.push(accountId); where.push(`k.account_id = $${params.length}`); }
    if (groupBy === 'status' || groupBy === 'assigneeName' || groupBy === 'source') {
      const expressions: Record<string, string> = {
        status: 'k.status',
        assigneeName: `COALESCE(u.full_name, 'Unassigned')`,
        source: 'k.source'
      };
      return {
        select: `${expressions[groupBy]} AS "${groupBy}", COUNT(*)::int AS "records"`,
        from: `tasks k LEFT JOIN users u ON u.id = k.assignee_user_id`,
        where: where.join(' AND '),
        params,
        sortMap: { [groupBy]: '1', records: '2' },
        groupBySql: '1'
      };
    }
    return {
      select: `k.id AS "id", k.title AS "title", k.status AS "status", k.source AS "source", COALESCE(u.full_name, 'Unassigned') AS "assigneeName",
               a.display_name AS "accountName", k.due_at AS "dueAt", k.completed_at AS "completedAt", p.label AS "priority"`,
      from: `tasks k
             LEFT JOIN users u ON u.id = k.assignee_user_id
             LEFT JOIN accounts a ON a.id = k.account_id
             LEFT JOIN task_priorities p ON p.id = k.priority_id`,
      where: where.join(' AND '),
      params,
      sortMap: {
        title: 'k.title', status: 'k.status', source: 'k.source', assigneeName: 'u.full_name',
        accountName: 'a.display_name', dueAt: 'k.due_at', completedAt: 'k.completed_at', priority: 'p.label'
      }
    };
  }

  if (template.id === 'visits_activities') {
    const visitScope = scope;
    const activityScope = bestScope([], 'activities.read'); // overridden by caller via visits permission; activities use same actor scope if available
    void activityScope;
    const params: unknown[] = [];
    const visitWhere = [`s.status = 'COMPLETED'`, scopeClause(visitScope, actor, params, 's'), zoneWindow('COALESCE(s.checked_out_at, s.updated_at)', params, from, to, timezone)];
    if (accountId) { params.push(accountId); visitWhere.push(`s.account_id = $${params.length}`); }
    if (ownerId) { params.push(ownerId); visitWhere.push(`s.assignee_user_id = $${params.length}`); }
    // Union visits with activities when activities.read exists - simplified: visits only if group, else union via two queries in runReport
    return {
      select: `'Visit' AS "kind", COALESCE(s.outcome, s.notes, 'Completed visit') AS "subject", a.display_name AS "accountName",
               u.full_name AS "ownerName", COALESCE(s.checked_out_at, s.updated_at) AS "occurredAt", s.outcome AS "outcome", s.id AS "id"`,
      from: `visits s JOIN accounts a ON a.id = s.account_id JOIN users u ON u.id = s.assignee_user_id`,
      where: visitWhere.join(' AND '),
      params,
      sortMap: {
        kind: '1', subject: '2', accountName: 'a.display_name', ownerName: 'u.full_name', occurredAt: 'COALESCE(s.checked_out_at, s.updated_at)', outcome: 's.outcome'
      }
    };
  }

  if (template.id === 'complaints') {
    const params: unknown[] = [];
    const where = [scopeClause(scope, actor, params, 'c'), zoneWindow('c.created_at', params, from, to, timezone)];
    if (status) { params.push(status); where.push(`c.status = $${params.length}`); }
    if (accountId) { params.push(accountId); where.push(`c.account_id = $${params.length}`); }
    for (const id of new Set(serviceFilterIds)) {
      params.push(id);
      where.push(`c.assignee_user_id = $${params.length}`);
    }
    if (groupBy === 'status' || groupBy === 'priority' || groupBy === 'assigneeName') {
      const expressions: Record<string, string> = {
        status: 'c.status',
        priority: 'p.label',
        assigneeName: `COALESCE(u.full_name, 'Unassigned')`
      };
      return {
        select: `${expressions[groupBy]} AS "${groupBy}", COUNT(*)::int AS "records"`,
        from: `complaints c LEFT JOIN users u ON u.id = c.assignee_user_id JOIN complaint_priorities p ON p.id = c.priority_id`,
        where: where.join(' AND '),
        params,
        sortMap: { [groupBy]: '1', records: '2' },
        groupBySql: '1'
      };
    }
    return {
      select: `c.id AS "id", c.complaint_no AS "complaintNo", c.subject AS "subject", a.display_name AS "accountName", c.status AS "status",
               p.label AS "priority", COALESCE(u.full_name, 'Unassigned') AS "assigneeName", c.created_at AS "createdAt", c.first_resolved_at AS "resolvedAt",
               CASE WHEN c.first_response_at IS NOT NULL THEN ROUND((EXTRACT(EPOCH FROM (c.first_response_at - c.created_at)) / 3600.0)::numeric, 2)::text ELSE NULL END AS "responseHours",
               CASE WHEN c.first_resolved_at IS NOT NULL THEN ROUND(((EXTRACT(EPOCH FROM (c.first_resolved_at - c.created_at)) - COALESCE(c.pause_seconds_at_resolution, 0)) / 3600.0)::numeric, 2)::text ELSE NULL END AS "resolutionHours"`,
      from: `complaints c
             JOIN accounts a ON a.id = c.account_id
             JOIN complaint_priorities p ON p.id = c.priority_id
             LEFT JOIN users u ON u.id = c.assignee_user_id`,
      where: where.join(' AND '),
      params,
      sortMap: {
        complaintNo: 'c.complaint_no', subject: 'c.subject', accountName: 'a.display_name', status: 'c.status',
        priority: 'p.label', assigneeName: 'u.full_name', createdAt: 'c.created_at', resolvedAt: 'c.first_resolved_at',
        responseHours: 'EXTRACT(EPOCH FROM (c.first_response_at - c.created_at))',
        resolutionHours: '(EXTRACT(EPOCH FROM (c.first_resolved_at - c.created_at)) - COALESCE(c.pause_seconds_at_resolution, 0))'
      }
    };
  }

  if (template.id === 'accounts') {
    const params: unknown[] = [];
    const where = [scopeClause(scope, actor, params, 'a'), zoneWindow('a.created_at', params, from, to, timezone)];
    if (accountId) { params.push(accountId); where.push(`a.id = $${params.length}`); }
    pushSalesOwner(where, params, 'a.owner_user_id');
    if (text) {
      params.push(`%${text}%`);
      where.push(`(a.city ILIKE $${params.length} OR a.state ILIKE $${params.length})`);
    }
    if (groupBy === 'ownerName' || groupBy === 'city' || groupBy === 'lifecycleStatus') {
      const expressions: Record<string, string> = {
        ownerName: 'u.full_name',
        city: `COALESCE(a.city, 'No city')`,
        lifecycleStatus: 'a.lifecycle_status'
      };
      return {
        select: `${expressions[groupBy]} AS "${groupBy}", COUNT(*)::int AS "records"`,
        from: `accounts a JOIN users u ON u.id = a.owner_user_id`,
        where: where.join(' AND '),
        params,
        sortMap: { [groupBy]: '1', records: '2' },
        groupBySql: '1'
      };
    }
    return {
      select: `a.id AS "id", a.account_code AS "accountCode", a.display_name AS "displayName", u.full_name AS "ownerName",
               a.city AS "city", a.state AS "state", a.lifecycle_status AS "lifecycleStatus",
               (SELECT COUNT(*)::int FROM opportunities o WHERE o.account_id = a.id AND o.status = 'OPEN') AS "openOpportunities",
               (SELECT COALESCE(SUM(o.expected_value), 0)::text FROM opportunities o WHERE o.account_id = a.id AND o.status = 'OPEN') AS "pipelineValue",
               a.created_at AS "createdAt"`,
      from: `accounts a JOIN users u ON u.id = a.owner_user_id`,
      where: where.join(' AND '),
      params,
      sortMap: {
        accountCode: 'a.account_code', displayName: 'a.display_name', ownerName: 'u.full_name', city: 'a.city',
        state: 'a.state', lifecycleStatus: 'a.lifecycle_status', createdAt: 'a.created_at', openOpportunities: '8', pipelineValue: '9'
      },
      moneyField: 'pipelineValue'
    };
  }

  throw new AppError('Unknown report template', 400);
}

export async function runReport(actor: Actor, grants: PermissionGrant[], input: RunInput) {
  const template = getTemplate(input.templateId);
  if (!template) throw new AppError('Unknown report template', 404);
  const scope = assertTemplateAccess(template, grants);
  const execs = await validateExecutiveFilters(template.id, actor, grants, input.filters ?? {});
  const { timezone, currencyCode } = await orgClock();
  const columns = pickColumns(template, input.columns);
  const page = Math.max(1, Number(input.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(input.pageSize) || 25));

  // Employee performance needs a dedicated safer query
  if (template.id === 'employee_performance') {
    return runEmployeePerformance(actor, scope, grants, input, timezone, currencyCode, columns, page, pageSize, template, execs);
  }

  // Visits + activities union
  if (template.id === 'visits_activities') {
    return runVisitsActivities(actor, scope, grants, input, timezone, columns, page, pageSize, template, execs);
  }

  const parts = await buildQuery(template, scope, actor, input, timezone, currencyCode, execs);
  const order = sortSql(template, input.sortField, input.sortDirection, parts.sortMap);
  const grouped = Boolean(parts.groupBySql);
  const countSql = grouped
    ? `SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM ${parts.from} WHERE ${parts.where} GROUP BY ${parts.groupBySql}) x`
    : `SELECT COUNT(*)::int AS n FROM ${parts.from} WHERE ${parts.where}`;
  const count = await query<{ n: number }>(countSql, parts.params);
  const total = Number(count.rows[0]?.n ?? 0);
  const offset = (page - 1) * pageSize;
  const dataParams = [...parts.params, pageSize, offset];
  const groupClause = parts.groupBySql ? `GROUP BY ${parts.groupBySql}` : '';
  const rows = await query(
    `SELECT ${parts.select}
     FROM ${parts.from}
     WHERE ${parts.where}
     ${groupClause}
     ORDER BY ${order}
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams
  );

  const summary = await summarize(template, parts, currencyCode);
  const visibleColumns = grouped
    ? Object.keys(rows.rows[0] ?? {}).filter((key) => key !== 'id')
    : columns;

  return {
    template: { id: template.id, name: template.name, category: template.category },
    currencyCode,
    columns: visibleColumns.map((id) => {
      const field = template.fields.find((item) => item.id === id);
      return { id, label: field?.label ?? id, type: field?.type ?? 'text' };
    }),
    filters: input.filters ?? {},
    groupBy: input.groupBy ?? null,
    sort: { field: input.sortField ?? template.defaultSort.field, direction: input.sortDirection ?? template.defaultSort.direction },
    rows: rows.rows,
    pagination: { page, pageSize, total, totalPages: total === 0 ? 0 : Math.ceil(total / pageSize) },
    summary
  };
}

async function summarize(template: ReportTemplate, parts: QueryParts, currencyCode: string | null) {
  const moneyExpr =
    template.id === 'sales_booked' || template.id === 'opportunity_pipeline' || template.id === 'won_lost'
      ? 'o.expected_value'
      : template.id === 'enquiries'
        ? 'e.expected_value'
        : template.id === 'quotations'
          ? 'q.grand_total'
          : null;
  if (!moneyExpr || !parts.moneyField) {
    const countSql = parts.groupBySql
      ? `SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM ${parts.from} WHERE ${parts.where} GROUP BY ${parts.groupBySql}) x`
      : `SELECT COUNT(*)::int AS n FROM ${parts.from} WHERE ${parts.where}`;
    const count = await query<{ n: number }>(countSql, parts.params);
    return { recordCount: Number(count.rows[0]?.n ?? 0), totals: {} as Record<string, string>, currencyCode };
  }
  const result = await query<{ n: number; total: string }>(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(${moneyExpr}), 0)::text AS total
     FROM ${parts.from}
     WHERE ${parts.where}`,
    parts.params
  );
  return {
    recordCount: Number(result.rows[0]?.n ?? 0),
    totals: { [parts.moneyField]: result.rows[0]?.total ?? '0' },
    currencyCode
  };
}

async function runEmployeePerformance(
  actor: Actor,
  scope: PermissionScope,
  grants: PermissionGrant[],
  input: RunInput,
  timezone: string,
  currencyCode: string | null,
  columns: string[],
  page: number,
  pageSize: number,
  template: ReportTemplate,
  execs: ValidatedExecutiveFilters
) {
  const from = cleanDate(input.filters?.from);
  const to = cleanDate(input.filters?.to);
  const filterIds = [...new Set([execs.salesExecutiveId, execs.ownerId].filter((value): value is string => Boolean(value)))];
  const enquiryScope = bestScope(grants, 'enquiries.read');
  const simpleParams: unknown[] = [];
  const simpleScope = scopeClause(scope, actor, simpleParams, 'o');
  const simpleClosed = zoneWindow('o.closed_at', simpleParams, from, to, timezone);
  const simpleCreated = zoneWindow('o.created_at', simpleParams, from, to, timezone);
  const simpleOwners = filterIds.map((id) => {
    simpleParams.push(id);
    return `AND u.id = $${simpleParams.length}`;
  }).join(' ');
  let currencySql = '';
  if (currencyCode) {
    simpleParams.push(currencyCode);
    currencySql = `AND o.currency_code = $${simpleParams.length}`;
  }

  const result = await query(
    `SELECT u.full_name AS "ownerName",
            COUNT(*) FILTER (WHERE ${simpleCreated})::int AS "opportunitiesCreated",
            COUNT(*) FILTER (WHERE o.status = 'WON' AND ${simpleClosed})::int AS "won",
            COUNT(*) FILTER (WHERE o.status = 'LOST' AND ${simpleClosed})::int AS "lost",
            COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'WON' AND ${simpleClosed} ${currencySql}), 0)::text AS "salesBooked",
            CASE WHEN COUNT(*) FILTER (WHERE o.status IN ('WON','LOST') AND ${simpleClosed}) = 0 THEN NULL
                 ELSE ROUND(100.0 * COUNT(*) FILTER (WHERE o.status = 'WON' AND ${simpleClosed})
                      / COUNT(*) FILTER (WHERE o.status IN ('WON','LOST') AND ${simpleClosed}), 1) END AS "conversionRate",
            COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'OPEN' ${currencySql}), 0)::text AS "openPipeline"
     FROM users u
     JOIN opportunities o ON o.owner_user_id = u.id
     WHERE u.is_active = TRUE AND ${simpleScope} ${simpleOwners}
     GROUP BY u.id, u.full_name
     HAVING COUNT(*) > 0
     ORDER BY COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'WON' AND ${simpleClosed} ${currencySql}), 0) DESC
     LIMIT 500`,
    simpleParams
  );

  let rows = result.rows as Array<Record<string, unknown>>;
  if (readable(enquiryScope)) {
    const eParams: unknown[] = [];
    const eScope = scopeClause(enquiryScope, actor, eParams, 'e');
    const eWindow = dateOnlyWindow('e.received_date', eParams, from, to);
    const ownerFilter = filterIds.map((id) => {
      eParams.push(id);
      return `AND u.id = $${eParams.length}`;
    }).join(' ');
    const enquiries = await query<{ name: string; n: number }>(
      `SELECT u.full_name AS name, COUNT(*)::int AS n
       FROM enquiries e JOIN users u ON u.id = e.owner_user_id
       WHERE ${eScope} AND ${eWindow} ${ownerFilter}
       GROUP BY u.full_name`,
      eParams
    );
    const map = new Map(enquiries.rows.map((row) => [row.name, row.n]));
    rows = rows.map((row) => ({ ...row, enquiries: map.get(String(row.ownerName)) ?? 0 }));
    for (const row of enquiries.rows) {
      if (!rows.some((item) => item.ownerName === row.name)) {
        rows.push({
          ownerName: row.name,
          enquiries: row.n,
          opportunitiesCreated: 0,
          won: 0,
          lost: 0,
          salesBooked: '0',
          conversionRate: null,
          openPipeline: '0'
        });
      }
    }
  } else {
    rows = rows.map((row) => ({ ...row, enquiries: null }));
  }

  const total = rows.length;
  const slice = rows.slice((page - 1) * pageSize, page * pageSize);
  const salesTotal = rows.reduce((sum, row) => sum + Number(row.salesBooked ?? 0), 0);

  return {
    template: { id: template.id, name: template.name, category: template.category },
    currencyCode,
    columns: columns.map((id) => {
      const field = template.fields.find((item) => item.id === id);
      return { id, label: field?.label ?? id, type: field?.type ?? 'text' };
    }),
    filters: input.filters ?? {},
    groupBy: null,
    sort: { field: 'salesBooked', direction: 'desc' as const },
    rows: slice,
    pagination: { page, pageSize, total, totalPages: total === 0 ? 0 : Math.ceil(total / pageSize) },
    summary: { recordCount: total, totals: { salesBooked: String(salesTotal) }, currencyCode }
  };
}

async function runVisitsActivities(
  actor: Actor,
  visitScope: PermissionScope,
  grants: PermissionGrant[],
  input: RunInput,
  timezone: string,
  columns: string[],
  page: number,
  pageSize: number,
  template: ReportTemplate,
  execs: ValidatedExecutiveFilters
) {
  const from = cleanDate(input.filters?.from);
  const to = cleanDate(input.filters?.to);
  const accountId = cleanId(input.filters?.accountId, 'account');
  const { ownerId, salesExecutiveId, serviceExecutiveId } = execs;
  const activityScope = bestScope(grants, 'activities.read');

  const visitParams: unknown[] = [];
  const visitWhere = [`s.status = 'COMPLETED'`, scopeClause(visitScope, actor, visitParams, 's'), zoneWindow('COALESCE(s.checked_out_at, s.updated_at)', visitParams, from, to, timezone)];
  if (accountId) { visitParams.push(accountId); visitWhere.push(`s.account_id = $${visitParams.length}`); }
  if (ownerId) { visitParams.push(ownerId); visitWhere.push(`s.assignee_user_id = $${visitParams.length}`); }
  if (salesExecutiveId && serviceExecutiveId) {
    visitParams.push(salesExecutiveId, serviceExecutiveId);
    visitWhere.push(`s.assignee_user_id IN ($${visitParams.length - 1}, $${visitParams.length})`);
  } else if (salesExecutiveId) {
    visitParams.push(salesExecutiveId);
    visitWhere.push(`s.assignee_user_id = $${visitParams.length}`);
  } else if (serviceExecutiveId) {
    visitParams.push(serviceExecutiveId);
    visitWhere.push(`s.assignee_user_id = $${visitParams.length}`);
  }

  const visits = await query(
    `SELECT s.id AS "id", 'Visit' AS "kind", COALESCE(s.outcome, s.notes, 'Completed visit') AS "subject",
            a.display_name AS "accountName", u.full_name AS "ownerName",
            COALESCE(s.checked_out_at, s.updated_at) AS "occurredAt", s.outcome AS "outcome"
     FROM visits s
     JOIN accounts a ON a.id = s.account_id
     JOIN users u ON u.id = s.assignee_user_id
     WHERE ${visitWhere.join(' AND ')}
     ORDER BY COALESCE(s.checked_out_at, s.updated_at) DESC
     LIMIT 2000`,
    visitParams
  );

  let activities: Array<Record<string, unknown>> = [];
  if (readable(activityScope)) {
    const activityParams: unknown[] = [];
    const activityWhere = [scopeClause(activityScope, actor, activityParams, 'v'), zoneWindow('v.occurred_at', activityParams, from, to, timezone)];
    if (accountId) { activityParams.push(accountId); activityWhere.push(`v.account_id = $${activityParams.length}`); }
    if (ownerId) { activityParams.push(ownerId); activityWhere.push(`v.owner_user_id = $${activityParams.length}`); }
    if (salesExecutiveId && serviceExecutiveId) {
      activityParams.push(salesExecutiveId, serviceExecutiveId);
      activityWhere.push(`((v.owner_user_id = $${activityParams.length - 1} AND v.complaint_id IS NULL) OR (v.owner_user_id = $${activityParams.length} AND v.complaint_id IS NOT NULL))`);
    } else if (salesExecutiveId) {
      activityParams.push(salesExecutiveId);
      activityWhere.push(`v.owner_user_id = $${activityParams.length} AND v.complaint_id IS NULL`);
    } else if (serviceExecutiveId) {
      activityParams.push(serviceExecutiveId);
      activityWhere.push(`v.owner_user_id = $${activityParams.length} AND v.complaint_id IS NOT NULL`);
    }
    const result = await query(
      `SELECT v.id AS "id", 'Activity' AS "kind", COALESCE(v.subject, t.label, 'Activity') AS "subject",
              a.display_name AS "accountName", u.full_name AS "ownerName", v.occurred_at AS "occurredAt", NULL AS "outcome"
       FROM activities v
       JOIN accounts a ON a.id = v.account_id
       JOIN users u ON u.id = v.owner_user_id
       LEFT JOIN activity_types t ON t.id = v.activity_type_id
       WHERE ${activityWhere.join(' AND ')}
       ORDER BY v.occurred_at DESC
       LIMIT 2000`,
      activityParams
    );
    activities = result.rows as Array<Record<string, unknown>>;
  }

  const merged = [...(visits.rows as Array<Record<string, unknown>>), ...activities]
    .sort((left, right) => String(right.occurredAt).localeCompare(String(left.occurredAt)));
  const total = merged.length;
  const rows = merged.slice((page - 1) * pageSize, page * pageSize);

  return {
    template: { id: template.id, name: template.name, category: template.category },
    currencyCode: null,
    columns: columns.map((id) => {
      const field = template.fields.find((item) => item.id === id);
      return { id, label: field?.label ?? id, type: field?.type ?? 'text' };
    }),
    filters: input.filters ?? {},
    groupBy: input.groupBy ?? null,
    sort: { field: 'occurredAt', direction: 'desc' as const },
    rows,
    pagination: { page, pageSize, total, totalPages: total === 0 ? 0 : Math.ceil(total / pageSize) },
    summary: { recordCount: total, totals: {}, currencyCode: null }
  };
}

export async function exportCsv(actor: Actor, grants: PermissionGrant[], input: RunInput) {
  const result = await runReport(actor, grants, { ...input, page: 1, pageSize: 100 });
  // Cap export pages
  const pages = Math.min(result.pagination.totalPages || 1, 20);
  const rows = [...result.rows];
  for (let page = 2; page <= pages; page += 1) {
    const next = await runReport(actor, grants, { ...input, page, pageSize: 100 });
    rows.push(...next.rows);
  }
  const headers = result.columns.map((column) => column.label);
  const keys = result.columns.map((column) => column.id);
  const escape = (value: unknown) => {
    const text = value == null ? '' : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = [headers.map(escape).join(',')];
  for (const row of rows) {
    lines.push(keys.map((key) => escape((row as Record<string, unknown>)[key])).join(','));
  }
  return {
    filename: `${result.template.id}-${new Date().toISOString().slice(0, 10)}.csv`,
    content: lines.join('\n')
  };
}

export async function listSavedReports(actor: Actor) {
  const result = await query(
    `SELECT id, name, template_id AS "templateId", config, created_at AS "createdAt", updated_at AS "updatedAt"
     FROM saved_reports WHERE owner_user_id = $1 ORDER BY updated_at DESC LIMIT 100`,
    [actor.id]
  );
  return result.rows;
}

export async function saveReport(actor: Actor, body: { name?: string; templateId?: string; config?: unknown; id?: string }) {
  const name = String(body.name ?? '').trim();
  const templateId = String(body.templateId ?? '').trim();
  if (!name || name.length > 120) throw new AppError('Enter a report name up to 120 characters', 400);
  if (!getTemplate(templateId)) throw new AppError('Unknown report template', 400);
  const config = body.config && typeof body.config === 'object' ? body.config : {};
  if (body.id) {
    if (!UUID.test(body.id)) throw new AppError('Unknown saved report', 404);
    const updated = await query(
      `UPDATE saved_reports SET name = $2, template_id = $3, config = $4::jsonb, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND owner_user_id = $5
       RETURNING id, name, template_id AS "templateId", config, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [body.id, name, templateId, JSON.stringify(config), actor.id]
    );
    if (!updated.rows[0]) throw new AppError('Saved report not found', 404);
    return updated.rows[0];
  }
  const created = await query(
    `INSERT INTO saved_reports (owner_user_id, name, template_id, config)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING id, name, template_id AS "templateId", config, created_at AS "createdAt", updated_at AS "updatedAt"`,
    [actor.id, name, templateId, JSON.stringify(config)]
  );
  return created.rows[0];
}

export async function deleteSavedReport(actor: Actor, id: string) {
  if (!UUID.test(id)) throw new AppError('Unknown saved report', 404);
  const result = await query(`DELETE FROM saved_reports WHERE id = $1 AND owner_user_id = $2 RETURNING id`, [id, actor.id]);
  if (!result.rows[0]) throw new AppError('Saved report not found', 404);
  return { id };
}

export function listAllTemplateIds() {
  return REPORT_TEMPLATES.map((template) => template.id);
}
