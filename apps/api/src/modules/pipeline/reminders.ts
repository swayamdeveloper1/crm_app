import { PoolClient } from 'pg';
import { getClient } from '../../config/database';
import { insertNotification } from './notifications.repository';
import { publishNotification } from './notificationHub';

const OPEN_ENQUIRY = `('NEW','ASSIGNED','CONTACTED','QUALIFIED')`;
const LOCK = 84215045;

type DueRow = { id: string; user_id: string; title: string; due_at: Date; account_name: string | null; project_name: string | null; epoch: string };

export function snoozeUntil(choice: '10m' | '30m' | '1h' | 'tomorrow', now: Date, timeZone: string): Date {
  if (choice === '10m') return new Date(now.getTime() + 10 * 60 * 1000);
  if (choice === '30m') return new Date(now.getTime() + 30 * 60 * 1000);
  if (choice === '1h') return new Date(now.getTime() + 60 * 60 * 1000);
  const local = zonedParts(now, timeZone);
  const next = addDays(local.year, local.month, local.day, 1);
  return zonedTimeToUtc(next.year, next.month, next.day, 9, 0, timeZone);
}

export async function dispatchDueReminders(): Promise<void> {
  const client = await getClient();
  const recipients = new Set<string>();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
    await stopInactive(client);
    await remindTasks(client, recipients);
    await remindEnquiries(client, recipients);
    await remindOpportunities(client, recipients);
    await scanComplaintSla(client, recipients);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  for (const userId of recipients) publishNotification(userId);
}

const RESOLUTION_DEADLINE = `c.created_at + make_interval(hours => p.resolution_hours) + make_interval(secs => c.sla_paused_seconds + CASE WHEN c.status = 'WAITING' AND c.waiting_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - c.waiting_started_at))))::int ELSE 0 END)`;
const RESPONSE_DEADLINE = `c.created_at + make_interval(hours => p.response_hours)`;

async function scanComplaintSla(client: PoolClient, recipients: Set<string>): Promise<void> {
  const due = await client.query<{ id: string; complaint_no: string; assignee_user_id: string; manager_user_id: string | null; kind: string }>(
    `SELECT c.id, c.complaint_no, c.assignee_user_id, m.id AS manager_user_id, candidate.kind
     FROM complaints c
     JOIN complaint_priorities p ON p.id = c.priority_id
     LEFT JOIN teams t ON t.id = c.team_id
     LEFT JOIN users m ON m.id = t.manager_user_id AND m.is_active = TRUE
     JOIN LATERAL (VALUES
       ('response_warning', c.first_response_at IS NULL AND c.status IN ('NEW', 'ASSIGNED') AND CURRENT_TIMESTAMP >= ${RESPONSE_DEADLINE} - INTERVAL '1 hour' AND CURRENT_TIMESTAMP < ${RESPONSE_DEADLINE}),
       ('response_breach', c.first_response_at IS NULL AND c.status IN ('NEW', 'ASSIGNED') AND CURRENT_TIMESTAMP >= ${RESPONSE_DEADLINE}),
       ('resolution_warning', c.first_resolved_at IS NULL AND c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED') AND CURRENT_TIMESTAMP >= ${RESOLUTION_DEADLINE} - INTERVAL '4 hours' AND CURRENT_TIMESTAMP < ${RESOLUTION_DEADLINE}),
       ('resolution_breach', c.first_resolved_at IS NULL AND c.status NOT IN ('RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED') AND CURRENT_TIMESTAMP >= ${RESOLUTION_DEADLINE})
     ) AS candidate(kind, due) ON candidate.due
     WHERE NOT EXISTS (SELECT 1 FROM complaint_sla_notices n WHERE n.complaint_id = c.id AND n.kind = candidate.kind)`
  );
  for (const row of due.rows) {
    const claimed = await client.query(`INSERT INTO complaint_sla_notices (complaint_id, kind) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING complaint_id`, [row.id, row.kind]);
    if (claimed.rowCount !== 1) continue;
    const users = [...new Set([row.assignee_user_id, row.manager_user_id].filter((id): id is string => Boolean(id)))];
    const label = row.kind === 'response_warning' ? 'Response is due within an hour' : row.kind === 'response_breach' ? 'Response SLA has been breached' : row.kind === 'resolution_warning' ? 'Resolution is due within four hours' : 'Resolution SLA has been breached';
    for (const userId of users) {
      const inserted = await insertNotification({
        userId, kind: `complaint.sla.${row.kind}`, title: label, body: `${row.complaint_no}: ${label}.`,
        entityType: 'complaint', entityId: row.id, dedupeKey: `complaint.sla.${row.kind}:${row.id}:${userId}`
      }, client, true);
      if (inserted) recipients.add(userId);
    }
  }
}

