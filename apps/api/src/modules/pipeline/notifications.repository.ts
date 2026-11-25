import { PoolClient } from 'pg';
import { query } from '../../config/database';
import { pageMeta } from '../../utils/pagination';
import { publishNotification, stageNotification } from './notificationHub';

export async function insertNotification(entry: {
  userId: string;
  kind: string;
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
  dedupeKey?: string;
  dueAt?: string | null;
  reminder?: boolean;
}, client?: PoolClient, quiet = false): Promise<boolean> {
  const run = (sql: string, params: unknown[]) => client ? client.query(sql, params) : query(sql, params);
  const template = await run(`SELECT title, body FROM notification_templates WHERE kind = $1 AND is_active = TRUE`, [entry.kind]);
  const stored = template.rows[0] as { title?: string; body?: string } | undefined;
  const title = stored?.title || entry.title;
  const body = stored?.body ? stored.body.replaceAll('{{body}}', entry.body) : entry.body;
  const sql = `INSERT INTO notifications (user_id, kind, title, body, entity_type, entity_id, dedupe_key, due_at, reminder_status)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (dedupe_key) DO NOTHING`;
  const result = await run(sql, [
    entry.userId, entry.kind, title, body, entry.entityType ?? null, entry.entityId ?? null, entry.dedupeKey ?? null,
    entry.dueAt ?? null, entry.reminder ? 'PENDING' : null
  ]);
  const inserted = result.rowCount === 1;
  if (inserted && !quiet) {
    if (client) stageNotification(client, entry.userId);
    else publishNotification(entry.userId);
  }
  return inserted;
}

export async function listNotifications(userId: string, page = 1, pageSize = 20) {
  const limit = Math.min(Math.max(Math.trunc(pageSize), 1), 100);
  const safePage = Math.max(Math.trunc(page), 1);
  const offset = (safePage - 1) * limit;
  const result = await query(
    `SELECT id, kind, title, body, entity_type, entity_id, read_at, created_at, due_at, snooze_until, reminder_status
     FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [userId, limit, offset]
  );
  const total = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1`, [userId]);
  return { items: result.rows, ...pageMeta(total.rows[0]?.n ?? 0, safePage, limit) };
}

export async function notificationSummary(userId: string) {
  const unread = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [userId]);
  const reminders = await query(
    `SELECT id, kind, title, body, entity_type, entity_id, due_at, created_at
     FROM notifications
     WHERE user_id = $1 AND read_at IS NULL AND acknowledged_at IS NULL
       AND reminder_status IN ('PENDING', 'SNOOZED')
       AND (snooze_until IS NULL OR snooze_until <= CURRENT_TIMESTAMP)
     ORDER BY due_at NULLS LAST, created_at
     LIMIT 10`,
    [userId]
  );
  const zone = await query<{ timezone: string }>(`SELECT timezone FROM organization_profile LIMIT 1`);
  return { unread: unread.rows[0]?.n ?? 0, timezone: zone.rows[0]?.timezone || 'UTC', reminders: reminders.rows };
}

export async function snoozeNotification(id: string, userId: string, until: Date): Promise<boolean> {
  const result = await query(
    `UPDATE notifications
     SET snooze_until = $3, reminder_status = 'SNOOZED', acknowledged_at = NULL
     WHERE id = $1 AND user_id = $2 AND read_at IS NULL AND reminder_status IN ('PENDING', 'SNOOZED')`,
    [id, userId, until.toISOString()]
  );
  return result.rowCount === 1;
}

export async function acknowledgeNotification(id: string, userId: string): Promise<boolean> {
  const result = await query(
    `UPDATE notifications SET acknowledged_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND user_id = $2 AND acknowledged_at IS NULL`,
    [id, userId]
  );
  return result.rowCount === 1;
}

export async function markNotificationRead(id: string, userId: string): Promise<boolean> {
  const result = await query(`UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE id = $1 AND user_id = $2`, [id, userId]);
  return result.rowCount === 1;
}

export async function markAllRead(userId: string): Promise<void> {
  await query(`UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND read_at IS NULL`, [userId]);
}
