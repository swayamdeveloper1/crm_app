import { PermissionScope } from '../../constants/access';
import { query } from '../../config/database';
import { pageMeta, pageWindow } from '../../utils/pagination';
import { PermissionGrant, bestScope } from '../access/accessControl';
import { getAccount } from './accounts.service';
import { scopeClause } from './accounts.repository';

type Actor = { id: string; teamId: string | null };

type Branch = { sql: string; params: unknown[] };

const AUDIT_ACTIONS: Record<string, string[]> = {
  enquiry: ['enquiry.created', 'enquiry.status_changed', 'enquiry.converted'],
  opportunity: ['opportunity.created', 'opportunity.stage_changed', 'opportunity.handoff'],
  quotation: ['quotation.submitted', 'quotation.approved', 'quotation.rejected', 'quotation.sent', 'quotation.responded', 'quotation.revised'],
  task: ['task.created', 'task.completed', 'task.cancelled'],
  complaint: ['complaint.created', 'complaint.status_changed']
};

const DETAIL_ROUTES: Record<string, string> = {
  account: '/dashboard/accounts/',
  enquiry: '/dashboard/enquiries/',
  opportunity: '/dashboard/opportunities/',
  quotation: '/dashboard/quotations/',
  task: '/dashboard/tasks/',
  visit: '/dashboard/visits/',
  complaint: '/dashboard/complaints/'
};

function readable(grants: PermissionGrant[], code: string): PermissionScope | null {
  const scope = bestScope(grants, code);
  if (!scope || scope === 'NONE') return null;
  return scope;
}

function auditBranch(kind: string, table: string, alias: 'e' | 'o' | 'q' | 'k' | 'c', scope: PermissionScope, actor: Actor, accountId: string, labelColumn: string): Branch {
  const params: unknown[] = [accountId];
  const clause = scopeClause(scope, actor, params, alias);
  params.push(AUDIT_ACTIONS[kind]);
  return {
    params,
    sql: `SELECT al.created_at AS occurred_at, al.id::text AS event_id, '${kind}' AS kind, (${labelColumn} || ' · ' || al.action) AS title, ${alias}.id::text AS source_id
      FROM audit_logs al
      JOIN ${table} ${alias} ON ${alias}.id = al.entity_id
      WHERE al.entity_type = '${kind}' AND ${alias}.account_id = $1 AND al.action = ANY($${params.length}::text[]) AND ${clause}`
  };
}

function recordBranch(kind: string, sql: string, params: unknown[]): Branch {
  return { sql, params };
}

function documentBranch(parentType: string, join: string, where: string, params: unknown[]): Branch {
  return {
    params,
    sql: `SELECT d.created_at AS occurred_at, d.id::text AS event_id, 'document' AS kind, d.original_filename AS title, d.id::text AS source_id
      FROM documents d
      ${join}
      WHERE d.deleted_at IS NULL AND d.parent_type = '${parentType}' AND ${where}`
  };
}

