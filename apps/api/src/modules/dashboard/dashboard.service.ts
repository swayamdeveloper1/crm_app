import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { PermissionGrant, bestScope } from '../access/accessControl';
import { scopeClause } from '../accounts/accounts.repository';

type Actor = { id: string; teamId: string | null };

async function scopedCount(scope: PermissionScope | null, actor: Actor, fromSql: string, alias: 'a' | 'p' | 'e' | 'o' | 'q' | 'k' | 'c' | 'v', extra = ''): Promise<number | null> {
  if (!scope || scope === 'NONE') return null;
  const params: unknown[] = [];
  const where = scopeClause(scope, actor, params, alias);
  const result = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${fromSql} WHERE (${where}) ${extra}`, params);
  return result.rows[0].n;
}

export async function getStats(actor: Actor, permissions: PermissionGrant[]) {
  const userCountRes = await query<{ count: string }>('SELECT COUNT(*) as count FROM users');
  const roleCountRes = await query<{ count: string }>('SELECT COUNT(*) as count FROM roles');
  const activeUserRes = await query<{ count: string }>('SELECT COUNT(*) as count FROM users WHERE is_active = true');
  const currency = await query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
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
  const openStatuses = `AND status IN ('NEW','ASSIGNED','CONTACTED','QUALIFIED')`;
  const [accounts, contacts, activeProjects, openEnquiries, openOpportunities, pendingTasks, overdueTasks, quotationsAwaitingApproval, openComplaints] = await Promise.all([
    scopedCount(accountScope, actor, 'accounts a', 'a'),
    scopedCount(contactScope, actor, 'contacts c JOIN accounts a ON a.id = c.account_id', 'a'),
    scopedCount(projectScope, actor, 'projects p', 'p', `AND p.status = 'ACTIVE'`),
    scopedCount(enquiryScope, actor, 'enquiries e', 'e', openStatuses),
    scopedCount(opportunityScope, actor, 'opportunities o', 'o', `AND o.status = 'OPEN'`),
    scopedCount(taskScope, actor, 'tasks k', 'k', `AND k.status IN ('OPEN','IN_PROGRESS')`),
    scopedCount(taskScope, actor, 'tasks k', 'k', `AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP`),
    scopedCount(quotationScope, actor, 'quotations q', 'q', `AND q.status = 'SUBMITTED'`),
    scopedCount(complaintScope, actor, 'complaints c', 'c', `AND c.status <> 'CLOSED'`)
  ]);
  let pipelineValue: string | null = null;
  if (opportunityScope && opportunityScope !== 'NONE') {
    const params: unknown[] = [];
    const where = scopeClause(opportunityScope, actor, params, 'o');
    const result = await query<{ value: string }>(`SELECT COALESCE(SUM(o.expected_value), 0)::text AS value FROM opportunities o WHERE o.status = 'OPEN' AND (${where})`, params);
    pipelineValue = result.rows[0].value;
  }
  let recentActivities: Array<{ subject: string; occurredAt: string; typeLabel: string }> = [];
  if (activityScope && activityScope !== 'NONE') {
    const params: unknown[] = [];
    const where = scopeClause(activityScope, actor, params, 'v');
    const result = await query<{ subject: string; occurred_at: string; type_label: string }>(
      `SELECT v.subject, v.occurred_at, t.label AS type_label FROM activities v JOIN activity_types t ON t.id = v.activity_type_id WHERE ${where} ORDER BY v.occurred_at DESC LIMIT 5`,
      params
    );
    recentActivities = result.rows.map((row) => ({ subject: row.subject, occurredAt: row.occurred_at, typeLabel: row.type_label }));
  }
  let upcomingFollowUps: Array<{ title: string; dueAt: string }> = [];
  if (taskScope && taskScope !== 'NONE') {
    const params: unknown[] = [];
    const where = scopeClause(taskScope, actor, params, 'k');
    const result = await query<{ title: string; due_at: string }>(
      `SELECT k.title, k.due_at FROM tasks k WHERE k.status IN ('OPEN','IN_PROGRESS') AND k.due_at >= CURRENT_TIMESTAMP AND (${where}) ORDER BY k.due_at LIMIT 5`,
      params
    );
    upcomingFollowUps = result.rows.map((row) => ({ title: row.title, dueAt: row.due_at }));
  }
  const mine = async (extra: string) => {
    if (!taskScope || taskScope === 'NONE') return null;
    const params: unknown[] = [actor.id];
    const where = scopeClause(taskScope, actor, params, 'k');
    const result = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM tasks k WHERE k.assignee_user_id = $1 AND (${where}) ${extra}`, params);
    return result.rows[0].n;
  };
  const today = `AND k.status IN ('OPEN','IN_PROGRESS') AND (k.due_at AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))::date = (CURRENT_TIMESTAMP AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))::date`;
  const [myOpenTasks, myOverdueTasks, dueTodayTasks] = await Promise.all([
    mine(`AND k.status IN ('OPEN','IN_PROGRESS')`),
    mine(`AND k.status IN ('OPEN','IN_PROGRESS') AND k.due_at < CURRENT_TIMESTAMP`),
    scopedCount(taskScope, actor, 'tasks k', 'k', today)
  ]);
  let upcomingVisits: Array<{ title: string; plannedAt: string }> = [];
  if (visitScope && visitScope !== 'NONE') {
    const params: unknown[] = [];
    const where = scopeClause(visitScope, actor, params, 's');
    const result = await query<{ visit_type: string; planned_at: string; account_name: string }>(
      `SELECT s.visit_type, s.planned_at, a.display_name AS account_name FROM visits s JOIN accounts a ON a.id = s.account_id WHERE s.status = 'PLANNED' AND s.planned_at >= CURRENT_TIMESTAMP AND (${where}) ORDER BY s.planned_at LIMIT 5`,
      params
    );
    upcomingVisits = result.rows.map((row) => ({ title: `${row.visit_type} · ${row.account_name}`, plannedAt: row.planned_at }));
  }
  return {
    totalUsers: parseInt(userCountRes.rows[0].count, 10),
    activeUsers: parseInt(activeUserRes.rows[0].count, 10),
    totalRoles: parseInt(roleCountRes.rows[0].count, 10),
    timestamp: new Date().toISOString(),
    currencyCode: currency.rows[0]?.currency_code ?? null,
    accounts, contacts, activeProjects, openEnquiries, openOpportunities, pipelineValue,
    pendingTasks, overdueTasks, quotationsAwaitingApproval, openComplaints,
    myOpenTasks, myOverdueTasks, dueTodayTasks, upcomingVisits,
    recentActivities, upcomingFollowUps
  };
}