async function stopInactive(client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', stop_reason = 'INACTIVE', snooze_until = NULL
     FROM users u
     WHERE n.user_id = u.id AND u.is_active = FALSE AND n.reminder_status IN ('PENDING', 'SNOOZED')`
  );
}

async function remindTasks(client: PoolClient, recipients: Set<string>): Promise<void> {
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', stop_reason = 'REASSIGNED', snooze_until = NULL, dedupe_key = NULL
     FROM tasks t
     WHERE n.entity_type = 'task' AND n.entity_id = t.id
       AND n.reminder_status IN ('PENDING', 'SNOOZED')
       AND n.user_id <> t.assignee_user_id`
  );
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', snooze_until = NULL,
         stop_reason = CASE t.status WHEN 'CANCELLED' THEN 'CANCELLED' ELSE 'COMPLETED' END
     FROM tasks t
     WHERE n.entity_type = 'task' AND n.entity_id = t.id
       AND n.reminder_status IN ('PENDING', 'SNOOZED')
       AND t.status IN ('COMPLETED', 'CANCELLED')`
  );
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', stop_reason = 'SUPERSEDED', snooze_until = NULL
     FROM tasks t
     WHERE n.entity_type = 'task' AND n.kind = 'task.due' AND n.entity_id = t.id
       AND n.reminder_status IN ('PENDING', 'SNOOZED')
       AND t.status IN ('OPEN', 'IN_PROGRESS')
       AND t.due_at <= CURRENT_TIMESTAMP`
  );
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', stop_reason = 'INACTIVE', snooze_until = NULL
     FROM tasks t
     JOIN accounts a ON a.id = t.account_id
     WHERE n.entity_type = 'task' AND n.entity_id = t.id
       AND n.reminder_status IN ('PENDING', 'SNOOZED')
       AND a.is_active = FALSE`
  );
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', stop_reason = 'RESCHEDULED', snooze_until = NULL
     FROM tasks t
     WHERE n.entity_type = 'task' AND n.entity_id = t.id
       AND n.reminder_status IN ('PENDING', 'SNOOZED')
       AND t.status IN ('OPEN', 'IN_PROGRESS')
       AND n.dedupe_key IS DISTINCT FROM (
         CASE WHEN t.due_at <= CURRENT_TIMESTAMP
           THEN 'task.overdue:' || t.id::text || ':' || floor(extract(epoch FROM t.due_at))::text
           ELSE 'task.due:' || t.id::text || ':' || floor(extract(epoch FROM t.due_at))::text
         END
       )`
  );
  const due = await client.query<DueRow>(
    `SELECT t.id, t.assignee_user_id AS user_id, t.title, t.due_at, a.display_name AS account_name, p.name AS project_name, floor(extract(epoch FROM t.due_at))::text AS epoch
     FROM tasks t
     JOIN users u ON u.id = t.assignee_user_id AND u.is_active = TRUE
     JOIN accounts a ON a.id = t.account_id AND a.is_active = TRUE
     LEFT JOIN projects p ON p.id = t.project_id
     WHERE t.status IN ('OPEN', 'IN_PROGRESS') AND t.due_at <= CURRENT_TIMESTAMP + INTERVAL '1 day'`
  );
  for (const row of due.rows) {
    const overdue = new Date(row.due_at).getTime() <= Date.now();
    const inserted = await insertNotification({
      userId: row.user_id,
      kind: overdue ? 'task.overdue' : 'task.due',
      title: overdue ? 'Overdue task' : 'Task due soon',
      body: detail(row.account_name, row.project_name, row.title),
      entityType: 'task',
      entityId: row.id,
      dedupeKey: `${overdue ? 'task.overdue' : 'task.due'}:${row.id}:${row.epoch}`,
      dueAt: new Date(row.due_at).toISOString(),
      reminder: true
    }, client, true);
    if (inserted) recipients.add(row.user_id);
  }
}