function branches(accountId: string, actor: Actor, grants: PermissionGrant[]): Branch[] {
  const items: Branch[] = [{
    params: [accountId],
    sql: `SELECT al.created_at AS occurred_at, al.id::text AS event_id, 'account' AS kind, al.action AS title, al.entity_id::text AS source_id
      FROM audit_logs al
      WHERE al.entity_type = 'account' AND al.entity_id = $1
        AND al.action IN ('account.created', 'account.status_changed', 'account.deactivated')`
  }];
  const enquiryScope = readable(grants, 'enquiries.read');
  if (enquiryScope) items.push(auditBranch('enquiry', 'enquiries', 'e', enquiryScope, actor, accountId, 'e.enquiry_no'));
  const opportunityScope = readable(grants, 'opportunities.read');
  if (opportunityScope) items.push(auditBranch('opportunity', 'opportunities', 'o', opportunityScope, actor, accountId, 'o.opportunity_no'));
  const quotationScope = readable(grants, 'quotations.read');
  if (quotationScope) items.push(auditBranch('quotation', 'quotations', 'q', quotationScope, actor, accountId, 'q.quotation_no'));
  const taskScope = readable(grants, 'tasks.read');
  if (taskScope) items.push(auditBranch('task', 'tasks', 'k', taskScope, actor, accountId, 'k.title'));
  const activityScope = readable(grants, 'activities.read');
  if (activityScope) {
    const params: unknown[] = [accountId];
    const clause = scopeClause(activityScope, actor, params, 'v');
    items.push(recordBranch('activity', `SELECT v.occurred_at AS occurred_at, v.id::text AS event_id, 'activity' AS kind, v.subject AS title, v.id::text AS source_id
      FROM activities v WHERE v.account_id = $1 AND ${clause}`, params));
  }
  const visitScope = readable(grants, 'visits.read');
  if (visitScope) {
    const params: unknown[] = [accountId];
    const clause = scopeClause(visitScope, actor, params, 's');
    items.push(recordBranch('visit', `SELECT COALESCE(s.checked_out_at, s.updated_at) AS occurred_at, s.id::text AS event_id, 'visit' AS kind, COALESCE(NULLIF(s.outcome, ''), s.visit_type) AS title, s.id::text AS source_id
      FROM visits s WHERE s.account_id = $1 AND s.status = 'COMPLETED' AND ${clause}`, params));
  }
  const complaintScope = readable(grants, 'complaints.read');
  if (complaintScope) items.push(auditBranch('complaint', 'complaints', 'c', complaintScope, actor, accountId, 'c.complaint_no'));

  items.push(documentBranch('ACCOUNT', '', 'd.parent_id = $1', [accountId]));
  const contactScope = readable(grants, 'contacts.read');
  if (contactScope) {
    const params: unknown[] = [accountId];
    const clause = scopeClause(contactScope, actor, params, 'a');
    items.push(documentBranch('CONTACT', 'JOIN contacts ct ON ct.id = d.parent_id JOIN accounts a ON a.id = ct.account_id', `ct.account_id = $1 AND ${clause}`, params));
  }
  const projectScope = readable(grants, 'projects.read');
  if (projectScope) {
    const params: unknown[] = [accountId];
    const projectClause = scopeClause(projectScope, actor, params, 'p');
    const accountClause = scopeClause(projectScope, actor, params, 'a');
    items.push(documentBranch('PROJECT', 'JOIN projects p ON p.id = d.parent_id JOIN accounts a ON a.id = p.account_id', `p.account_id = $1 AND ${projectClause} AND ${accountClause}`, params));
  }
  if (opportunityScope) {
    const params: unknown[] = [accountId];
    const clause = scopeClause(opportunityScope, actor, params, 'o');
    items.push(documentBranch('OPPORTUNITY', 'JOIN opportunities o ON o.id = d.parent_id', `o.account_id = $1 AND ${clause}`, params));
  }
  if (quotationScope) {
    const params: unknown[] = [accountId];
    const clause = scopeClause(quotationScope, actor, params, 'q');
    items.push(documentBranch('QUOTATION', 'JOIN quotations q ON q.id = d.parent_id', `q.account_id = $1 AND ${clause}`, params));
  }
  if (complaintScope) {
    const params: unknown[] = [accountId];
    const clause = scopeClause(complaintScope, actor, params, 'c');
    items.push(documentBranch('COMPLAINT', 'JOIN complaints c ON c.id = d.parent_id', `c.account_id = $1 AND ${clause}`, params));
  }
  return items;
}

function unionSql(items: Branch[]) {
  const params: unknown[] = [];
  const parts = items.map((branch) => branch.sql.replace(/\$(\d+)/g, (_match, index) => {
    params.push(branch.params[Number(index) - 1]);
    return `$${params.length}`;
  }));
  return { sql: parts.join(' UNION ALL '), params };
}

