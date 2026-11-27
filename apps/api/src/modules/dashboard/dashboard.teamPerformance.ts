import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope } from '../access/accessControl';
import { scopeClause } from '../accounts/accounts.repository';
import { serviceReport } from '../pipeline/pipeline.service';
import {
  ExecutiveQuery,
  isIsoDate,
  monthsBetween,
  resolvePreset
} from './dashboard.executive';
import { getExecutiveDirectory, loadConfiguredRoleIds, resolveExecutiveAccess } from './executives';

type Actor = { id: string; teamId: string | null };

type NamedCount = {
  userId: string;
  name: string;
  count: number;
  value?: string;
  weighted?: string;
  qualified?: number;
  assigned?: number;
};

type ClosedRow = {
  userId: string;
  name: string;
  won: number;
  lost: number;
  wonValue: string;
  lostValue: string;
  avgClosureSeconds: string;
};

type RosterPerson = {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  roles: string[];
};

const PRESETS = ['today', '7d', '30d', '90d', 'this_month', 'last_month', 'this_year', 'financial_year', 'custom'] as const;

function readable(scope: PermissionScope | null): scope is PermissionScope {
  return Boolean(scope && scope !== 'NONE');
}

function dubaiWindow(column: string, params: unknown[], from: string, to: string) {
  params.push(from, to);
  const start = params.length - 1;
  const end = params.length;
  const zone = `(SELECT timezone FROM organization_profile LIMIT 1)`;
  return `($${start}::date IS NULL OR ${column} >= ($${start}::timestamp AT TIME ZONE ${zone})) AND ($${end}::date IS NULL OR ${column} < (($${end}::date + 1)::timestamp AT TIME ZONE ${zone}))`;
}

function dateSpan(column: string, params: unknown[], from: string, to: string) {
  params.push(from, to);
  const start = params.length - 1;
  const end = params.length;
  return `($${start}::date IS NULL OR ${column} >= $${start}::date) AND ($${end}::date IS NULL OR ${column} <= $${end}::date)`;
}

function indexByUser<T extends { userId: string }>(rows: T[]) {
  return new Map(rows.map((row) => [row.userId, row]));
}

function conversionRate(won: number, lost: number): number | null {
  const decided = won + lost;
  if (decided === 0) return null;
  return Math.round((won / decided) * 1000) / 10;
}

