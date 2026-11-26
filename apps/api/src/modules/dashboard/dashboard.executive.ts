import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope } from '../access/accessControl';
import { scopeClause } from '../accounts/accounts.repository';
import { serviceReport } from '../pipeline/pipeline.service';

type Actor = { id: string; teamId: string | null };

const PRESETS = ['today', '7d', '30d', '90d', 'this_month', 'last_month', 'this_year', 'custom'] as const;
type Preset = (typeof PRESETS)[number];
const MAX_DAYS = 1827;

const OPEN_ENQUIRY = `e.status IN ('NEW','ASSIGNED','CONTACTED','QUALIFIED')`;
const OPEN_TASK = `k.status IN ('OPEN','IN_PROGRESS')`;

export type ExecutiveQuery = { preset?: string | null; from?: string | null; to?: string | null };

function isPreset(value: string): value is Preset {
  return (PRESETS as readonly string[]).includes(value);
}

function parts(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const { year, month, day } = parts(value);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

function iso(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDays(date: string, days: number) {
  const { year, month, day } = parts(date);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return iso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

export function daysInclusive(from: string, to: string) {
  const start = parts(from);
  const end = parts(to);
  const left = Date.UTC(start.year, start.month - 1, start.day);
  const right = Date.UTC(end.year, end.month - 1, end.day);
  return Math.round((right - left) / 86400000) + 1;
}

function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

export function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const endYear = Number(to.slice(0, 4));
  const endMonth = Number(to.slice(5, 7));
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month === 13) {
      month = 1;
      year += 1;
    }
    if (months.length > 60) break;
  }
  return months;
}

function previousWindow(from: string, to: string) {
  const span = daysInclusive(from, to);
  const previousTo = addDays(from, -1);
  return { previousFrom: addDays(previousTo, -(span - 1)), previousTo };
}

export function resolvePreset(preset: Preset, today: string, from: string | null, to: string | null) {
  if (preset === 'custom') {
    if (!from || !to || !isIsoDate(from) || !isIsoDate(to) || from > to) throw new AppError('Enter a valid date range', 400);
    if (daysInclusive(from, to) > MAX_DAYS) throw new AppError('Choose a date range of five years or less', 400);
    return { from, to, ...previousWindow(from, to) };
  }
  if (preset === 'today') return { from: today, to: today, ...previousWindow(today, today) };
  if (preset === '7d') {
    const start = addDays(today, -6);
    return { from: start, to: today, ...previousWindow(start, today) };
  }
  if (preset === '30d') {
    const start = addDays(today, -29);
    return { from: start, to: today, ...previousWindow(start, today) };
  }
  if (preset === '90d') {
    const start = addDays(today, -89);
    return { from: start, to: today, ...previousWindow(start, today) };
  }
  if (preset === 'this_month') {
    const start = monthStart(today);
    return { from: start, to: today, ...previousWindow(start, today) };
  }
  if (preset === 'last_month') {
    const end = addDays(monthStart(today), -1);
    const start = monthStart(end);
    return { from: start, to: end, ...previousWindow(start, end) };
  }
  const start = `${today.slice(0, 4)}-01-01`;
  return { from: start, to: today, ...previousWindow(start, today) };
}

function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function flowTrend(noun: string, current: number, previous: number) {
  if (current === 0 && previous === 0) return null;
  const percent = changePercent(current, previous);
  const text = percent == null
    ? `${current.toLocaleString('en-US')} ${noun} in this period`
    : `${current.toLocaleString('en-US')} ${noun} · ${percent > 0 ? '+' : ''}${percent}% versus the previous period`;
  return { percent, text };
}

function zonePeriod(column: string, params: unknown[], from: string, to: string, zone: string) {
  params.push(from, to, zone);
  const start = params.length - 2;
  const end = params.length - 1;
  const zoneParam = params.length;
  return `${column} >= ($${start}::timestamp AT TIME ZONE $${zoneParam}) AND ${column} < (($${end}::date + 1)::timestamp AT TIME ZONE $${zoneParam})`;
}

function datePeriod(column: string, params: unknown[], from: string, to: string) {
  params.push(from, to);
  const start = params.length - 1;
  const end = params.length;
  return `${column} >= $${start}::date AND ${column} <= $${end}::date`;
}

function readable(scope: PermissionScope | null): scope is PermissionScope {
  return Boolean(scope && scope !== 'NONE');
}

