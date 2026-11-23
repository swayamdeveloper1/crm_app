import { PoolClient } from 'pg';
import { insertAudit } from '../audit/audit.repository';

export async function handoffEnquiryFollowUp(client: PoolClient, input: {
  enquiryId: string;
  opportunityId: string;
  accountId: string;
  title: string;
  assigneeId: string;
  teamId: string | null;
  dueAt: string | null;
  actorId: string;
}): Promise<'transferred' | 'created' | 'none'> {
  await client.query(
    `UPDATE notifications
     SET reminder_status = 'STOPPED', stop_reason = 'CLOSED', snooze_until = NULL
     WHERE entity_type = 'enquiry' AND entity_id = $1 AND reminder_status IN ('PENDING', 'SNOOZED')`,
    [input.enquiryId]
  );
  const open = await client.query<{ id: string; due_at: Date }>(
    `SELECT id, due_at FROM tasks
     WHERE enquiry_id = $1 AND source = 'ENQUIRY_FOLLOW_UP' AND status IN ('OPEN', 'IN_PROGRESS')
     ORDER BY due_at ASC, id ASC
     FOR UPDATE`,
    [input.enquiryId]
  );
  if (open.rows.length > 0) {
    const earliest = open.rows[0];
    for (const task of open.rows) {
      await client.query(
        `UPDATE tasks
         SET opportunity_id = $2, source = 'OPPORTUNITY_FOLLOW_UP', updated_by = $3, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [task.id, input.opportunityId, input.actorId]
      );
      await insertAudit({
        actorUserId: input.actorId,
        action: 'follow-up.transferred',
        entityType: 'opportunity',
        entityId: input.opportunityId,
        metadata: { taskId: task.id, enquiryId: input.enquiryId }
      }, client);
    }
    await client.query(
      `UPDATE opportunities
       SET next_follow_up_at = $2, next_action_waived_reason = NULL, updated_by = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [input.opportunityId, earliest.due_at, input.actorId]
    );
    return 'transferred';
  }
  if (!input.dueAt) return 'none';
  await syncFollowUp(client, {
    source: 'OPPORTUNITY_FOLLOW_UP',
    parentColumn: 'opportunity_id',
    parentId: input.opportunityId,
    accountId: input.accountId,
    title: input.title,
    assigneeId: input.assigneeId,
    teamId: input.teamId,
    dueAt: input.dueAt,
    actorId: input.actorId
  });
  return 'created';
}

export async function closeOpportunityFollowUps(client: PoolClient, opportunityId: string, actorId: string): Promise<string[]> {
  const open = await client.query<{ id: string; status: string }>(
    `SELECT id, status FROM tasks
     WHERE opportunity_id = $1 AND source = 'OPPORTUNITY_FOLLOW_UP' AND status IN ('OPEN', 'IN_PROGRESS')
     ORDER BY due_at ASC, id ASC
     FOR UPDATE`,
    [opportunityId]
  );
  const ids = open.rows.map((row) => row.id);
  if (ids.length > 0) {
    await client.query(
      `UPDATE tasks SET status = 'CANCELLED', updated_by = $2, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::uuid[])`,
      [ids, actorId]
    );
    await client.query(
      `UPDATE notifications
       SET reminder_status = 'STOPPED', stop_reason = 'CANCELLED', snooze_until = NULL
       WHERE entity_type = 'task' AND entity_id = ANY($1::uuid[]) AND reminder_status IN ('PENDING', 'SNOOZED')`,
      [ids]
    );
    for (const task of open.rows) {
      await client.query(
        `INSERT INTO task_events (task_id, from_status, to_status, actor_user_id) VALUES ($1,$2,'CANCELLED',$3)`,
        [task.id, task.status, actorId]
      );
      await insertAudit({
        actorUserId: actorId,
        action: 'task.cancelled',
        entityType: 'task',
        entityId: task.id,
        metadata: { source: 'OPPORTUNITY_FOLLOW_UP', reason: 'opportunity.closed' }
      }, client);
    }
  }
  await client.query(
    `UPDATE opportunities SET next_follow_up_at = NULL, updated_by = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [opportunityId, actorId]
  );
  await client.query(
    `UPDATE notifications
     SET reminder_status = 'STOPPED', stop_reason = 'CLOSED', snooze_until = NULL
     WHERE entity_type = 'opportunity' AND entity_id = $1 AND reminder_status IN ('PENDING', 'SNOOZED')`,
    [opportunityId]
  );
  return ids;
}

export async function syncFollowUp(client: PoolClient, input: {
  source: 'ENQUIRY_FOLLOW_UP' | 'OPPORTUNITY_FOLLOW_UP';
  parentColumn: 'enquiry_id' | 'opportunity_id';
  parentId: string;
  accountId: string;
  title: string;
  assigneeId: string;
  teamId: string | null;
  dueAt: string | null;
  actorId: string;
}): Promise<void> {
  const open = await client.query<{ id: string }>(
    `SELECT id FROM tasks WHERE ${input.parentColumn} = $1 AND source = $2 AND status IN ('OPEN', 'IN_PROGRESS')`,
    [input.parentId, input.source]
  );
  if (!input.dueAt) {
    if (open.rows[0]) {
      await client.query(`UPDATE tasks SET status = 'CANCELLED', updated_by = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [open.rows[0].id, input.actorId]);
    }
    return;
  }
  if (open.rows[0]) {
    await client.query(
      `UPDATE tasks SET title = $2, due_at = $3, reminder_at = $3, assignee_user_id = $4, team_id = $5, updated_by = $6, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [open.rows[0].id, `Follow up: ${input.title}`.slice(0, 200), input.dueAt, input.assigneeId, input.teamId, input.actorId]
    );
    await insertAudit({ actorUserId: input.actorId, action: 'follow-up.scheduled', entityType: input.source === 'ENQUIRY_FOLLOW_UP' ? 'enquiry' : 'opportunity', entityId: input.parentId, metadata: { taskId: open.rows[0].id } }, client);
    return;
  }
  const priority = await client.query<{ id: string }>(`SELECT id FROM task_priorities WHERE code = 'NORMAL' AND is_active = TRUE`);
  if (!priority.rows[0]) return;
  await client.query(
    `INSERT INTO tasks (title, priority_id, assignee_user_id, owner_user_id, team_id, due_at, reminder_at, account_id, ${input.parentColumn}, source, created_by, updated_by)
     VALUES ($1,$2,$3,$3,$4,$5,$5,$6,$7,$8,$9,$9)`,
    [`Follow up: ${input.title}`.slice(0, 200), priority.rows[0].id, input.assigneeId, input.teamId, input.dueAt, input.accountId, input.parentId, input.source, input.actorId]
  );
  await insertAudit({ actorUserId: input.actorId, action: 'follow-up.scheduled', entityType: input.source === 'ENQUIRY_FOLLOW_UP' ? 'enquiry' : 'opportunity', entityId: input.parentId, metadata: { source: input.source } }, client);
}
