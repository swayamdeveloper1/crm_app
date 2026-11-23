import { PoolClient } from 'pg';
import { query } from '../../config/database';
import { pageMeta, pageWindow } from '../../utils/pagination';

export type AuditEntry = {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
};

const SECRET_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'currentpassword',
  'newpassword',
  'token',
  'resettoken',
  'reset_token',
  'reset_token_hash',
  'authorization',
  'secret'
]);

export function auditMetadata(metadata: Record<string, unknown> = {}): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SECRET_KEYS.has(key.toLowerCase().replace(/[\s-]/g, ''))) continue;
    safe[key] = value;
  }
  return safe;
}

export async function insertAudit(entry: AuditEntry, client?: PoolClient): Promise<void> {
  const sql = `
    INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata, ip, user_agent)
    VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
  `;
  const params = [
    entry.actorUserId ?? null,
    entry.action,
    entry.entityType,
    entry.entityId ?? null,
    JSON.stringify(auditMetadata(entry.metadata)),
    entry.ip ?? null,
    entry.userAgent ?? null
  ];
  if (client) {
    await client.query(sql, params);
    return;
  }
  await query(sql, params);
}

const AUDIT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listAudit(filters: Record<string, string | undefined> = {}) {
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where: string[] = [];
  if (filters.entityId && AUDIT_UUID.test(filters.entityId)) {
    params.push(filters.entityId);
    where.push(`entity_id = $${params.length}`);
  }
  if (filters.entityType && /^[a-z0-9_]{1,40}$/i.test(filters.entityType)) {
    params.push(filters.entityType);
    where.push(`entity_type = $${params.length}`);
  }
  if (filters.action && /^[a-z0-9._]{1,80}$/i.test(filters.action)) {
    params.push(filters.action);
    where.push(`action = $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM audit_logs ${whereSql}`, params);
  const total = count.rows[0].n;
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query(
    `SELECT id, actor_user_id, action, entity_type, entity_id, metadata, ip, created_at
     FROM audit_logs
     ${whereSql}
     ORDER BY created_at DESC, id ASC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: result.rows, ...pageMeta(total, page, pageSize) };
}