async function scopedCount(table: string, alias: 'e' | 'o' | 'k' | 'c' | 'q', scope: PermissionScope, actor: Actor, accountId: string, extra = ''): Promise<number> {
  const params: unknown[] = [accountId];
  const clause = scopeClause(scope, actor, params, alias);
  const result = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table} ${alias} WHERE ${alias}.account_id = $1 AND ${clause} ${extra}`, params);
  return result.rows[0].n;
}

export async function accountSummary(id: string, accountScope: PermissionScope, actor: Actor, grants: PermissionGrant[]) {
  await getAccount(id, accountScope, actor);
  const counts: Record<string, number> = {};
  const enquiryScope = readable(grants, 'enquiries.read');
  if (enquiryScope) counts.openEnquiries = await scopedCount('enquiries', 'e', enquiryScope, actor, id, `AND e.status IN ('NEW','ASSIGNED','CONTACTED','QUALIFIED')`);
  const opportunityScope = readable(grants, 'opportunities.read');
  if (opportunityScope) counts.openOpportunities = await scopedCount('opportunities', 'o', opportunityScope, actor, id, `AND o.status = 'OPEN'`);
  const taskScope = readable(grants, 'tasks.read');
  if (taskScope) counts.openTasks = await scopedCount('tasks', 'k', taskScope, actor, id, `AND k.status IN ('OPEN','IN_PROGRESS')`);
  const complaintScope = readable(grants, 'complaints.read');
  if (complaintScope) counts.openComplaints = await scopedCount('complaints', 'c', complaintScope, actor, id, `AND c.status <> 'CLOSED'`);
  const quotationScope = readable(grants, 'quotations.read');
  if (quotationScope) counts.quotations = await scopedCount('quotations', 'q', quotationScope, actor, id);
  let latestActivityAt: string | null | undefined;
  const activityScope = readable(grants, 'activities.read');
  const visitScope = readable(grants, 'visits.read');
  if (activityScope || visitScope) {
    const parts: Branch[] = [];
    if (activityScope) {
      const params: unknown[] = [id];
      const clause = scopeClause(activityScope, actor, params, 'v');
      parts.push({ sql: `SELECT v.occurred_at AS occurred_at FROM activities v WHERE v.account_id = $1 AND ${clause}`, params });
    }
    if (visitScope) {
      const params: unknown[] = [id];
      const clause = scopeClause(visitScope, actor, params, 's');
      parts.push({ sql: `SELECT COALESCE(s.checked_out_at, s.updated_at) AS occurred_at FROM visits s WHERE s.account_id = $1 AND s.status = 'COMPLETED' AND ${clause}`, params });
    }
    const combined = unionSql(parts);
    const latest = await query<{ occurred_at: Date | null }>(`SELECT MAX(occurred_at) AS occurred_at FROM (${combined.sql}) events`, combined.params);
    latestActivityAt = latest.rows[0].occurred_at ? new Date(latest.rows[0].occurred_at).toISOString() : null;
  }
  return { counts, ...(latestActivityAt !== undefined ? { latestActivityAt } : {}) };
}

export async function accountTimeline(id: string, accountScope: PermissionScope, actor: Actor, grants: PermissionGrant[], filters: Record<string, string | undefined>) {
  await getAccount(id, accountScope, actor);
  const { page, pageSize } = pageWindow(filters);
  const items = branches(id, actor, grants);
  const combined = unionSql(items);
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM (${combined.sql}) events`, combined.params);
  const total = count.rows[0].n;
  const params = [...combined.params, pageSize, (page - 1) * pageSize];
  const rows = await query<{ occurred_at: Date; event_id: string; kind: string; title: string; source_id: string }>(
    `SELECT occurred_at, event_id, kind, title, source_id FROM (${combined.sql}) events
     ORDER BY occurred_at DESC, event_id ASC
     LIMIT $${combined.params.length + 1} OFFSET $${combined.params.length + 2}`,
    params
  );
  return {
    items: rows.rows.map((row) => ({
      occurredAt: new Date(row.occurred_at).toISOString(),
      eventId: row.event_id,
      kind: row.kind,
      title: row.title,
      sourceId: row.source_id,
      href: DETAIL_ROUTES[row.kind] ? `${DETAIL_ROUTES[row.kind]}${row.source_id}` : null
    })),
    ...pageMeta(total, page, pageSize)
  };
}