function scoreExecutive(input: {
  wonValue: number;
  won: number;
  conversion: number | null;
  openValue: number;
  weighted: number;
  activities: number;
  visits: number;
  qualified: number;
  overdueFollowUps: number;
}) {
  const wins = Math.round(Math.min(40, (input.wonValue / 100000) * 4 + input.won * 3));
  const conversion = Math.round(input.conversion == null ? 8 : Math.min(20, input.conversion / 5));
  const pipeline = Math.round(Math.min(15, (input.openValue / 100000) * 1.5 + input.weighted / 100000));
  const activity = Math.round(Math.min(15, input.activities * 0.8 + input.visits * 1.5 + input.qualified * 1.2));
  const disciplinePenalty = Math.round(Math.min(20, input.overdueFollowUps * 4));
  const discipline = Math.max(0, 20 - disciplinePenalty);
  const score = Math.max(0, Math.round(wins + conversion + pipeline + activity - disciplinePenalty));
  return {
    score,
    breakdown: {
      wins,
      conversion,
      pipeline,
      activity,
      discipline,
      max: { wins: 40, conversion: 20, pipeline: 15, activity: 15, discipline: 20 }
    }
  };
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function primaryRole(roles: string[]) {
  if (roles.includes('SALES_MANAGER')) return 'SALES_MANAGER';
  if (roles.includes('ADMIN')) return 'ADMIN';
  if (roles.includes('SALES_EXECUTIVE')) return 'SALES_EXECUTIVE';
  if (roles.includes('SERVICE_EXECUTIVE')) return 'SERVICE_EXECUTIVE';
  return roles[0] ?? 'USER';
}

async function orgMeta() {
  const result = await query<{ currency_code: string; timezone: string; today: string }>(
    `SELECT currency_code, timezone, to_char((CURRENT_TIMESTAMP AT TIME ZONE timezone), 'YYYY-MM-DD') AS today
     FROM organization_profile LIMIT 1`
  );
  const row = result.rows[0];
  if (!row) throw new AppError('Organization profile is missing', 500);
  return { currencyCode: row.currency_code, timezone: row.timezone, today: row.today };
}

async function loadPeople(ids: string[]): Promise<RosterPerson[]> {
  if (ids.length === 0) return [];
  const result = await query<{ id: string; full_name: string; email: string; is_active: boolean; role_codes: string[] }>(
    `SELECT u.id, u.full_name, u.email, u.is_active,
            COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS role_codes
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id AND r.is_active = TRUE
     WHERE u.id = ANY($1::uuid[])
     GROUP BY u.id
     ORDER BY u.full_name ASC`,
    [ids]
  );
  return result.rows.map((row) => ({
    userId: row.id,
    name: row.full_name,
    email: row.email,
    isActive: row.is_active,
    roles: row.role_codes
  }));
}

async function teamMembers(
  actor: Actor,
  scope: PermissionScope,
  salesRoleIds: string[],
  selectedSalesId: string | null
): Promise<RosterPerson[]> {
  if (selectedSalesId) {
    return loadPeople([selectedSalesId]);
  }
  if (scope === 'OWN' || scope === 'ASSIGNED') {
    return loadPeople([actor.id]);
  }

  const roleFilter = salesRoleIds.length > 0
    ? `EXISTS (
         SELECT 1 FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = u.id AND r.is_active = TRUE AND (r.id = ANY($1::uuid[]) OR r.code IN ('SALES_EXECUTIVE', 'SALES_MANAGER', 'ADMIN'))
       )`
    : `EXISTS (
         SELECT 1 FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = u.id AND r.is_active = TRUE AND r.code IN ('SALES_EXECUTIVE', 'SALES_MANAGER', 'ADMIN')
       )`;

  if (scope === 'TEAM') {
    if (!actor.teamId) return [];
    const params: unknown[] = salesRoleIds.length > 0 ? [salesRoleIds, actor.teamId, actor.id] : [actor.teamId, actor.id];
    const teamParam = salesRoleIds.length > 0 ? '$2' : '$1';
    const actorParam = salesRoleIds.length > 0 ? '$3' : '$2';
    const result = await query<{ id: string }>(
      `SELECT DISTINCT u.id
       FROM users u
       WHERE u.is_active = TRUE
         AND (
           u.team_id = ${teamParam}
           OR u.id IN (SELECT user_id FROM team_members WHERE team_id = ${teamParam})
           OR u.id = ${actorParam}
         )
         AND ${roleFilter}`,
      params
    );
    return loadPeople(result.rows.map((row) => row.id));
  }

  const params: unknown[] = salesRoleIds.length > 0 ? [salesRoleIds] : [];
  const result = await query<{ id: string }>(
    `SELECT DISTINCT u.id
     FROM users u
     WHERE u.is_active = TRUE
       AND ${roleFilter}`,
    params
  );
  return loadPeople(result.rows.map((row) => row.id));
}

export async function getTeamPerformance(actor: Actor, permissions: PermissionGrant[], input: ExecutiveQuery = {}) {
  const opportunityScope = bestScope(permissions, 'opportunities.read');
  const reportsScope = bestScope(permissions, 'reports.read');
  const complaintScope = bestScope(permissions, 'complaints.read');
  const scope = readable(reportsScope) ? reportsScope : opportunityScope;
  if (!readable(scope)) throw new AppError('You do not have access to team performance', 403);

  const [salesExecutiveId, serviceExecutiveId] = await Promise.all([
    resolveExecutiveAccess(actor, permissions, 'sales', input.salesExecutiveId ?? input.employeeId ?? null),
    resolveExecutiveAccess(actor, permissions, 'service', input.serviceExecutiveId ?? null)
  ]);

  const { currencyCode, timezone, today } = await orgMeta();
  const preset = input.preset && (PRESETS as readonly string[]).includes(input.preset) ? input.preset : 'this_month';
  if (preset === 'custom' && (!input.from || !input.to || !isIsoDate(input.from) || !isIsoDate(input.to))) {
    throw new AppError('Enter a valid date range', 400);
  }
  const range = resolvePreset(preset as (typeof PRESETS)[number], today, input.from ?? null, input.to ?? null, input.year ?? null);
  const from = range.from;
  const to = range.to;
  const previousFrom = range.previousFrom;
  const previousTo = range.previousTo;

  const [directory, roleConfig] = await Promise.all([
    getExecutiveDirectory(actor, permissions),
    loadConfiguredRoleIds()
  ]);

  const members = await teamMembers(actor, scope, roleConfig.salesRoleIds, salesExecutiveId);
  const memberIds = new Set(members.map((member) => member.userId));

  const enquiryScope = bestScope(permissions, 'enquiries.read');
  const activityScope = bestScope(permissions, 'activities.read');
  const visitScope = bestScope(permissions, 'visits.read');
  const taskScope = bestScope(permissions, 'tasks.read');

  const scopedSales = async <T>(
    sqlScope: PermissionScope | null,
    alias: 'o' | 'e' | 'v' | 'k' | 's',
    sql: (where: string, params: unknown[]) => string,
    map: (row: any) => T
  ): Promise<T[]> => {
    if (!readable(sqlScope)) return [];
    const params: unknown[] = [];
    let where = scopeClause(sqlScope, actor, params, alias);
    if (salesExecutiveId) {
      params.push(salesExecutiveId);
      const ref = `$${params.length}`;
      if (alias === 'k') where = `(${where}) AND k.assignee_user_id = ${ref} AND k.complaint_id IS NULL`;
      else if (alias === 's') where = `(${where}) AND s.assignee_user_id = ${ref}`;
      else if (alias === 'v') where = `(${where}) AND v.owner_user_id = ${ref} AND v.complaint_id IS NULL`;
      else where = `(${where}) AND ${alias}.owner_user_id = ${ref}`;
    } else if (alias === 'k') {
      where = `(${where}) AND k.complaint_id IS NULL`;
    } else if (alias === 'v') {
      where = `(${where}) AND v.complaint_id IS NULL`;
    }
    const result = await query(sql(where, params), params);
    return result.rows.map(map);
  };

  const closedSql = (windowFrom: string, windowTo: string) =>
    (where: string, params: unknown[]) =>
      `SELECT o.owner_user_id AS "userId", u.full_name AS name,
              COUNT(*) FILTER (WHERE o.status = 'WON')::int AS won,
              COUNT(*) FILTER (WHERE o.status = 'LOST')::int AS lost,
              COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'WON'), 0)::text AS "wonValue",
              COALESCE(SUM(o.expected_value) FILTER (WHERE o.status = 'LOST'), 0)::text AS "lostValue",
              COALESCE(AVG(EXTRACT(EPOCH FROM (o.closed_at - o.created_at)))
                FILTER (WHERE o.status IN ('WON','LOST') AND o.closed_at IS NOT NULL), 0)::text AS "avgClosureSeconds"
       FROM opportunities o JOIN users u ON u.id = o.owner_user_id
       WHERE o.status IN ('WON','LOST') AND ${where} AND ${dubaiWindow('o.closed_at', params, windowFrom, windowTo)}
       GROUP BY o.owner_user_id, u.full_name`;

  const mapClosed = (row: any): ClosedRow => ({
    userId: row.userId as string,
    name: row.name as string,
    won: Number(row.won),
    lost: Number(row.lost),
    wonValue: String(row.wonValue),
    lostValue: String(row.lostValue),
    avgClosureSeconds: String(row.avgClosureSeconds)
  });

  const [
    openPipeline, forecast, closed, previousClosed, enquiries, activities, previousActivities,
    visits, overdueFollowUps, openTasks, created, monthlyWins,
    recentOpportunities, recentSalesActivities, pendingSalesTasks
  ] = await Promise.all([
    scopedSales(opportunityScope, 'o', (where) =>
      `SELECT o.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count,
              COALESCE(SUM(o.expected_value), 0)::text AS value
       FROM opportunities o JOIN users u ON u.id = o.owner_user_id
       WHERE o.status = 'OPEN' AND ${where}
       GROUP BY o.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count), value: String(row.value) }) as NamedCount),
    scopedSales(opportunityScope, 'o', (where, params) =>
      `SELECT o.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count,
              COALESCE(SUM(o.expected_value), 0)::text AS value,
              COALESCE(SUM(o.expected_value * o.probability / 100.0), 0)::text AS weighted
       FROM opportunities o JOIN users u ON u.id = o.owner_user_id
       WHERE o.status = 'OPEN' AND ${where} AND ${dateSpan('o.expected_close_date', params, from, to)}
       GROUP BY o.owner_user_id, u.full_name`,
    (row) => ({
      userId: row.userId as string,
      name: row.name as string,
      count: Number(row.count),
      value: String(row.value),
      weighted: String(row.weighted)
    }) as NamedCount),
    scopedSales(opportunityScope, 'o', closedSql(from, to), mapClosed),
    scopedSales(opportunityScope, 'o', closedSql(previousFrom, previousTo), mapClosed),
    scopedSales(enquiryScope, 'e', (where, params) =>
      `SELECT e.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE e.status = 'ASSIGNED')::int AS assigned,
              COUNT(*) FILTER (WHERE e.status IN ('QUALIFIED','CONVERTED'))::int AS qualified
       FROM enquiries e JOIN users u ON u.id = e.owner_user_id
       WHERE ${where} AND ${dubaiWindow('e.created_at', params, from, to)}
       GROUP BY e.owner_user_id, u.full_name`,
    (row) => ({
      userId: row.userId as string,
      name: row.name as string,
      count: Number(row.count),
      assigned: Number(row.assigned),
      qualified: Number(row.qualified)
    }) as NamedCount),
    scopedSales(activityScope, 'v', (where, params) =>
      `SELECT v.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM activities v JOIN users u ON u.id = v.owner_user_id
       WHERE ${where} AND ${dubaiWindow('v.occurred_at', params, from, to)}
       GROUP BY v.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scopedSales(activityScope, 'v', (where, params) =>
      `SELECT v.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM activities v JOIN users u ON u.id = v.owner_user_id
       WHERE ${where} AND ${dubaiWindow('v.occurred_at', params, previousFrom, previousTo)}
       GROUP BY v.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scopedSales(visitScope, 's', (where, params) =>
      `SELECT s.assignee_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM visits s JOIN users u ON u.id = s.assignee_user_id
       WHERE s.status = 'COMPLETED' AND ${where}
         AND ${dubaiWindow('COALESCE(s.checked_out_at, s.updated_at)', params, from, to)}
       GROUP BY s.assignee_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scopedSales(taskScope, 'k', (where) =>
      `SELECT k.assignee_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM tasks k JOIN users u ON u.id = k.assignee_user_id
       WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP')
         AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP AND ${where}
       GROUP BY k.assignee_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scopedSales(taskScope, 'k', (where) =>
      `SELECT k.assignee_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM tasks k JOIN users u ON u.id = k.assignee_user_id
       WHERE k.status IN ('OPEN','IN_PROGRESS') AND ${where}
       GROUP BY k.assignee_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scopedSales(opportunityScope, 'o', (where, params) =>
      `SELECT o.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM opportunities o JOIN users u ON u.id = o.owner_user_id
       WHERE ${where} AND ${dubaiWindow('o.created_at', params, from, to)}
       GROUP BY o.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scopedSales(opportunityScope, 'o', (where, params) => {
      const zone = `(SELECT timezone FROM organization_profile LIMIT 1)`;
      return `SELECT to_char((o.closed_at AT TIME ZONE ${zone}), 'YYYY-MM') AS period,
                     o.owner_user_id AS "userId", u.full_name AS name,
                     COUNT(*)::int AS count,
                     COALESCE(SUM(o.expected_value), 0)::text AS value
              FROM opportunities o JOIN users u ON u.id = o.owner_user_id
              WHERE o.status = 'WON' AND ${where} AND ${dubaiWindow('o.closed_at', params, from, to)}
              GROUP BY period, o.owner_user_id, u.full_name
              ORDER BY period ASC`;
    }, (row) => ({
      period: String(row.period),
      userId: row.userId as string,
      name: row.name as string,
      count: Number(row.count),
      value: String(row.value)
    })),
    scopedSales(opportunityScope, 'o', (where, params) =>
      `SELECT o.id, o.opportunity_no, o.title, a.display_name AS account_name, s.label AS stage_label, o.status,
              COALESCE(o.expected_value, 0)::text AS expected_value, o.expected_close_date::text, o.closed_at, u.full_name AS owner_name
       FROM opportunities o
       JOIN accounts a ON a.id = o.account_id
       JOIN opportunity_stages s ON s.id = o.stage_id
       JOIN users u ON u.id = o.owner_user_id
       WHERE ${where} AND (o.status = 'OPEN' OR ${dubaiWindow('COALESCE(o.closed_at, o.created_at)', params, from, to)})
       ORDER BY COALESCE(o.closed_at, o.created_at) DESC, o.id ASC
       LIMIT 8`,
    (row) => ({
      id: String(row.id),
      opportunityNo: String(row.opportunity_no),
      title: String(row.title),
      accountName: String(row.account_name),
      stageLabel: String(row.stage_label),
      status: String(row.status),
      expectedValue: String(row.expected_value),
      expectedCloseDate: row.expected_close_date ? String(row.expected_close_date) : null,
      closedAt: row.closed_at ?? null,
      ownerName: String(row.owner_name)
    })),
    scopedSales(activityScope, 'v', (where, params) =>
      `SELECT v.id, v.subject, t.label AS type_label, a.display_name AS account_name, u.full_name AS owner_name, v.occurred_at, v.outcome
       FROM activities v
       JOIN activity_types t ON t.id = v.activity_type_id
       JOIN accounts a ON a.id = v.account_id
       JOIN users u ON u.id = v.owner_user_id
       WHERE ${where} AND ${dubaiWindow('v.occurred_at', params, from, to)}
       ORDER BY v.occurred_at DESC, v.id DESC
       LIMIT 8`,
    (row) => ({
      id: String(row.id),
      subject: String(row.subject),
      typeLabel: String(row.type_label),
      accountName: String(row.account_name),
      ownerName: String(row.owner_name),
      occurredAt: row.occurred_at,
      outcome: row.outcome ? String(row.outcome) : null
    })),
    scopedSales(taskScope, 'k', (where) =>
      `SELECT k.id, k.title, k.status, k.source, k.due_at, a.display_name AS account_name, u.full_name AS assignee_name
       FROM tasks k
       JOIN accounts a ON a.id = k.account_id
       JOIN users u ON u.id = k.assignee_user_id
       WHERE k.status IN ('OPEN','IN_PROGRESS') AND ${where}
       ORDER BY k.due_at ASC, k.id ASC
       LIMIT 8`,
    (row) => ({
      id: String(row.id),
      title: String(row.title),
      status: String(row.status),
      source: String(row.source),
      dueAt: row.due_at,
      accountName: String(row.account_name),
      assigneeName: String(row.assignee_name)
    }))
  ]);

  const openMap = indexByUser(openPipeline);
  const forecastMap = indexByUser(forecast);
  const closedMap = indexByUser(closed);
  const previousClosedMap = indexByUser(previousClosed);
  const enquiryMap = indexByUser(enquiries);
  const activityMap = indexByUser(activities);
  const previousActivityMap = indexByUser(previousActivities);
  const visitMap = indexByUser(visits);
  const overdueMap = indexByUser(overdueFollowUps);
  const taskMap = indexByUser(openTasks);
  const createdMap = indexByUser(created);

  const extraIds = new Set<string>();
  if (!salesExecutiveId) {
    for (const list of [openPipeline, forecast, closed, previousClosed, enquiries, activities, visits, overdueFollowUps, openTasks, created]) {
      for (const row of list) {
        if (!memberIds.has(row.userId)) extraIds.add(row.userId);
      }
    }
  }
  const extras = await loadPeople([...extraIds]);
  const roster = [...members, ...extras.filter((person) => !memberIds.has(person.userId))];

  const drafted = roster.map((person) => {
    const open = openMap.get(person.userId);
    const fc = forecastMap.get(person.userId);
    const close = closedMap.get(person.userId);
    const previous = previousClosedMap.get(person.userId);
    const enquiry = enquiryMap.get(person.userId);
    const activity = activityMap.get(person.userId);
    const previousActivity = previousActivityMap.get(person.userId);
    const visit = visitMap.get(person.userId);
    const overdue = overdueMap.get(person.userId);
    const tasks = taskMap.get(person.userId);
    const dealsCreated = createdMap.get(person.userId);
    const won = close?.won ?? 0;
    const lost = close?.lost ?? 0;
    const previousWon = previous?.won ?? 0;
    const previousLost = previous?.lost ?? 0;
    const conversion = conversionRate(won, lost);
    const previousConversion = conversionRate(previousWon, previousLost);
    const wonValue = Number(close?.wonValue ?? 0);
    const previousWonValue = Number(previous?.wonValue ?? 0);
    const openValue = Number(open?.value ?? 0);
    const weighted = Number(fc?.weighted ?? 0);
    const activitiesCount = activity?.count ?? 0;
    const previousActivitiesCount = previousActivity?.count ?? 0;
    const visitsCount = visit?.count ?? 0;
    const qualified = enquiry?.qualified ?? 0;
    const overdueCount = overdue?.count ?? 0;
    const scored = scoreExecutive({
      wonValue,
      won,
      conversion,
      openValue,
      weighted,
      activities: activitiesCount,
      visits: visitsCount,
      qualified,
      overdueFollowUps: overdueCount
    });

    return {
      userId: person.userId,
      name: person.name,
      email: person.email,
      isActive: person.isActive,
      roles: person.roles,
      primaryRole: primaryRole(person.roles),
      openDeals: open?.count ?? 0,
      openPipelineValue: open?.value ?? '0',
      weightedForecast: fc?.weighted ?? '0',
      dealsCreated: dealsCreated?.count ?? 0,
      won,
      lost,
      wonValue: close?.wonValue ?? '0',
      lostValue: close?.lostValue ?? '0',
      conversionRate: conversion,
      averageClosureHours: close ? (Number(close.avgClosureSeconds) / 3600).toFixed(2) : null,
      enquiries: enquiry?.count ?? 0,
      enquiriesAssigned: enquiry?.assigned ?? 0,
      enquiriesQualified: qualified,
      activities: activitiesCount,
      visitsCompleted: visitsCount,
      overdueFollowUps: overdueCount,
      openTasks: tasks?.count ?? 0,
      performanceScore: scored.score,
      scoreBreakdown: scored.breakdown,
      previous: {
        won: previousWon,
        lost: previousLost,
        wonValue: previousWonValue.toFixed(2),
        conversionRate: previousConversion,
        activities: previousActivitiesCount
      },
      deltas: {
        wonValue: pctChange(wonValue, previousWonValue),
        conversionRate: conversion == null || previousConversion == null ? null : Math.round((conversion - previousConversion) * 10) / 10,
        activities: pctChange(activitiesCount, previousActivitiesCount),
        won: pctChange(won, previousWon)
      },
      attention: overdueCount > 0
        ? 'overdue_followups' as const
        : (conversion != null && conversion < 25 && won + lost >= 3 ? 'low_conversion' as const : null)
    };
  }).sort((a, b) => b.performanceScore - a.performanceScore || Number(b.wonValue) - Number(a.wonValue) || a.name.localeCompare(b.name));

  const teamWonValue = drafted.reduce((sum, row) => sum + Number(row.wonValue), 0);
  const executives = drafted.map((row) => ({
    ...row,
    contributionShare: teamWonValue === 0 ? 0 : Math.round((Number(row.wonValue) / teamWonValue) * 1000) / 10
  }));

  const totals = executives.reduce((acc, row) => {
    acc.openDeals += row.openDeals;
    acc.openPipelineValue += Number(row.openPipelineValue);
    acc.weightedForecast += Number(row.weightedForecast);
    acc.won += row.won;
    acc.lost += row.lost;
    acc.wonValue += Number(row.wonValue);
    acc.lostValue += Number(row.lostValue);
    acc.enquiries += row.enquiries;
    acc.activities += row.activities;
    acc.visitsCompleted += row.visitsCompleted;
    acc.overdueFollowUps += row.overdueFollowUps;
    acc.openTasks += row.openTasks;
    acc.previousWon += row.previous.won;
    acc.previousLost += row.previous.lost;
    acc.previousWonValue += Number(row.previous.wonValue);
    acc.previousActivities += row.previous.activities;
    return acc;
  }, {
    openDeals: 0,
    openPipelineValue: 0,
    weightedForecast: 0,
    won: 0,
    lost: 0,
    wonValue: 0,
    lostValue: 0,
    enquiries: 0,
    activities: 0,
    visitsCompleted: 0,
    overdueFollowUps: 0,
    openTasks: 0,
    previousWon: 0,
    previousLost: 0,
    previousWonValue: 0,
    previousActivities: 0
  });

  const decided = totals.won + totals.lost;
  const previousDecided = totals.previousWon + totals.previousLost;
  const conversion = decided === 0 ? null : Math.round((totals.won / decided) * 1000) / 10;
  const previousConversion = previousDecided === 0 ? null : Math.round((totals.previousWon / previousDecided) * 1000) / 10;
  const averageScore = executives.length === 0
    ? 0
    : Math.round((executives.reduce((sum, row) => sum + row.performanceScore, 0) / executives.length) * 10) / 10;
  const conversionSamples = executives.filter((row) => row.conversionRate != null).map((row) => row.conversionRate as number);
  const averageConversion = conversionSamples.length === 0
    ? null
    : Math.round((conversionSamples.reduce((sum, value) => sum + value, 0) / conversionSamples.length) * 10) / 10;
  const top = executives[0] ?? null;
  const periods = monthsBetween(from, to);
  const monthMap = new Map<string, { value: number; deals: number; byOwner: Array<{ userId: string; name: string; value: string; deals: number }> }>();
  for (const period of periods) monthMap.set(period, { value: 0, deals: 0, byOwner: [] });
  for (const row of monthlyWins) {
    const bucket = monthMap.get(row.period) ?? { value: 0, deals: 0, byOwner: [] };
    bucket.value += Number(row.value);
    bucket.deals += row.count;
    bucket.byOwner.push({ userId: row.userId, name: row.name, value: row.value, deals: row.count });
    monthMap.set(row.period, bucket);
  }

  const service = await buildServicePerformanceSection(actor, {
    complaintScope,
    taskScope,
    activityScope,
    from,
    to,
    previousFrom,
    previousTo,
    serviceExecutiveId,
    serviceExecutives: directory.serviceExecutives,
    serviceRoleIds: roleConfig.serviceRoleIds
  });

  return {
    refreshedAt: new Date().toISOString(),
    currencyCode,
    timezone,
    range: { from, to, preset, previousFrom, previousTo },
    filters: {
      canFilterSales: directory.canFilterSales,
      canFilterService: directory.canFilterService,
      salesExecutives: directory.salesExecutives,
      serviceExecutives: directory.serviceExecutives,
      applied: { salesExecutiveId, serviceExecutiveId }
    },
    team: {
      id: actor.teamId,
      memberCount: executives.length,
      executiveCount: executives.filter((row) => row.primaryRole === 'SALES_EXECUTIVE').length
    },
    salesTarget: {
      configured: false,
      targetValue: null,
      achievedValue: totals.wonValue.toFixed(2),
      achievementPercent: null
    },
    insights: {
      topPerformer: top ? { userId: top.userId, name: top.name, performanceScore: top.performanceScore, wonValue: top.wonValue } : null,
      averageScore,
      averageConversion,
      attentionCount: executives.filter((row) => row.attention).length,
      salesConcentration: top && teamWonValue > 0 ? Math.round((Number(top.wonValue) / teamWonValue) * 1000) / 10 : 0,
      activeClosers: executives.filter((row) => row.won + row.lost > 0).length
    },
    totals: {
      openDeals: totals.openDeals,
      openPipelineValue: totals.openPipelineValue.toFixed(2),
      weightedForecast: totals.weightedForecast.toFixed(2),
      won: totals.won,
      lost: totals.lost,
      wonValue: totals.wonValue.toFixed(2),
      lostValue: totals.lostValue.toFixed(2),
      enquiries: totals.enquiries,
      activities: totals.activities,
      visitsCompleted: totals.visitsCompleted,
      overdueFollowUps: totals.overdueFollowUps,
      openTasks: totals.openTasks,
      conversionRate: conversion,
      previous: {
        won: totals.previousWon,
        lost: totals.previousLost,
        wonValue: totals.previousWonValue.toFixed(2),
        activities: totals.previousActivities,
        conversionRate: previousConversion
      },
      deltas: {
        wonValue: pctChange(totals.wonValue, totals.previousWonValue),
        conversionRate: conversion == null || previousConversion == null ? null : Math.round((conversion - previousConversion) * 10) / 10,
        activities: pctChange(totals.activities, totals.previousActivities),
        won: pctChange(totals.won, totals.previousWon)
      }
    },
    salesTrend: periods.map((period) => {
      const bucket = monthMap.get(period) ?? { value: 0, deals: 0, byOwner: [] };
      return {
        period,
        value: bucket.value.toFixed(2),
        deals: bucket.deals,
        byOwner: bucket.byOwner.sort((a, b) => Number(b.value) - Number(a.value))
      };
    }),
    leaderboard: executives.slice(0, 5).map((row, index) => ({
      rank: index + 1,
      userId: row.userId,
      name: row.name,
      performanceScore: row.performanceScore,
      wonValue: row.wonValue,
      conversionRate: row.conversionRate,
      contributionShare: row.contributionShare
    })),
    needsAttention: executives
      .filter((row) => row.attention)
      .slice(0, 8)
      .map((row) => ({
        userId: row.userId,
        name: row.name,
        reason: row.attention,
        overdueFollowUps: row.overdueFollowUps,
        conversionRate: row.conversionRate
      })),
    executives: executives.map((row, index) => ({ ...row, rank: index + 1 })),
    recentOpportunities,
    recentSalesActivities,
    pendingSalesTasks,
    service
  };
}

async function buildServicePerformanceSection(
  actor: Actor,
  opts: {
    complaintScope: PermissionScope | null;
    taskScope: PermissionScope | null;
    activityScope: PermissionScope | null;
    from: string;
    to: string;
    previousFrom: string;
    previousTo: string;
    serviceExecutiveId: string | null;
    serviceExecutives: Array<{ id: string; name: string; email: string; teamName: string | null; roleNames: string[] }>;
    serviceRoleIds: string[];
  }
) {
  if (!readable(opts.complaintScope) && !readable(opts.taskScope)) return null;

  const [currentReport, previousReport] = readable(opts.complaintScope)
    ? await Promise.all([
        serviceReport(opts.complaintScope, actor, { from: opts.from, to: opts.to, assigneeId: opts.serviceExecutiveId }),
        serviceReport(opts.complaintScope, actor, { from: opts.previousFrom, to: opts.previousTo, assigneeId: opts.serviceExecutiveId })
      ])
    : [null, null];

  const sumComplaintCounts = (rows: Array<Record<string, unknown>>) =>
    rows.reduce((sum, row) => sum + Number(row.count ?? 0), 0);

  const assignedTotal = currentReport
    ? sumComplaintCounts(currentReport.complaints as Array<Record<string, unknown>>)
    : 0;
  const previousAssignedTotal = previousReport
    ? sumComplaintCounts(previousReport.complaints as Array<Record<string, unknown>>)
    : 0;

  const taskCondition = (params: unknown[]) => {
    let clause = readable(opts.taskScope) ? scopeClause(opts.taskScope, actor, params, 'k') : 'FALSE';
    if (opts.serviceExecutiveId) {
      params.push(opts.serviceExecutiveId);
      clause = `(${clause}) AND k.assignee_user_id = $${params.length}`;
    } else if (opts.serviceRoleIds.length > 0) {
      params.push(opts.serviceRoleIds);
      clause = `(${clause}) AND (k.complaint_id IS NOT NULL OR EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = k.assignee_user_id AND ur.role_id = ANY($${params.length}::uuid[])))`;
    } else {
      clause = `(${clause}) AND k.complaint_id IS NOT NULL`;
    }
    return clause;
  };

  const taskSummaryParams: unknown[] = [];
  const taskWhere = taskCondition(taskSummaryParams);
  const serviceTasksRes = readable(opts.taskScope)
    ? await query<{ open: number; overdue: number; pending_follow_ups: number }>(
        `SELECT COUNT(*) FILTER (WHERE k.status IN ('OPEN','IN_PROGRESS'))::int AS open,
                COUNT(*) FILTER (WHERE k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP)::int AS overdue,
                COUNT(*) FILTER (WHERE k.status IN ('OPEN','IN_PROGRESS') AND k.complaint_id IS NOT NULL)::int AS pending_follow_ups
         FROM tasks k
         WHERE ${taskWhere}`,
        taskSummaryParams
      )
    : { rows: [{ open: 0, overdue: 0, pending_follow_ups: 0 }] };

  const taskListParams: unknown[] = [];
  const taskListWhere = taskCondition(taskListParams);
  const recentTasksRes = readable(opts.taskScope)
    ? await query<{ id: string; title: string; status: string; due_at: string; account_name: string; assignee_name: string; complaint_no: string | null }>(
        `SELECT k.id, k.title, k.status, k.due_at, a.display_name AS account_name, u.full_name AS assignee_name, c.complaint_no
         FROM tasks k
         JOIN accounts a ON a.id = k.account_id
         JOIN users u ON u.id = k.assignee_user_id
         LEFT JOIN complaints c ON c.id = k.complaint_id
         WHERE k.status IN ('OPEN','IN_PROGRESS') AND ${taskListWhere}
         ORDER BY k.due_at ASC, k.id ASC
         LIMIT 8`,
        taskListParams
      )
    : { rows: [] };

  const activityWhereParts = async (params: unknown[]) => {
    let clause = readable(opts.activityScope) ? scopeClause(opts.activityScope, actor, params, 'v') : 'FALSE';
    if (opts.serviceExecutiveId) {
      params.push(opts.serviceExecutiveId);
      clause = `(${clause}) AND v.complaint_id IS NOT NULL AND v.owner_user_id = $${params.length}`;
    } else {
      clause = `(${clause}) AND v.complaint_id IS NOT NULL`;
    }
    return `${clause} AND ${dubaiWindow('v.occurred_at', params, opts.from, opts.to)}`;
  };

  const actCountParams: unknown[] = [];
  const actListParams: unknown[] = [];
  const [serviceActivitiesCount, recentServiceActivities] = readable(opts.activityScope)
    ? await Promise.all([
        (async () => {
          const w = await activityWhereParts(actCountParams);
          const res = await query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM activities v WHERE ${w}`, actCountParams);
          return res.rows[0]?.count ?? 0;
        })(),
        (async () => {
          const w = await activityWhereParts(actListParams);
          const res = await query<{ id: string; subject: string; type_label: string; account_name: string; actor_name: string; occurred_at: string; complaint_no: string | null }>(
            `SELECT v.id, v.subject, t.label AS type_label, a.display_name AS account_name, u.full_name AS actor_name, v.occurred_at, c.complaint_no
             FROM activities v
             JOIN activity_types t ON t.id = v.activity_type_id
             JOIN accounts a ON a.id = v.account_id
             JOIN users u ON u.id = v.owner_user_id
             LEFT JOIN complaints c ON c.id = v.complaint_id
             WHERE ${w}
             ORDER BY v.occurred_at DESC, v.id DESC
             LIMIT 8`,
            actListParams
          );
          return res.rows.map((row) => ({
            id: row.id,
            subject: row.subject,
            typeLabel: row.type_label,
            accountName: row.account_name,
            actorName: row.actor_name,
            occurredAt: row.occurred_at,
            complaintNo: row.complaint_no
          }));
        })()
      ])
    : [0, []];

  let recentComplaints: Array<{
    id: string;
    complaintNo: string;
    subject: string;
    accountName: string;
    status: string;
    priority: string;
    assigneeName: string;
    createdAt: string;
    resolvedAt: string | null;
  }> = [];
  let assigneeBreakdown: Array<{
    userId: string;
    name: string;
    assigned: number;
    open: number;
    resolved: number;
    overdue: number;
    responseAttainment: number | null;
    resolutionAttainment: number | null;
    averageResponseHours: string | null;
    averageResolutionHours: string | null;
  }> = [];

  if (readable(opts.complaintScope)) {
    const recentParams: unknown[] = [];
    let recentWhere = scopeClause(opts.complaintScope, actor, recentParams, 'c');
    if (opts.serviceExecutiveId) {
      recentParams.push(opts.serviceExecutiveId);
      recentWhere = `(${recentWhere}) AND c.assignee_user_id = $${recentParams.length}`;
    }
    const recentRes = await query<{
      id: string;
      complaint_no: string;
      subject: string;
      account_name: string;
      status: string;
      priority: string;
      assignee_name: string;
      created_at: string;
      first_resolved_at: string | null;
    }>(
      `SELECT c.id, c.complaint_no, c.subject, a.display_name AS account_name, c.status,
              p.label AS priority, u.full_name AS assignee_name, c.created_at, c.first_resolved_at
       FROM complaints c
       JOIN accounts a ON a.id = c.account_id
       JOIN complaint_priorities p ON p.id = c.priority_id
       JOIN users u ON u.id = c.assignee_user_id
       WHERE (${recentWhere}) AND ${dubaiWindow('c.created_at', recentParams, opts.from, opts.to)}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT 8`,
      recentParams
    );
    recentComplaints = recentRes.rows.map((row) => ({
      id: row.id,
      complaintNo: row.complaint_no,
      subject: row.subject,
      accountName: row.account_name,
      status: row.status,
      priority: row.priority,
      assigneeName: row.assignee_name,
      createdAt: row.created_at,
      resolvedAt: row.first_resolved_at
    }));

    const boardParams: unknown[] = [];
    let boardWhere = scopeClause(opts.complaintScope, actor, boardParams, 'c');
    if (opts.serviceExecutiveId) {
      boardParams.push(opts.serviceExecutiveId);
      boardWhere = `(${boardWhere}) AND c.assignee_user_id = $${boardParams.length}`;
    }
    const responseDeadline = `c.created_at + make_interval(hours => p.response_hours)`;
    const resolutionPause = `COALESCE(c.pause_seconds_at_resolution, c.sla_paused_seconds + CASE WHEN c.status = 'WAITING' AND c.waiting_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - c.waiting_started_at))))::int ELSE 0 END)`;
    const resolutionDeadline = `c.created_at + make_interval(hours => p.resolution_hours) + make_interval(secs => ${resolutionPause})`;
    const boardRes = await query<{
      user_id: string;
      name: string;
      assigned: number;
      open: number;
      resolved: number;
      overdue: number;
      response_met: number;
      response_breaches: number;
      resolution_met: number;
      resolution_breaches: number;
      avg_resp: string;
      avg_res: string;
    }>(
      `SELECT u.id AS user_id, u.full_name AS name,
              COUNT(*)::int AS assigned,
              COUNT(*) FILTER (WHERE c.status <> 'CLOSED')::int AS open,
              COUNT(*) FILTER (WHERE c.first_resolved_at IS NOT NULL)::int AS resolved,
              COUNT(*) FILTER (WHERE c.first_resolved_at IS NULL AND c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED') AND CURRENT_TIMESTAMP >= ${resolutionDeadline})::int AS overdue,
              COUNT(*) FILTER (WHERE c.first_response_at IS NOT NULL AND c.first_response_at <= ${responseDeadline})::int AS response_met,
              COUNT(*) FILTER (WHERE (c.first_response_at IS NOT NULL AND c.first_response_at > ${responseDeadline}) OR (c.first_response_at IS NULL AND CURRENT_TIMESTAMP >= ${responseDeadline}))::int AS response_breaches,
              COUNT(*) FILTER (WHERE c.first_resolved_at IS NOT NULL AND c.first_resolved_at <= ${resolutionDeadline})::int AS resolution_met,
              COUNT(*) FILTER (WHERE (c.first_resolved_at IS NOT NULL AND c.first_resolved_at > ${resolutionDeadline}) OR (c.first_resolved_at IS NULL AND CURRENT_TIMESTAMP >= ${resolutionDeadline} AND c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED')))::int AS resolution_breaches,
              COALESCE(AVG(EXTRACT(EPOCH FROM (c.first_response_at - c.created_at))) FILTER (WHERE c.first_response_at IS NOT NULL), 0)::text AS avg_resp,
              COALESCE(AVG(EXTRACT(EPOCH FROM (c.first_resolved_at - c.created_at)) - c.pause_seconds_at_resolution) FILTER (WHERE c.first_resolved_at IS NOT NULL), 0)::text AS avg_res
       FROM complaints c
       JOIN complaint_priorities p ON p.id = c.priority_id
       JOIN users u ON u.id = c.assignee_user_id
       WHERE (${boardWhere}) AND ${dubaiWindow('c.created_at', boardParams, opts.from, opts.to)}
       GROUP BY u.id, u.full_name
       ORDER BY resolved DESC, assigned DESC, u.full_name ASC`,
      boardParams
    );

    const byId = new Map(boardRes.rows.map((r) => [r.user_id, r]));
    const seedExecs = opts.serviceExecutiveId
      ? opts.serviceExecutives.filter((e) => e.id === opts.serviceExecutiveId)
      : opts.serviceExecutives;
    const seen = new Set<string>();
    const rows: typeof assigneeBreakdown = [];
    const percent = (met: number, breach: number) => {
      const total = met + breach;
      return total === 0 ? null : Math.round((met / total) * 1000) / 10;
    };
    for (const r of boardRes.rows) {
      seen.add(r.user_id);
      const respAtt = percent(r.response_met, r.response_breaches);
      const resAtt = percent(r.resolution_met, r.resolution_breaches);
      rows.push({
        userId: r.user_id,
        name: r.name,
        assigned: r.assigned,
        open: r.open,
        resolved: r.resolved,
        overdue: r.overdue,
        responseAttainment: respAtt,
        resolutionAttainment: resAtt,
        averageResponseHours: respAtt == null ? null : (Number(r.avg_resp) / 3600).toFixed(2),
        averageResolutionHours: r.resolved === 0 ? null : (Number(r.avg_res) / 3600).toFixed(2)
      });
    }
    for (const exec of seedExecs) {
      if (!seen.has(exec.id) && !byId.has(exec.id)) {
        rows.push({
          userId: exec.id,
          name: exec.name,
          assigned: 0,
          open: 0,
          resolved: 0,
          overdue: 0,
          responseAttainment: null,
          resolutionAttainment: null,
          averageResponseHours: null,
          averageResolutionHours: null
        });
      }
    }
    assigneeBreakdown = rows;
  }

  return {
    assignedComplaints: assignedTotal,
    openComplaints: currentReport?.open ?? 0,
    resolvedComplaints: currentReport?.resolved ?? 0,
    overdueComplaints: currentReport?.overdue ?? 0,
    responseAttainment: currentReport?.responseAttainment ?? null,
    resolutionAttainment: currentReport?.resolutionAttainment ?? null,
    responseBreaches: currentReport?.responseBreaches ?? 0,
    resolutionBreaches: currentReport?.resolutionBreaches ?? 0,
    averageResponseHours: currentReport?.responseAttainment == null ? null : currentReport.averageResponseHours,
    averageResolutionHours: !currentReport || Number(currentReport.resolved) === 0 ? null : currentReport.averageResolutionHours,
    assignedTasksOpen: serviceTasksRes.rows[0]?.open ?? 0,
    assignedTasksOverdue: serviceTasksRes.rows[0]?.overdue ?? 0,
    pendingServiceFollowUps: serviceTasksRes.rows[0]?.pending_follow_ups ?? 0,
    serviceActivities: serviceActivitiesCount,
    previous: {
      assignedComplaints: previousAssignedTotal,
      resolvedComplaints: previousReport?.resolved ?? 0,
      overdueComplaints: previousReport?.overdue ?? 0
    },
    deltas: {
      assignedComplaints: pctChange(assignedTotal, previousAssignedTotal),
      resolvedComplaints: pctChange(currentReport?.resolved ?? 0, previousReport?.resolved ?? 0)
    },
    complaintsByStatus: (currentReport?.complaints ?? []) as Array<{ status: string; count: number }>,
    complaintsByPriority: (currentReport?.priorities ?? []) as Array<{ priority: string; count: number }>,
    executives: assigneeBreakdown,
    recentComplaints,
    recentServiceTasks: recentTasksRes.rows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      dueAt: row.due_at,
      accountName: row.account_name,
      assigneeName: row.assignee_name,
      complaintNo: row.complaint_no
    })),
    recentServiceActivities
  };
}
