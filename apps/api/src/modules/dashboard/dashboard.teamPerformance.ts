import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { PermissionGrant, bestScope } from '../access/accessControl';
import { scopeClause } from '../accounts/accounts.repository';
import {
  ExecutiveQuery,
  isIsoDate,
  monthsBetween,
  resolvePreset
} from './dashboard.executive';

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
     LEFT JOIN roles r ON r.id = ur.role_id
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

async function teamMembers(actor: Actor, scope: PermissionScope): Promise<RosterPerson[]> {
  if (scope === 'OWN' || scope === 'ASSIGNED') {
    return loadPeople([actor.id]);
  }

  if (scope === 'TEAM') {
    if (!actor.teamId) return [];
    const result = await query<{ id: string }>(
      `SELECT DISTINCT u.id
       FROM users u
       WHERE u.is_active = TRUE
         AND (
           u.team_id = $1
           OR u.id IN (SELECT user_id FROM team_members WHERE team_id = $1)
           OR u.id = $2
         )
         AND EXISTS (
           SELECT 1 FROM user_roles ur
           JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id = u.id AND r.code IN ('SALES_EXECUTIVE', 'SALES_MANAGER', 'ADMIN')
         )`,
      [actor.teamId, actor.id]
    );
    return loadPeople(result.rows.map((row) => row.id));
  }

  const result = await query<{ id: string }>(
    `SELECT DISTINCT u.id
     FROM users u
     WHERE u.is_active = TRUE
       AND EXISTS (
         SELECT 1 FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = u.id AND r.code IN ('SALES_EXECUTIVE', 'SALES_MANAGER', 'ADMIN')
       )`
  );
  return loadPeople(result.rows.map((row) => row.id));
}

export async function getTeamPerformance(actor: Actor, permissions: PermissionGrant[], input: ExecutiveQuery = {}) {
  const opportunityScope = bestScope(permissions, 'opportunities.read');
  const reportsScope = bestScope(permissions, 'reports.read');
  const scope = readable(reportsScope) ? reportsScope : opportunityScope;
  if (!readable(scope)) throw new AppError('You do not have access to team performance', 403);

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

  const members = await teamMembers(actor, scope);
  const memberIds = new Set(members.map((member) => member.userId));

  const enquiryScope = bestScope(permissions, 'enquiries.read');
  const activityScope = bestScope(permissions, 'activities.read');
  const visitScope = bestScope(permissions, 'visits.read');
  const taskScope = bestScope(permissions, 'tasks.read');

  const scoped = async <T>(
    sqlScope: PermissionScope | null,
    alias: 'o' | 'e' | 'v' | 'k' | 's',
    sql: (where: string, params: unknown[]) => string,
    map: (row: any) => T
  ): Promise<T[]> => {
    if (!readable(sqlScope)) return [];
    const params: unknown[] = [];
    const where = scopeClause(sqlScope, actor, params, alias);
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
    visits, overdueFollowUps, openTasks, created, monthlyWins
  ] = await Promise.all([
    scoped(opportunityScope, 'o', (where) =>
      `SELECT o.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count,
              COALESCE(SUM(o.expected_value), 0)::text AS value
       FROM opportunities o JOIN users u ON u.id = o.owner_user_id
       WHERE o.status = 'OPEN' AND ${where}
       GROUP BY o.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count), value: String(row.value) }) as NamedCount),
    scoped(opportunityScope, 'o', (where, params) =>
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
    scoped(opportunityScope, 'o', closedSql(from, to), mapClosed),
    scoped(opportunityScope, 'o', closedSql(previousFrom, previousTo), mapClosed),
    scoped(enquiryScope, 'e', (where, params) =>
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
    scoped(activityScope, 'v', (where, params) =>
      `SELECT v.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM activities v JOIN users u ON u.id = v.owner_user_id
       WHERE ${where} AND ${dubaiWindow('v.occurred_at', params, from, to)}
       GROUP BY v.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scoped(activityScope, 'v', (where, params) =>
      `SELECT v.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM activities v JOIN users u ON u.id = v.owner_user_id
       WHERE ${where} AND ${dubaiWindow('v.occurred_at', params, previousFrom, previousTo)}
       GROUP BY v.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scoped(visitScope, 's', (where, params) =>
      `SELECT s.assignee_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM visits s JOIN users u ON u.id = s.assignee_user_id
       WHERE s.status = 'COMPLETED' AND ${where}
         AND ${dubaiWindow('COALESCE(s.checked_out_at, s.updated_at)', params, from, to)}
       GROUP BY s.assignee_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scoped(taskScope, 'k', (where) =>
      `SELECT k.assignee_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM tasks k JOIN users u ON u.id = k.assignee_user_id
       WHERE k.source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP')
         AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP AND ${where}
       GROUP BY k.assignee_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scoped(taskScope, 'k', (where) =>
      `SELECT k.assignee_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM tasks k JOIN users u ON u.id = k.assignee_user_id
       WHERE k.status IN ('OPEN','IN_PROGRESS') AND ${where}
       GROUP BY k.assignee_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scoped(opportunityScope, 'o', (where, params) =>
      `SELECT o.owner_user_id AS "userId", u.full_name AS name, COUNT(*)::int AS count
       FROM opportunities o JOIN users u ON u.id = o.owner_user_id
       WHERE ${where} AND ${dubaiWindow('o.created_at', params, from, to)}
       GROUP BY o.owner_user_id, u.full_name`,
    (row) => ({ userId: row.userId as string, name: row.name as string, count: Number(row.count) }) as NamedCount),
    scoped(opportunityScope, 'o', (where, params) => {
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
  for (const list of [openPipeline, forecast, closed, previousClosed, enquiries, activities, visits, overdueFollowUps, openTasks, created]) {
    for (const row of list) {
      if (!memberIds.has(row.userId)) extraIds.add(row.userId);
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

  return {
    refreshedAt: new Date().toISOString(),
    currencyCode,
    timezone,
    range: { from, to, preset, previousFrom, previousTo },
    definition: 'Sales booked are opportunities marked won in the selected period. Pipeline is open opportunity expected value. Weighted forecast uses stage probability. Performance score balances wins, conversion, pipeline, activity, and overdue follow-ups. Period change compares against the immediately previous window of the same length.',
    team: {
      id: actor.teamId,
      memberCount: executives.length,
      executiveCount: executives.filter((row) => row.primaryRole === 'SALES_EXECUTIVE').length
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
    executives: executives.map((row, index) => ({ ...row, rank: index + 1 }))
  };
}