async function remindEnquiries(client: PoolClient, recipients: Set<string>): Promise<void> {
  await stopFollowUps(client, 'enquiry', 'enquiries', OPEN_ENQUIRY, 'enquiry_id', 'ENQUIRY_FOLLOW_UP');
  const due = await client.query<DueRow>(
    `SELECT e.id, e.owner_user_id AS user_id, e.title, e.next_follow_up_at AS due_at, a.display_name AS account_name, p.name AS project_name, floor(extract(epoch FROM e.next_follow_up_at))::text AS epoch
     FROM enquiries e
     JOIN users u ON u.id = e.owner_user_id AND u.is_active = TRUE
     JOIN accounts a ON a.id = e.account_id AND a.is_active = TRUE
     LEFT JOIN projects p ON p.id = e.project_id
     WHERE e.status IN ${OPEN_ENQUIRY}
       AND e.next_follow_up_at IS NOT NULL
       AND e.next_action_waived_reason IS NULL
       AND e.next_follow_up_at <= CURRENT_TIMESTAMP + INTERVAL '1 day'
       AND NOT EXISTS (
         SELECT 1 FROM tasks t
         WHERE t.enquiry_id = e.id AND t.source = 'ENQUIRY_FOLLOW_UP' AND t.status IN ('OPEN', 'IN_PROGRESS')
       )`
  );
  for (const row of due.rows) await writeFollowUp(client, recipients, row, 'enquiry');
}

async function remindOpportunities(client: PoolClient, recipients: Set<string>): Promise<void> {
  await stopFollowUps(client, 'opportunity', 'opportunities', `('OPEN')`, 'opportunity_id', 'OPPORTUNITY_FOLLOW_UP');
  const due = await client.query<DueRow>(
    `SELECT o.id, o.owner_user_id AS user_id, o.title, o.next_follow_up_at AS due_at, a.display_name AS account_name, p.name AS project_name, floor(extract(epoch FROM o.next_follow_up_at))::text AS epoch
     FROM opportunities o
     JOIN users u ON u.id = o.owner_user_id AND u.is_active = TRUE
     JOIN accounts a ON a.id = o.account_id AND a.is_active = TRUE
     LEFT JOIN projects p ON p.id = o.project_id
     WHERE o.status = 'OPEN'
       AND o.next_follow_up_at IS NOT NULL
       AND o.next_action_waived_reason IS NULL
       AND o.next_follow_up_at <= CURRENT_TIMESTAMP + INTERVAL '1 day'
       AND NOT EXISTS (
         SELECT 1 FROM tasks t
         WHERE t.opportunity_id = o.id AND t.source = 'OPPORTUNITY_FOLLOW_UP' AND t.status IN ('OPEN', 'IN_PROGRESS')
       )`
  );
  for (const row of due.rows) await writeFollowUp(client, recipients, row, 'opportunity');
}

