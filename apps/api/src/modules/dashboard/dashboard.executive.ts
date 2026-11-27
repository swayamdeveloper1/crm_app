import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope } from '../access/accessControl';
import { serviceReport } from '../pipeline/pipeline.service';
import { DashFilters, dashWhere, resolveDashFilters } from './dashboard.filters';

type Actor = { id: string; teamId: string | null };

const PRESETS = ['today', '7d', '30d', '90d', 'this_month', 'last_month', 'this_year', 'financial_year', 'custom'] as const;
type Preset = (typeof PRESETS)[number];
const MAX_DAYS = 1827;

const OPEN_ENQUIRY = `e.status IN ('NEW','ASSIGNED','CONTACTED','QUALIFIED')`;
const OPEN_TASK = `k.status IN ('OPEN','IN_PROGRESS')`;

export type ExecutiveQuery = {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  year?: string | null;
  teamId?: string | null;
  employeeId?: string | null;
  salesExecutiveId?: string | null;
  serviceExecutiveId?: string | null;
  accountId?: string | null;
};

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

export function isIsoMonth(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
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

export function financialYearStart(today: string): number {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return month >= 4 ? year : year - 1;
}

export function financialYearBounds(startYear: number) {
  return { from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` };
}

export function financialYearMonths(startYear: number): string[] {
  const months: string[] = [];
  for (let offset = 0; offset < 12; offset += 1) {
    const month = ((3 + offset) % 12) + 1;
    const year = month >= 4 ? startYear : startYear + 1;
    months.push(`${year}-${String(month).padStart(2, '0')}`);
  }
  return months;
}

export function parseFinancialYear(value: string | null, today: string): number {
  const current = financialYearStart(today);
  if (!value) return current;
  if (!/^\d{4}$/.test(value)) throw new AppError('Choose a valid financial year', 400);
  const year = Number(value);
  if (year < 2000 || year > current) throw new AppError('Choose a valid financial year', 400);
  return year;
}

function calendarMonth(period: string) {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${period}-01`, to: iso(year, month, last) };
}

function shiftMonth(period: string, delta: number) {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  const next = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function resolvePreset(preset: Preset, today: string, from: string | null, to: string | null, year: string | null = null) {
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
  if (preset === 'financial_year') {
    const startYear = parseFinancialYear(year, today);
    const bounds = financialYearBounds(startYear);
    const previous = financialYearBounds(startYear - 1);
    return { from: bounds.from, to: bounds.to, previousFrom: previous.from, previousTo: previous.to };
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

type MonthSales = { period: string; value: string; deals: number; unpriced: number };

async function salesByMonth(scope: PermissionScope, actor: Actor, from: string, to: string, timezone: string, currencyCode: string | null, filters: DashFilters) {
  const params: unknown[] = [];
  const where = dashWhere(scope, actor, params, 'o', filters);
  const window = zonePeriod('o.closed_at', params, from, to, timezone);
  params.push(timezone, currencyCode);
  const zoneParam = params.length - 1;
  const currencyParam = params.length;
  const rows = await query<{ period: string; value: string; deals: number; unpriced: number }>(
    `SELECT to_char(o.closed_at AT TIME ZONE $${zoneParam}, 'YYYY-MM') AS period,
            COALESCE(SUM(o.expected_value) FILTER (WHERE $${currencyParam}::text IS NOT NULL AND o.currency_code = $${currencyParam} AND o.expected_value IS NOT NULL), 0)::text AS value,
            COUNT(*) FILTER (WHERE $${currencyParam}::text IS NOT NULL AND o.currency_code = $${currencyParam} AND o.expected_value IS NOT NULL)::int AS deals,
            COUNT(*) FILTER (WHERE o.expected_value IS NULL)::int AS unpriced
     FROM opportunities o
     WHERE o.status = 'WON' AND ${where} AND ${window}
     GROUP BY 1`,
    params
  );
  return rows.rows;
}

function fillSales(months: string[], rows: MonthSales[]): MonthSales[] {
  const found = new Map(rows.map((row) => [row.period, row]));
  return months.map((period) => found.get(period) ?? { period, value: '0.00', deals: 0, unpriced: 0 });
}

function monthLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

async function listAvailableSalesMonths(
  scope: PermissionScope,
  actor: Actor,
  timezone: string,
  today: string,
  filters: DashFilters,
  seedYear?: number
): Promise<string[]> {
  const currentFy = financialYearStart(today);
  const baseYears = [currentFy, currentFy - 1, currentFy - 2].filter((year) => year >= 2000);
  if (seedYear != null && seedYear >= 2000 && seedYear <= currentFy) baseYears.push(seedYear);

  const params: unknown[] = [timezone];
  const where = dashWhere(scope, actor, params, 'o', filters);
  const result = await query<{ period: string }>(
    `SELECT DISTINCT to_char(o.closed_at AT TIME ZONE $1, 'YYYY-MM') AS period
     FROM opportunities o
     WHERE o.status = 'WON' AND o.closed_at IS NOT NULL AND ${where}
     ORDER BY period ASC`,
    params
  );

  const set = new Set<string>();
  for (const fy of baseYears) {
    for (const m of financialYearMonths(fy)) set.add(m);
  }
  for (const row of result.rows) {
    if (isIsoMonth(row.period)) set.add(row.period);
  }
  return [...set].sort();
}

async function otherCurrenciesForWindow(
  scope: PermissionScope,
  actor: Actor,
  from: string,
  to: string,
  timezone: string,
  currencyCode: string | null,
  filters: DashFilters
) {
  const params: unknown[] = [];
  const where = dashWhere(scope, actor, params, 'o', filters);
  const window = zonePeriod('o.closed_at', params, from, to, timezone);
  params.push(currencyCode);
  const currencyParam = params.length;
  const result = await query<{ currency_code: string; value: string }>(
    `SELECT o.currency_code, COALESCE(SUM(o.expected_value), 0)::text AS value
     FROM opportunities o
     WHERE o.status = 'WON' AND o.expected_value IS NOT NULL AND o.currency_code IS NOT NULL
       AND ($${currencyParam}::text IS NULL OR o.currency_code <> $${currencyParam})
       AND ${where} AND ${window}
     GROUP BY o.currency_code
     ORDER BY o.currency_code`,
    params
  );
  return result.rows;
}

export async function getMonthlySalesTrend(
  actor: Actor,
  permissions: PermissionGrant[],
  input: {
    month?: string | null;
    teamId?: string | null;
    employeeId?: string | null;
    salesExecutiveId?: string | null;
    accountId?: string | null;
  }
) {
  const opportunityScope = bestScope(permissions, 'opportunities.read');
  if (!readable(opportunityScope)) {
    throw new AppError('Sales figures are outside your access', 403);
  }

  const { filters } = await resolveDashFilters(actor, permissions, {
    teamId: input.teamId ?? null,
    employeeId: input.employeeId ?? null,
    salesExecutiveId: input.salesExecutiveId ?? null,
    accountId: input.accountId ?? null
  });

  const clock = await query<{ timezone: string; today: string; currency_code: string | null }>(
    `SELECT timezone, to_char((CURRENT_TIMESTAMP AT TIME ZONE timezone)::date, 'YYYY-MM-DD') AS today, currency_code
     FROM organization_profile LIMIT 1`
  );
  const timezone = clock.rows[0]?.timezone ?? 'UTC';
  const today = clock.rows[0]?.today ?? new Date().toISOString().slice(0, 10);
  const currencyCode = clock.rows[0]?.currency_code ?? null;

  const requested = (input.month ?? '').trim();
  const targetMonth = requested || today.slice(0, 7);
  if (!isIsoMonth(targetMonth)) {
    throw new AppError('Choose a valid month and year', 400);
  }

  const previousPeriod = shiftMonth(targetMonth, -1);
  const currentBounds = calendarMonth(targetMonth);
  const previousBounds = calendarMonth(previousPeriod);

  const [rows, otherCurrencies, availableMonths] = await Promise.all([
    salesByMonth(opportunityScope, actor, previousBounds.from, currentBounds.to, timezone, currencyCode, filters),
    otherCurrenciesForWindow(opportunityScope, actor, currentBounds.from, currentBounds.to, timezone, currencyCode, filters),
    listAvailableSalesMonths(opportunityScope, actor, timezone, today, filters)
  ]);

  const byPeriod = new Map(rows.map((row) => [row.period, row]));
  const selected = byPeriod.get(targetMonth) ?? { period: targetMonth, value: '0.00', deals: 0, unpriced: 0 };
  const previous = byPeriod.get(previousPeriod) ?? { period: previousPeriod, value: '0.00', deals: 0, unpriced: 0 };

  const currentVal = Number(selected.value);
  const prevVal = Number(previous.value);
  const deltaAmount = (currentVal - prevVal).toFixed(2);
  const prevLabel = monthLabel(previousPeriod);
  const pct = prevVal <= 0 ? null : Math.round(((currentVal - prevVal) / prevVal) * 1000) / 10;
  const direction: 'up' | 'down' | 'flat' = currentVal > prevVal ? 'up' : currentVal < prevVal ? 'down' : 'flat';

  let message: string;
  if (prevVal <= 0) {
    message = currentVal > 0
      ? `Up ${formatHighlightMoney(currencyCode, selected.value)} from ${formatHighlightMoney(currencyCode, '0')} in ${prevLabel} (no prior-month baseline for % change)`
      : `No sales booked in ${prevLabel} either`;
  } else if (pct === 0) {
    message = `Matches ${prevLabel} (${formatHighlightMoney(currencyCode, previous.value)})`;
  } else {
    const sign = pct! > 0 ? '+' : '';
    message = `${sign}${pct}% vs ${prevLabel} (${formatHighlightMoney(currencyCode, previous.value)})`;
  }

  return {
    currencyCode,
    timezone,
    month: targetMonth,
    label: monthLabel(targetMonth),
    from: currentBounds.from,
    to: currentBounds.to,
    previousMonth: previousPeriod,
    previousLabel: prevLabel,
    selected,
    previous,
    otherCurrencies: otherCurrencies.map((row) => ({ currencyCode: row.currency_code, value: row.value })),
    comparison: {
      previousPeriod,
      previousValue: previous.value,
      deltaAmount,
      changePercent: pct,
      direction,
      message
    },
    availableMonths
  };
}

async function getBusiness(actor: Actor, permissions: PermissionGrant[], timezone: string, today: string, startYear: number, currencyCode: string | null, filters: DashFilters) {
  const opportunityScope = bestScope(permissions, 'opportunities.read');
  const enquiryScope = bestScope(permissions, 'enquiries.read');
  const quotationScope = bestScope(permissions, 'quotations.read');
  const taskScope = bestScope(permissions, 'tasks.read');
  const bounds = financialYearBounds(startYear);
  const currentPeriod = today.slice(0, 7);
  const previousPeriod = shiftMonth(currentPeriod, -1);
  const currentBounds = calendarMonth(currentPeriod);
  const previousBounds = calendarMonth(previousPeriod);
  const elapsed = financialYearMonths(startYear).filter((period) => period <= currentPeriod);

  const monthly = async () => {
    if (!readable(opportunityScope)) return null;
    const [yearRows, recentRows, other, availableMonths] = await Promise.all([
      salesByMonth(opportunityScope, actor, bounds.from, bounds.to, timezone, currencyCode, filters),
      salesByMonth(opportunityScope, actor, previousBounds.from, currentBounds.to, timezone, currencyCode, filters),
      otherCurrenciesForWindow(opportunityScope, actor, bounds.from, bounds.to, timezone, currencyCode, filters),
      listAvailableSalesMonths(opportunityScope, actor, timezone, today, filters, startYear)
    ]);
    const months = fillSales(financialYearMonths(startYear), yearRows);
    const recent = new Map(recentRows.map((row) => [row.period, row]));
    const current = recent.get(currentPeriod) ?? { period: currentPeriod, value: '0.00', deals: 0, unpriced: 0 };
    const previous = recent.get(previousPeriod) ?? { period: previousPeriod, value: '0.00', deals: 0, unpriced: 0 };
    const yearTotal = months.reduce((sum, month) => sum + Number(month.value), 0);
    const zeroMonths = months.filter((month) => Number(month.value) === 0).length;
    let trailingZeroMonths = 0;
    for (let index = elapsed.length - 1; index >= 0; index -= 1) {
      const month = months.find((item) => item.period === elapsed[index]);
      if (!month || Number(month.value) !== 0) break;
      trailingZeroMonths += 1;
    }
    return {
      months,
      availableMonths,
      currencyCode,
      otherCurrencies: other.map((row) => ({ currencyCode: row.currency_code, value: row.value })),
      current,
      previous,
      yearTotal: yearTotal.toFixed(2),
      zeroMonths,
      trailingZeroMonths,
      unpricedWins: months.reduce((sum, month) => sum + Number(month.unpriced), 0)
    };
  };

  const enquiries = async () => {
    if (!readable(enquiryScope)) return null;
    const params: unknown[] = [];
    const where = dashWhere(enquiryScope, actor, params, 'e', filters);
    const year = datePeriod('e.received_date', params, bounds.from, bounds.to);
    const current = datePeriod('e.received_date', params, currentBounds.from, currentBounds.to);
    const previous = datePeriod('e.received_date', params, previousBounds.from, previousBounds.to);
    const result = await query<{ received: number; fresh: number; contacted: number; qualified: number; converted: number; lost: number; current: number; previous: number }>(
      `SELECT COUNT(*) FILTER (WHERE ${year})::int AS received,
              COUNT(*) FILTER (WHERE ${year} AND e.status IN ('NEW','ASSIGNED'))::int AS fresh,
              COUNT(*) FILTER (WHERE ${year} AND e.status IN ('CONTACTED','QUALIFIED'))::int AS contacted,
              COUNT(*) FILTER (WHERE ${year} AND e.status = 'QUALIFIED')::int AS qualified,
              COUNT(*) FILTER (WHERE ${year} AND e.status = 'CONVERTED')::int AS converted,
              COUNT(*) FILTER (WHERE ${year} AND e.status IN ('NOT_QUALIFIED','CLOSED'))::int AS lost,
              COUNT(*) FILTER (WHERE ${current})::int AS current,
              COUNT(*) FILTER (WHERE ${previous})::int AS previous
       FROM enquiries e WHERE ${where}`,
      params
    );
    const row = result.rows[0];
    const received = Number(row.received);
    return {
      received,
      fresh: Number(row.fresh),
      contacted: Number(row.contacted),
      qualified: Number(row.qualified),
      converted: Number(row.converted),
      lost: Number(row.lost),
      conversionPercent: received === 0 ? null : Math.round((Number(row.converted) / received) * 1000) / 10,
      currentMonth: Number(row.current),
      previousMonth: Number(row.previous)
    };
  };

  const pipeline = async () => {
    if (!readable(opportunityScope)) return null;
    const params: unknown[] = [];
    const where = dashWhere(opportunityScope, actor, params, 'o', filters);
    const closed = zonePeriod('o.closed_at', params, bounds.from, bounds.to, timezone);
    params.push(currencyCode);
    const currencyParam = params.length;
    const openStage = `s.is_terminal = FALSE AND o.status = 'OPEN'`;
    const wonStage = `s.code = 'WON' AND o.status = 'WON' AND ${closed}`;
    const lostStage = `s.code = 'LOST' AND o.status = 'LOST' AND ${closed}`;
    const counted = `(${openStage} OR ${wonStage} OR ${lostStage})`;
    const result = await query<{ code: string; label: string; count: number; value: string }>(
      `SELECT s.code, s.label,
              COUNT(o.id) FILTER (WHERE ${counted})::int AS count,
              COALESCE(SUM(o.expected_value) FILTER (WHERE ${counted} AND $${currencyParam}::text IS NOT NULL AND o.currency_code = $${currencyParam}), 0)::text AS value
       FROM opportunity_stages s
       LEFT JOIN opportunities o ON o.stage_id = s.id AND ${where}
       WHERE s.is_active = TRUE
       GROUP BY s.code, s.label, s.sequence, s.is_terminal
       ORDER BY s.sequence`,
      params
    );
    const stages = result.rows.map((row) => ({ code: row.code, label: row.label, count: Number(row.count), value: row.value }));
    const won = stages.find((stage) => stage.code === 'WON');
    const openValue = stages.filter((stage) => stage.code !== 'WON' && stage.code !== 'LOST').reduce((sum, stage) => sum + Number(stage.value), 0);
    return { stages, wonValue: won?.value ?? '0.00', openValue: openValue.toFixed(2) };
  };

  const snapshots = async () => {
    const open = async () => {
      if (!readable(opportunityScope)) return null;
      const params: unknown[] = [];
      const where = dashWhere(opportunityScope, actor, params, 'o', filters);
      params.push(currencyCode);
      const currencyParam = params.length;
      const result = await query<{ count: number; value: string }>(
        `SELECT COUNT(*)::int AS count,
                COALESCE(SUM(o.expected_value) FILTER (WHERE $${currencyParam}::text IS NOT NULL AND o.currency_code = $${currencyParam}), 0)::text AS value
         FROM opportunities o WHERE o.status = 'OPEN' AND ${where}`,
        params
      );
      return { count: Number(result.rows[0].count), value: result.rows[0].value };
    };
    const approvals = async () => {
      if (!readable(quotationScope)) return null;
      const params: unknown[] = [];
      const where = dashWhere(quotationScope, actor, params, 'q', filters);
      const result = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM quotations q WHERE q.status = 'SUBMITTED' AND ${where}`, params);
      return Number(result.rows[0].n);
    };
    const follows = async () => {
      if (!readable(taskScope)) return null;
      const params: unknown[] = [];
      const where = dashWhere(taskScope, actor, params, 'k', filters);
      const result = await query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM tasks k
         WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP AND ${where}`,
        params
      );
      return Number(result.rows[0].n);
    };
    const accountsCard = async () => {
      const accountScope = bestScope(permissions, 'accounts.read');
      if (!readable(accountScope)) return null;
      const params: unknown[] = [];
      const where = dashWhere(accountScope, actor, params, 'a', filters);
      const current = zonePeriod('a.created_at', params, bounds.from, bounds.to, timezone);
      const previous = zonePeriod('a.created_at', params, financialYearBounds(startYear - 1).from, financialYearBounds(startYear - 1).to, timezone);
      const result = await query<{ total: number; added: number; added_previous: number }>(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE ${current})::int AS added,
                COUNT(*) FILTER (WHERE ${previous})::int AS added_previous
         FROM accounts a WHERE ${where}`,
        params
      );
      const row = result.rows[0];
      return {
        value: Number(row.total),
        periodCount: Number(row.added),
        previousCount: Number(row.added_previous),
        changePercent: changePercent(Number(row.added), Number(row.added_previous))
      };
    };
    const wonCard = async () => {
      if (!readable(opportunityScope)) return null;
      const params: unknown[] = [];
      const where = dashWhere(opportunityScope, actor, params, 'o', filters);
      const current = zonePeriod('o.closed_at', params, bounds.from, bounds.to, timezone);
      const previous = zonePeriod('o.closed_at', params, financialYearBounds(startYear - 1).from, financialYearBounds(startYear - 1).to, timezone);
      const result = await query<{ current: number; previous: number }>(
        `SELECT COUNT(*) FILTER (WHERE o.status = 'WON' AND ${current})::int AS current,
                COUNT(*) FILTER (WHERE o.status = 'WON' AND ${previous})::int AS previous
         FROM opportunities o WHERE ${where}`,
        params
      );
      const row = result.rows[0];
      return {
        value: Number(row.current),
        previousCount: Number(row.previous),
        changePercent: changePercent(Number(row.current), Number(row.previous))
      };
    };
    const quotationsCard = async () => {
      if (!readable(quotationScope)) return null;
      const params: unknown[] = [];
      const where = dashWhere(quotationScope, actor, params, 'q', filters);
      const current = zonePeriod('q.created_at', params, bounds.from, bounds.to, timezone);
      const previous = zonePeriod('q.created_at', params, financialYearBounds(startYear - 1).from, financialYearBounds(startYear - 1).to, timezone);
      const result = await query<{ total: number; previous: number; submitted: number }>(
        `SELECT COUNT(*) FILTER (WHERE ${current})::int AS total,
                COUNT(*) FILTER (WHERE ${previous})::int AS previous,
                COUNT(*) FILTER (WHERE q.status = 'SUBMITTED')::int AS submitted
         FROM quotations q WHERE ${where}`,
        params
      );
      const row = result.rows[0];
      return {
        value: Number(row.total),
        previousCount: Number(row.previous),
        changePercent: changePercent(Number(row.total), Number(row.previous)),
        pendingApprovals: Number(row.submitted)
      };
    };
    const [active, pendingApprovals, overdueFollowUps, accounts, won, quotations] = await Promise.all([
      open(), approvals(), follows(), accountsCard(), wonCard(), quotationsCard()
    ]);
    return { active, pendingApprovals, overdueFollowUps, accounts, won, quotations };
  };

  const years = async () => {
    if (!readable(opportunityScope)) return [startYear];
    const params: unknown[] = [timezone];
    const where = dashWhere(opportunityScope, actor, params, 'o', filters);
    const result = await query<{ start_year: number }>(
      `SELECT DISTINCT CASE
         WHEN EXTRACT(MONTH FROM (o.closed_at AT TIME ZONE $1)) >= 4 THEN EXTRACT(YEAR FROM (o.closed_at AT TIME ZONE $1))::int
         ELSE EXTRACT(YEAR FROM (o.closed_at AT TIME ZONE $1))::int - 1
       END AS start_year
       FROM opportunities o
       WHERE o.status = 'WON' AND o.closed_at IS NOT NULL AND ${where}`,
      params
    );
    const current = financialYearStart(today);
    const found = result.rows.map((row) => Number(row.start_year)).filter((year) => year >= 2000 && year <= current);
    // Always offer the current FY plus the prior two so three years of history are selectable.
    const recent = [current, current - 1, current - 2].filter((year) => year >= 2000);
    return [...new Set([...recent, startYear, ...found])].sort((left, right) => right - left);
  };

  const [sales, enquiryFunnel, pipelineRows, counts, yearOptions] = await Promise.all([monthly(), enquiries(), pipeline(), snapshots(), years()]);
  const viewingCurrent = startYear === financialYearStart(today);
  const previousYearSales = async () => {
    if (!readable(opportunityScope) || !sales) return null;
    const rows = await salesByMonth(opportunityScope, actor, financialYearBounds(startYear - 1).from, financialYearBounds(startYear - 1).to, timezone, currencyCode, filters);
    const total = rows.reduce((sum, row) => sum + Number(row.value), 0);
    return total.toFixed(2);
  };
  const previousYearTotal = await previousYearSales();
  const yearSalesChange = sales && previousYearTotal != null
    ? changePercent(Number(sales.yearTotal), Number(previousYearTotal))
    : null;
  const highlights: Array<{ tone: 'up' | 'down' | 'flat' | 'warn'; text: string }> = [];
  if (sales) {
    const now = Number(sales.current.value);
    const then = Number(sales.previous.value);
    if (now > then) highlights.push({ tone: 'up', text: `Sales increased compared with last month (${formatHighlightMoney(currencyCode, sales.previous.value)} → ${formatHighlightMoney(currencyCode, sales.current.value)}).` });
    else if (now < then) highlights.push({ tone: 'down', text: `Sales decreased compared with last month (${formatHighlightMoney(currencyCode, sales.previous.value)} → ${formatHighlightMoney(currencyCode, sales.current.value)}).` });
    else if (now === 0) highlights.push({ tone: 'flat', text: 'No sales booked this month or last month.' });
    else highlights.push({ tone: 'flat', text: `Sales this month match last month at ${formatHighlightMoney(currencyCode, sales.current.value)}.` });
  }
  if (counts.won && counts.won.value > 0) {
    highlights.push({ tone: 'up', text: `${counts.won.value.toLocaleString('en-IN')} opportunities won this financial year.` });
  }
  if (counts.overdueFollowUps != null && counts.overdueFollowUps > 0) {
    highlights.push({ tone: 'warn', text: `${counts.overdueFollowUps.toLocaleString('en-IN')} follow-ups are overdue.` });
  }
  if (counts.pendingApprovals != null && counts.pendingApprovals > 0) {
    highlights.push({ tone: 'warn', text: `${counts.pendingApprovals.toLocaleString('en-IN')} quotations are awaiting approval.` });
  }
  return {
    moneyReceived: null,
    currencyCode,
    financialYear: { startYear, ...bounds, label: `April ${startYear} – March ${startYear + 1}`, years: yearOptions },
    currentMonth: currentPeriod,
    previousMonth: previousPeriod,
    sales,
    enquiries: enquiryFunnel,
    pipeline: pipelineRows,
    activeOpportunities: counts.active,
    pendingApprovals: counts.pendingApprovals,
    overdueFollowUps: counts.overdueFollowUps,
    cards: {
      accounts: counts.accounts,
      sales: sales ? {
        value: sales.yearTotal,
        previousValue: previousYearTotal ?? '0.00',
        changePercent: yearSalesChange,
        currentMonthValue: sales.current.value,
        previousMonthValue: sales.previous.value,
        monthChangePercent: changePercent(Number(sales.current.value), Number(sales.previous.value))
      } : null,
      enquiries: enquiryFunnel ? {
        value: enquiryFunnel.received,
        previousCount: null as number | null,
        currentMonth: enquiryFunnel.currentMonth,
        previousMonth: enquiryFunnel.previousMonth,
        changePercent: changePercent(enquiryFunnel.currentMonth, enquiryFunnel.previousMonth)
      } : null,
      won: counts.won,
      quotations: counts.quotations
    },
    highlights,
    insight: sales ? {
      mode: viewingCurrent ? 'current_month' as const : 'closed_year' as const,
      currentValue: sales.current.value,
      previousValue: sales.previous.value,
      yearTotal: sales.yearTotal,
      zeroMonths: sales.zeroMonths,
      trailingZeroMonths: sales.trailingZeroMonths,
      unpricedWins: sales.unpricedWins,
      otherCurrencies: sales.otherCurrencies
    } : null
  };
}

function formatHighlightMoney(currency: string | null, value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency && /^[A-Z]{3}$/.test(currency) && currency !== 'AED' ? currency : 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount);
  } catch {
    return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

export async function getExecutive(actor: Actor, permissions: PermissionGrant[], input: ExecutiveQuery) {
  const requested = input.preset || 'financial_year';
  if (!isPreset(requested)) throw new AppError('Choose a valid date range', 400);
  const { filters, meta: filterMeta } = await resolveDashFilters(actor, permissions, {
    teamId: input.teamId ?? null,
    employeeId: input.employeeId ?? null,
    salesExecutiveId: input.salesExecutiveId ?? null,
    serviceExecutiveId: input.serviceExecutiveId ?? null,
    accountId: input.accountId ?? null
  });
  const clock = await query<{ timezone: string; today: string; currency_code: string }>(
    `SELECT timezone, to_char((CURRENT_TIMESTAMP AT TIME ZONE timezone)::date, 'YYYY-MM-DD') AS today, currency_code
     FROM organization_profile LIMIT 1`
  );
  const timezone = clock.rows[0]?.timezone ?? 'UTC';
  const today = clock.rows[0]?.today ?? new Date().toISOString().slice(0, 10);
  const range = resolvePreset(requested, today, input.from ?? null, input.to ?? null, input.year ?? null);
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
    const where = dashWhere(accountScope, actor, params, 'a', filters);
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
    const where = dashWhere(contactScope, actor, params, 'a', filters);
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
    const where = dashWhere(enquiryScope, actor, params, 'e', filters);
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
    const where = dashWhere(opportunityScope, actor, params, 'o', filters);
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
    const where = dashWhere(quotationScope, actor, params, 'q', filters);
    const result = await query<{ pending: number }>(
      `SELECT COUNT(*)::int AS pending FROM quotations q WHERE q.status = 'SUBMITTED' AND ${where}`,
      params
    );
    return result.rows[0].pending;
  };
  const projects = async () => {
    if (!readable(projectScope)) return null;
    const params: unknown[] = [];
    const where = dashWhere(projectScope, actor, params, 'p', filters);
    const result = await query<{ active: number }>(
      `SELECT COUNT(*)::int AS active FROM projects p WHERE p.status = 'ACTIVE' AND ${where}`,
      params
    );
    return result.rows[0].active;
  };
  const tasks = async () => {
    if (!readable(taskScope)) return null;
    const params: unknown[] = [];
    const where = dashWhere(taskScope, actor, params, 'k', filters);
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
    const where = dashWhere(complaintScope, actor, params, 'c', filters);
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
    const where = dashWhere(enquiryScope, actor, params, 'e', filters);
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
    const where = dashWhere(opportunityScope, actor, params, 'o', filters);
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
    const where = dashWhere(enquiryScope, actor, params, 'e', filters);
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
    const where = dashWhere(opportunityScope, actor, params, 'o', filters);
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
    const where = dashWhere(opportunityScope, actor, params, 'o', filters);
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
    const forecastWhere = dashWhere(opportunityScope, actor, forecastParams, 'o', filters);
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
    const items: Array<{
      id: string; kind: string; title: string; detail: string; at: string; entityType: string; entityId: string;
      accountId: string | null; accountName: string | null; assigneeName: string | null; status: string; priority: number;
    }> = [];
    if (readable(quotationScope)) {
      const params: unknown[] = [];
      const where = dashWhere(quotationScope, actor, params, 'q', filters);
      const result = await query<{ id: string; quotation_no: string; account_name: string; grand_total: string; submitted_at: string; account_id: string; owner_name: string }>(
        `SELECT q.id, q.quotation_no, a.display_name AS account_name, q.grand_total::text, q.submitted_at, q.account_id, u.full_name AS owner_name
         FROM quotations q
         JOIN accounts a ON a.id = q.account_id
         JOIN users u ON u.id = q.owner_user_id
         WHERE q.status = 'SUBMITTED' AND ${where}
         ORDER BY q.submitted_at ASC NULLS LAST, q.id ASC LIMIT 5`,
        params
      );
      for (const row of result.rows) {
        items.push({
          id: `quotation-${row.id}`, kind: 'Approval', title: row.quotation_no, detail: row.account_name,
          at: row.submitted_at, entityType: 'quotation', entityId: row.id, accountId: row.account_id,
          accountName: row.account_name, assigneeName: row.owner_name, status: 'SUBMITTED', priority: 2
        });
      }
    }
    if (readable(taskScope)) {
      const followParams: unknown[] = [];
      const followWhere = dashWhere(taskScope, actor, followParams, 'k', filters);
      const follows = await query<{ id: string; title: string; due_at: string; account_name: string; account_id: string; assignee_name: string | null; status: string }>(
        `SELECT k.id, k.title, k.due_at, a.display_name AS account_name, k.account_id, u.full_name AS assignee_name, k.status
         FROM tasks k
         JOIN accounts a ON a.id = k.account_id
         LEFT JOIN users u ON u.id = COALESCE(k.assignee_user_id, k.owner_user_id)
         WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND ${OPEN_TASK} AND k.due_at < CURRENT_TIMESTAMP AND ${followWhere}
         ORDER BY k.due_at ASC, k.id ASC LIMIT 5`,
        followParams
      );
      for (const row of follows.rows) {
        items.push({
          id: `follow-${row.id}`, kind: 'Overdue follow-up', title: row.title, detail: row.account_name,
          at: row.due_at, entityType: 'task', entityId: row.id, accountId: row.account_id,
          accountName: row.account_name, assigneeName: row.assignee_name, status: row.status, priority: 1
        });
      }
      const taskParams: unknown[] = [];
      const taskWhere = dashWhere(taskScope, actor, taskParams, 'k', filters);
      const overdue = await query<{ id: string; title: string; due_at: string; account_name: string; account_id: string; assignee_name: string | null; status: string }>(
        `SELECT k.id, k.title, k.due_at, a.display_name AS account_name, k.account_id, u.full_name AS assignee_name, k.status
         FROM tasks k
         JOIN accounts a ON a.id = k.account_id
         LEFT JOIN users u ON u.id = COALESCE(k.assignee_user_id, k.owner_user_id)
         WHERE k.source = 'MANUAL' AND ${OPEN_TASK} AND k.due_at < CURRENT_TIMESTAMP AND ${taskWhere}
         ORDER BY k.due_at ASC, k.id ASC LIMIT 5`,
        taskParams
      );
      for (const row of overdue.rows) {
        items.push({
          id: `task-${row.id}`, kind: 'Overdue task', title: row.title, detail: row.account_name,
          at: row.due_at, entityType: 'task', entityId: row.id, accountId: row.account_id,
          accountName: row.account_name, assigneeName: row.assignee_name, status: row.status, priority: 3
        });
      }
    }
    if (readable(visitScope)) {
      const params: unknown[] = [];
      const where = dashWhere(visitScope, actor, params, 's', filters);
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
          at: row.planned_at, entityType: 'visit', entityId: row.id, accountId: row.account_id,
          accountName: row.account_name, assigneeName: null, status: 'PLANNED', priority: 5
        });
      }
    }
    if (readable(complaintScope)) {
      const params: unknown[] = [];
      const where = dashWhere(complaintScope, actor, params, 'c', filters);
      const resolutionPause = `COALESCE(c.pause_seconds_at_resolution, c.sla_paused_seconds + CASE WHEN c.status = 'WAITING' AND c.waiting_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - c.waiting_started_at))))::int ELSE 0 END)`;
      const overdueSql = `c.first_resolved_at IS NULL AND CURRENT_TIMESTAMP >= c.created_at + make_interval(hours => p.resolution_hours) + make_interval(secs => ${resolutionPause})`;
      const result = await query<{ id: string; complaint_no: string; subject: string; account_name: string; account_id: string; created_at: string; overdue: boolean; status: string }>(
        `SELECT c.id, c.complaint_no, c.subject, a.display_name AS account_name, c.account_id, c.created_at, (${overdueSql}) AS overdue, c.status
         FROM complaints c
         JOIN accounts a ON a.id = c.account_id
         JOIN complaint_priorities p ON p.id = c.priority_id
         WHERE c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED') AND ${where}
         ORDER BY (${overdueSql}) DESC, c.created_at ASC, c.id ASC
         LIMIT 5`,
        params
      );
      for (const row of result.rows) {
        items.push({
          id: `complaint-${row.id}`, kind: row.overdue ? 'Complaint past its deadline' : 'Open complaint', title: row.subject, detail: `${row.complaint_no} · ${row.account_name}`,
          at: row.created_at, entityType: 'complaint', entityId: row.id, accountId: row.account_id,
          accountName: row.account_name, assigneeName: null, status: row.status, priority: row.overdue ? 4 : 6
        });
      }
    }
    return items
      .sort((left, right) => left.priority - right.priority || String(left.at).localeCompare(String(right.at)))
      .slice(0, 5)
      .map(({ priority: _priority, ...item }) => item);
  };

  const recent = async () => {
    if (!readable(activityScope)) return null;
    const params: unknown[] = [];
    const where = dashWhere(activityScope, actor, params, 'v', filters);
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
       LIMIT 5`,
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

  const businessYear = requested === 'financial_year' ? Number(range.from.slice(0, 4)) : financialYearStart(today);
  const [sales, service, actionItems, activities, business] = await Promise.all([
    performance(),
    readable(complaintScope)
      ? serviceReport(complaintScope, actor, {
          from: range.from,
          to: range.to,
          assigneeId: filters.serviceExecutiveId ?? filters.employeeId ?? null,
          teamId: filters.teamId,
          accountId: filters.accountId ?? null
        })
      : Promise.resolve(null),
    actions(),
    recent(),
    getBusiness(actor, permissions, timezone, today, businessYear, clock.rows[0]?.currency_code ?? null, filters)
  ]);

  const enquirySeries = fillMonths(months, enquiryMonths);
  const opportunitySeries = fillMonths(months, opportunityMonths);
  const conversionSeries = fillMonths(months, conversionMonths);
  const taskDecided = (taskRow?.completed ?? 0) + (taskRow?.pending ?? 0);

  return {
    refreshedAt: new Date().toISOString(),
    currencyCode: clock.rows[0]?.currency_code ?? null,
    range: { preset: requested, timezone, ...range },
    filters: filterMeta,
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
    activities,
    business
  };
}