function fillMonths(months: string[], rows: Array<{ period: string; n: number }>) {
  const found = new Map(rows.map((row) => [row.period, Number(row.n)]));
  return months.map((period) => found.get(period) ?? 0);
}

export async function getExecutive(actor: Actor, permissions: PermissionGrant[], input: ExecutiveQuery) {
  const requested = input.preset || '30d';
  if (!isPreset(requested)) throw new AppError('Choose a valid date range', 400);
  const clock = await query<{ timezone: string; today: string; currency_code: string }>(
    `SELECT timezone, to_char((CURRENT_TIMESTAMP AT TIME ZONE timezone)::date, 'YYYY-MM-DD') AS today, currency_code
     FROM organization_profile LIMIT 1`
  );
  const timezone = clock.rows[0]?.timezone ?? 'UTC';
  const today = clock.rows[0]?.today ?? new Date().toISOString().slice(0, 10);
  const range = resolvePreset(requested, today, input.from ?? null, input.to ?? null);
  const months = monthsBetween(range.from, range.to);
  const accountScope = bestScope(permissions, 'accounts.read');
  const contactScope = bestScope(permissions, 'contacts.read');
  const projectScope = bestScope(permissions, 'projects.read');
  const enquiryScope = bestScope(permissions, 'enquiries.read');
  const opportunityScope = bestScope(permissions, 'opportunities.read');
  const taskScope = bestScope(permissions, 'tasks.read');
  const quotationScope = bestScope(permissions, 'quotations.read');
  const complaintScope = bestScope(permissions, 'complaints.read');
  const activityScope = bestScope(permissions, 'activities.read');
  const visitScope = bestScope(permissions, 'visits.read');

  const accounts = async () => {
    if (!readable(accountScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(accountScope, actor, params, 'a');
    const current = zonePeriod('a.created_at', params, range.from, range.to, timezone);
    const previous = zonePeriod('a.created_at', params, range.previousFrom, range.previousTo, timezone);
    const result = await query<{ total: number; added: number; added_previous: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE ${current})::int AS added,
              COUNT(*) FILTER (WHERE ${previous})::int AS added_previous
       FROM accounts a WHERE ${where}`,
      params
    );
    return result.rows[0];
  };
  const contacts = async () => {
    if (!readable(contactScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(contactScope, actor, params, 'a');
    const current = zonePeriod('c.created_at', params, range.from, range.to, timezone);
    const previous = zonePeriod('c.created_at', params, range.previousFrom, range.previousTo, timezone);
    const result = await query<{ total: number; added: number; added_previous: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE ${current})::int AS added,
              COUNT(*) FILTER (WHERE ${previous})::int AS added_previous
       FROM contacts c JOIN accounts a ON a.id = c.account_id WHERE ${where}`,
      params
    );
    return result.rows[0];
  };
  const enquiries = async () => {
    if (!readable(enquiryScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(enquiryScope, actor, params, 'e');
    const current = datePeriod('e.received_date', params, range.from, range.to);
    const previous = datePeriod('e.received_date', params, range.previousFrom, range.previousTo);
    const result = await query<{ open: number; received: number; received_previous: number }>(
      `SELECT COUNT(*) FILTER (WHERE ${OPEN_ENQUIRY})::int AS open,
              COUNT(*) FILTER (WHERE ${current})::int AS received,
              COUNT(*) FILTER (WHERE ${previous})::int AS received_previous
       FROM enquiries e WHERE ${where}`,
      params
    );
    return result.rows[0];
  };
  const opportunities = async () => {
    if (!readable(opportunityScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(opportunityScope, actor, params, 'o');
    const current = zonePeriod('o.created_at', params, range.from, range.to, timezone);
    const previous = zonePeriod('o.created_at', params, range.previousFrom, range.previousTo, timezone);
    const result = await query<{ open: number; pipeline: string; created: number; created_previous: number }>(
      `SELECT COUNT(*) FILTER (WHERE o.status = 'OPEN')::int AS open,
              COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'OPEN'), 0)::text AS pipeline,
              COUNT(*) FILTER (WHERE ${current})::int AS created,
              COUNT(*) FILTER (WHERE ${previous})::int AS created_previous
       FROM opportunities o WHERE ${where}`,
      params
    );
    return result.rows[0];
  };
  const approvals = async () => {
    if (!readable(quotationScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(quotationScope, actor, params, 'q');
    const result = await query<{ pending: number }>(
      `SELECT COUNT(*)::int AS pending FROM quotations q WHERE q.status = 'SUBMITTED' AND ${where}`,
      params
    );
    return result.rows[0].pending;
  };
  const projects = async () => {
    if (!readable(projectScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(projectScope, actor, params, 'p');
    const result = await query<{ active: number }>(
      `SELECT COUNT(*)::int AS active FROM projects p WHERE p.status = 'ACTIVE' AND ${where}`,
      params
    );
    return result.rows[0].active;
  };
  const tasks = async () => {
    if (!readable(taskScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(taskScope, actor, params, 'k');
    const current = zonePeriod('k.completed_at', params, range.from, range.to, timezone);
    const previous = zonePeriod('k.completed_at', params, range.previousFrom, range.previousTo, timezone);
    const result = await query<{ pending: number; overdue: number; completed: number; completed_previous: number }>(
      `SELECT COUNT(*) FILTER (WHERE ${OPEN_TASK})::int AS pending,
              COUNT(*) FILTER (WHERE ${OPEN_TASK} AND k.due_at < CURRENT_TIMESTAMP)::int AS overdue,
              COUNT(*) FILTER (WHERE k.status = 'COMPLETED' AND ${current})::int AS completed,
              COUNT(*) FILTER (WHERE k.status = 'COMPLETED' AND ${previous})::int AS completed_previous
       FROM tasks k WHERE ${where}`,
      params
    );
    return result.rows[0];
  };
  const complaintsOpen = async () => {
    if (!readable(complaintScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(complaintScope, actor, params, 'c');
    const result = await query<{ open: number }>(
      `SELECT COUNT(*) FILTER (WHERE c.status <> 'CLOSED')::int AS open FROM complaints c WHERE ${where}`,
      params
    );
    return result.rows[0].open;
  };

  const [accountRow, contactRow, enquiryRow, opportunityRow] = await Promise.all([accounts(), contacts(), enquiries(), opportunities()]);
  const [pendingApprovals, activeProjects, taskRow, openComplaints] = await Promise.all([approvals(), projects(), tasks(), complaintsOpen()]);

  const growthEnquiries = async () => {
    if (!readable(enquiryScope)) return [] as Array<{ period: string; n: number }>;
    const params: unknown[] = [];
    const where = scopeClause(enquiryScope, actor, params, 'e');
    const window = datePeriod('e.received_date', params, range.from, range.to);
    const result = await query<{ period: string; n: number }>(
      `SELECT to_char(e.received_date, 'YYYY-MM') AS period, COUNT(*)::int AS n
       FROM enquiries e WHERE ${where} AND ${window} GROUP BY 1`,
      params
    );
    return result.rows;
  };
  const growthOpportunities = async () => {
    if (!readable(opportunityScope)) return [] as Array<{ period: string; n: number }>;
    const params: unknown[] = [];
    const where = scopeClause(opportunityScope, actor, params, 'o');
    const window = zonePeriod('o.created_at', params, range.from, range.to, timezone);
    params.push(timezone);
    const result = await query<{ period: string; n: number }>(
      `SELECT to_char(o.created_at AT TIME ZONE $${params.length}, 'YYYY-MM') AS period, COUNT(*)::int AS n
       FROM opportunities o WHERE ${where} AND ${window} GROUP BY 1`,
      params
    );
    return result.rows;
  };
  const growthConversions = async () => {
    if (!readable(enquiryScope)) return [] as Array<{ period: string; n: number }>;
    const params: unknown[] = [];
    const where = scopeClause(enquiryScope, actor, params, 'e');
    const window = zonePeriod('e.converted_at', params, range.from, range.to, timezone);
    params.push(timezone);
    const result = await query<{ period: string; n: number }>(
      `SELECT to_char(e.converted_at AT TIME ZONE $${params.length}, 'YYYY-MM') AS period, COUNT(*)::int AS n
       FROM enquiries e WHERE e.status = 'CONVERTED' AND ${where} AND ${window} GROUP BY 1`,
      params
    );
    return result.rows;
  };
  const pipeline = async () => {
    if (!readable(opportunityScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(opportunityScope, actor, params, 'o');
    const result = await query<{ code: string; label: string; count: number; value: string }>(
      `SELECT s.code, s.label, COUNT(o.id)::int AS count, COALESCE(SUM(o.expected_value), 0)::text AS value
       FROM opportunity_stages s
       LEFT JOIN opportunities o ON o.stage_id = s.id AND o.status = 'OPEN' AND ${where}
       WHERE s.is_active = TRUE
       GROUP BY s.code, s.label, s.sequence
       ORDER BY s.sequence`,
      params
    );
    const rows = result.rows.filter((row) => Number(row.count) > 0);
    const totalCount = rows.reduce((sum, row) => sum + Number(row.count), 0);
    const totalValue = rows.reduce((sum, row) => sum + Number(row.value), 0);
    return {
      totalCount,
      totalValue: totalValue.toFixed(2),
      stages: rows.map((row) => ({
        code: row.code,
        label: row.label,
        count: Number(row.count),
        value: row.value,
        countPercent: totalCount === 0 ? null : Math.round((Number(row.count) / totalCount) * 1000) / 10,
        valuePercent: totalValue === 0 ? null : Math.round((Number(row.value) / totalValue) * 1000) / 10
      }))
    };
  };

  const [enquiryMonths, opportunityMonths, conversionMonths] = await Promise.all([growthEnquiries(), growthOpportunities(), growthConversions()]);
  const pipelineRows = await pipeline();

  const performance = async () => {
    if (!readable(opportunityScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(opportunityScope, actor, params, 'o');
    const closed = zonePeriod('o.closed_at', params, range.from, range.to, timezone);
    const result = await query<{ won: number; lost: number; won_expected_value: string; lost_expected_value: string }>(
      `SELECT COUNT(*) FILTER (WHERE o.status = 'WON')::int AS won,
              COUNT(*) FILTER (WHERE o.status = 'LOST')::int AS lost,
              COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'WON'), 0)::text AS won_expected_value,
              COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'LOST'), 0)::text AS lost_expected_value
       FROM opportunities o
       WHERE o.status IN ('WON','LOST') AND ${where} AND ${closed}`,
      params
    );
    const forecastParams: unknown[] = [];
    const forecastWhere = scopeClause(opportunityScope, actor, forecastParams, 'o');
    const closeDates = datePeriod('o.expected_close_date', forecastParams, range.from, range.to);
    const forecast = await query<{ weighted: string; count: number }>(
      `SELECT COALESCE(SUM(o.expected_value * o.probability / 100.0), 0)::text AS weighted, COUNT(*)::int AS count
       FROM opportunities o
       WHERE o.status = 'OPEN' AND o.expected_close_date IS NOT NULL AND ${forecastWhere} AND ${closeDates}`,
      forecastParams
    );
    const row = result.rows[0];
    const decided = Number(row.won) + Number(row.lost);
    return {
      won: Number(row.won),
      lost: Number(row.lost),
      wonExpectedValue: row.won_expected_value,
      lostExpectedValue: row.lost_expected_value,
      conversionRate: decided === 0 ? null : Math.round((Number(row.won) / decided) * 1000) / 10,
      weightedForecast: forecast.rows[0].weighted,
      weightedCount: Number(forecast.rows[0].count)
    };
  };

  const actions = async () => {
    const items: Array<{ id: string; kind: string; title: string; detail: string; at: string; entityType: string; entityId: string; accountId: string | null; priority: number }> = [];
    if (readable(quotationScope)) {
      const params: unknown[] = [];
      const where = scopeClause(quotationScope, actor, params, 'q');
      const result = await query<{ id: string; quotation_no: string; account_name: string; grand_total: string; submitted_at: string; account_id: string }>(
        `SELECT q.id, q.quotation_no, a.display_name AS account_name, q.grand_total::text, q.submitted_at, q.account_id
         FROM quotations q JOIN accounts a ON a.id = q.account_id
         WHERE q.status = 'SUBMITTED' AND ${where}
         ORDER BY q.submitted_at ASC NULLS LAST, q.id ASC LIMIT 5`,
        params
      );
      for (const row of result.rows) {
        items.push({
          id: `quotation-${row.id}`, kind: 'Approval', title: row.quotation_no, detail: row.account_name,
          at: row.submitted_at, entityType: 'quotation', entityId: row.id, accountId: row.account_id, priority: 2
        });
      }
    }
    if (readable(taskScope)) {
      const followParams: unknown[] = [];
      const followWhere = scopeClause(taskScope, actor, followParams, 'k');
      const follows = await query<{ id: string; title: string; due_at: string; account_name: string; account_id: string }>(
        `SELECT k.id, k.title, k.due_at, a.display_name AS account_name, k.account_id
         FROM tasks k JOIN accounts a ON a.id = k.account_id
         WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND ${OPEN_TASK} AND k.due_at < CURRENT_TIMESTAMP AND ${followWhere}
         ORDER BY k.due_at ASC, k.id ASC LIMIT 5`,
        followParams
      );
      for (const row of follows.rows) {
        items.push({
          id: `follow-${row.id}`, kind: 'Overdue follow-up', title: row.title, detail: row.account_name,
          at: row.due_at, entityType: 'task', entityId: row.id, accountId: row.account_id, priority: 1
        });
      }
      const taskParams: unknown[] = [];
      const taskWhere = scopeClause(taskScope, actor, taskParams, 'k');
      const overdue = await query<{ id: string; title: string; due_at: string; account_name: string; account_id: string }>(
        `SELECT k.id, k.title, k.due_at, a.display_name AS account_name, k.account_id
         FROM tasks k JOIN accounts a ON a.id = k.account_id
         WHERE k.source = 'MANUAL' AND ${OPEN_TASK} AND k.due_at < CURRENT_TIMESTAMP AND ${taskWhere}
         ORDER BY k.due_at ASC, k.id ASC LIMIT 5`,
        taskParams
      );
      for (const row of overdue.rows) {
        items.push({
          id: `task-${row.id}`, kind: 'Overdue task', title: row.title, detail: row.account_name,
          at: row.due_at, entityType: 'task', entityId: row.id, accountId: row.account_id, priority: 3
        });
      }
    }
    if (readable(visitScope)) {
      const params: unknown[] = [];
      const where = scopeClause(visitScope, actor, params, 's');
      const result = await query<{ id: string; visit_type: string; planned_at: string; account_name: string; account_id: string }>(
        `SELECT s.id, s.visit_type, s.planned_at, a.display_name AS account_name, s.account_id
         FROM visits s JOIN accounts a ON a.id = s.account_id
         WHERE s.status = 'PLANNED' AND s.planned_at >= CURRENT_TIMESTAMP AND ${where}
         ORDER BY s.planned_at ASC, s.id ASC LIMIT 5`,
        params
      );
      for (const row of result.rows) {
        items.push({
          id: `visit-${row.id}`, kind: 'Upcoming visit', title: `${row.visit_type} visit`, detail: row.account_name,
          at: row.planned_at, entityType: 'visit', entityId: row.id, accountId: row.account_id, priority: 4
        });
      }
    }
    if (readable(activityScope)) {
      const params: unknown[] = [];
      const where = scopeClause(activityScope, actor, params, 'v');
      const result = await query<{ id: string; subject: string; occurred_at: string; account_name: string; account_id: string }>(
        `SELECT v.id, v.subject, v.occurred_at, a.display_name AS account_name, v.account_id
         FROM activities v JOIN accounts a ON a.id = v.account_id
         WHERE v.occurred_at >= CURRENT_TIMESTAMP AND ${where}
         ORDER BY v.occurred_at ASC, v.id ASC LIMIT 4`,
        params
      );
      for (const row of result.rows) {
        items.push({
          id: `activity-${row.id}`, kind: 'Scheduled activity', title: row.subject, detail: row.account_name,
          at: row.occurred_at, entityType: 'activity', entityId: row.id, accountId: row.account_id, priority: 5
        });
      }
    }
    return items
      .sort((left, right) => left.priority - right.priority || String(left.at).localeCompare(String(right.at)))
      .slice(0, 12)
      .map(({ priority: _priority, ...item }) => item);
  };

  const recent = async () => {
    if (!readable(activityScope)) return null;
    const params: unknown[] = [];
    const where = scopeClause(activityScope, actor, params, 'v');
    const window = zonePeriod('v.occurred_at', params, range.from, range.to, timezone);
    const result = await query<{
      id: string; subject: string; occurred_at: string; type_label: string; actor_name: string;
      account_name: string; contact_name: string | null; opportunity_title: string | null;
      account_id: string; contact_id: string | null; opportunity_id: string | null;
    }>(
      `SELECT v.id, v.subject, v.occurred_at, t.label AS type_label, u.full_name AS actor_name,
              a.display_name AS account_name, c.full_name AS contact_name, o.title AS opportunity_title,
              v.account_id, v.contact_id, v.opportunity_id
       FROM activities v
       JOIN activity_types t ON t.id = v.activity_type_id
       JOIN users u ON u.id = v.owner_user_id
       JOIN accounts a ON a.id = v.account_id
       LEFT JOIN contacts c ON c.id = v.contact_id
       LEFT JOIN opportunities o ON o.id = v.opportunity_id
       WHERE ${where} AND ${window}
       ORDER BY v.occurred_at DESC, v.id DESC
       LIMIT 8`,
      params
    );
    return result.rows.map((row) => ({
      id: row.id,
      subject: row.subject,
      occurredAt: row.occurred_at,
      typeLabel: row.type_label,
      actorName: row.actor_name,
      accountName: row.account_name,
      contactName: row.contact_name,
      opportunityTitle: row.opportunity_title,
      accountId: row.account_id,
      contactId: row.contact_id,
      opportunityId: row.opportunity_id
    }));
  };

  const [sales, service, actionItems, activities] = await Promise.all([
    performance(),
    readable(complaintScope) ? serviceReport(complaintScope, actor, { from: range.from, to: range.to }) : Promise.resolve(null),
    actions(),
    recent()
  ]);

  const enquirySeries = fillMonths(months, enquiryMonths);
  const opportunitySeries = fillMonths(months, opportunityMonths);
  const conversionSeries = fillMonths(months, conversionMonths);
  const taskDecided = (taskRow?.completed ?? 0) + (taskRow?.pending ?? 0);

  return {
    refreshedAt: new Date().toISOString(),
    currencyCode: clock.rows[0]?.currency_code ?? null,
    range: { preset: requested, timezone, ...range },
    kpis: {
      accounts: accountRow ? { value: accountRow.total, periodCount: accountRow.added, previousCount: accountRow.added_previous, trend: flowTrend('added', accountRow.added, accountRow.added_previous) } : null,
      contacts: contactRow ? { value: contactRow.total, periodCount: contactRow.added, previousCount: contactRow.added_previous, trend: flowTrend('added', contactRow.added, contactRow.added_previous) } : null,
      openEnquiries: enquiryRow ? { value: enquiryRow.open, periodCount: enquiryRow.received, previousCount: enquiryRow.received_previous, trend: flowTrend('received', enquiryRow.received, enquiryRow.received_previous) } : null,
      activeOpportunities: opportunityRow ? { value: opportunityRow.open, pipelineValue: opportunityRow.pipeline, periodCount: opportunityRow.created, previousCount: opportunityRow.created_previous, trend: flowTrend('created', opportunityRow.created, opportunityRow.created_previous) } : null,
      pendingApprovals
    },
    operations: {
      activeProjects,
      pendingTasks: taskRow ? taskRow.pending : null,
      overdueTasks: taskRow ? taskRow.overdue : null,
      openComplaints
    },
    growth: {
      months,
      enquiries: enquirySeries,
      opportunities: opportunitySeries,
      conversions: conversionSeries,
      empty: enquirySeries.every((value) => value === 0) && opportunitySeries.every((value) => value === 0) && conversionSeries.every((value) => value === 0)
    },
    pipeline: pipelineRows,
    sales,
    tasks: taskRow ? {
      completed: taskRow.completed,
      pending: taskRow.pending,
      overdue: taskRow.overdue,
      onTrack: Math.max(taskRow.pending - taskRow.overdue, 0),
      completionRate: taskDecided === 0 ? null : Math.round((taskRow.completed / taskDecided) * 1000) / 10,
      trend: flowTrend('completed', taskRow.completed, taskRow.completed_previous)
    } : null,
    service: service ? {
      open: service.open,
      overdue: service.overdue,
      resolved: service.resolved,
      responseAttainment: service.responseAttainment,
      resolutionAttainment: service.resolutionAttainment,
      responseBreaches: service.responseBreaches,
      resolutionBreaches: service.resolutionBreaches,
      averageResponseHours: service.responseAttainment == null ? null : service.averageResponseHours,
      averageResolutionHours: Number(service.resolved) === 0 ? null : service.averageResolutionHours
    } : null,
    actions: actionItems,
    activities
  };
}