async function stopInactiveAccounts(client: PoolClient, entity: string, table: string): Promise<void> {
  const alias = table.slice(0, 1);
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', stop_reason = 'INACTIVE', snooze_until = NULL
     FROM ${table} ${alias}
     JOIN accounts a ON a.id = ${alias}.account_id
     WHERE n.entity_type = '${entity}' AND n.entity_id = ${alias}.id
       AND n.reminder_status IN ('PENDING', 'SNOOZED')
       AND a.is_active = FALSE`
  );
}

async function stopFollowUps(client: PoolClient, entity: string, table: string, openList: string, taskColumn: string, source: string): Promise<void> {
  await stopInactiveAccounts(client, entity, table);
  const alias = table.slice(0, 1);
  await client.query(
    `UPDATE notifications n
     SET reminder_status = 'STOPPED', snooze_until = NULL,
         stop_reason = CASE
           WHEN ${alias}.status NOT IN ${openList} THEN 'CLOSED'
           WHEN ${alias}.next_follow_up_at IS NULL OR ${alias}.next_action_waived_reason IS NOT NULL THEN 'WAIVED'
           WHEN EXISTS (
             SELECT 1 FROM tasks t
             WHERE t.${taskColumn} = ${alias}.id AND t.source = '${source}' AND t.status IN ('OPEN', 'IN_PROGRESS')
           ) THEN 'TASK'
           ELSE 'RESCHEDULED'
         END
     FROM ${table} ${alias}
     WHERE n.entity_type = '${entity}' AND n.entity_id = ${alias}.id
       AND n.reminder_status IN ('PENDING', 'SNOOZED')
       AND (
         ${alias}.status NOT IN ${openList}
         OR ${alias}.next_follow_up_at IS NULL
         OR ${alias}.next_action_waived_reason IS NOT NULL
         OR EXISTS (
           SELECT 1 FROM tasks t
           WHERE t.${taskColumn} = ${alias}.id AND t.source = '${source}' AND t.status IN ('OPEN', 'IN_PROGRESS')
         )
         OR n.dedupe_key IS DISTINCT FROM (
           CASE WHEN ${alias}.next_follow_up_at <= CURRENT_TIMESTAMP
             THEN '${entity}.overdue:' || ${alias}.id::text || ':' || floor(extract(epoch FROM ${alias}.next_follow_up_at))::text
             ELSE '${entity}.due:' || ${alias}.id::text || ':' || floor(extract(epoch FROM ${alias}.next_follow_up_at))::text
           END
         )
       )`
  );
}

async function writeFollowUp(client: PoolClient, recipients: Set<string>, row: DueRow, entity: 'enquiry' | 'opportunity'): Promise<void> {
  const overdue = new Date(row.due_at).getTime() <= Date.now();
  const label = entity === 'enquiry' ? 'Enquiry follow-up' : 'Opportunity follow-up';
  const inserted = await insertNotification({
    userId: row.user_id,
    kind: `${entity}.${overdue ? 'overdue' : 'due'}`,
    title: overdue ? `${label} overdue` : `${label} due soon`,
    body: detail(row.account_name, row.project_name, row.title),
    entityType: entity,
    entityId: row.id,
    dedupeKey: `${entity}.${overdue ? 'overdue' : 'due'}:${row.id}:${row.epoch}`,
    dueAt: new Date(row.due_at).toISOString(),
    reminder: true
  }, client, true);
  if (inserted) recipients.add(row.user_id);
}

function detail(account: string | null, project: string | null, title: string): string {
  return [account, project, title].filter((part) => part && part.trim()).join(' · ');
}

function zonedParts(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read('year'), month: read('month'), day: read('day') };
}

function addDays(year: number, month: number, day: number, days: number): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute);
  const offset = zoneOffset(new Date(utcGuess), timeZone);
  const corrected = utcGuess - offset;
  const second = zoneOffset(new Date(corrected), timeZone);
  return new Date(utcGuess - second);
}

function zoneOffset(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second'));
  return asUtc - date.getTime();
}
