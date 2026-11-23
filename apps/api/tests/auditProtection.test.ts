import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from 'pg';
import './dbGuard';
import config from '../src/config/environment';

function localClient(): Client {
  const url = new URL(config.db.connectionString);
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '5433' || url.pathname !== '/crm_accept_phase1') {
    throw new Error('Refusing to use a database that is not local crm_accept_phase1');
  }
  return new Client({ connectionString: url.href });
}

test('stored team scopes match the restricted matrix', async () => {
  const client = localClient();
  await client.connect();
  try {
    const result = await client.query<{ role: string; scope: string }>(`
      SELECT r.code AS role, rp.scope
      FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE p.code = 'teams.view'
        AND r.is_system = TRUE
      ORDER BY r.code
    `);
    assert.deepEqual(result.rows, [
      { role: 'ADMIN', scope: 'ALL' },
      { role: 'SALES_EXECUTIVE', scope: 'OWN' },
      { role: 'SALES_MANAGER', scope: 'TEAM' },
      { role: 'SERVICE_EXECUTIVE', scope: 'OWN' }
    ]);
  } finally {
    await client.end();
  }
});

test('application database login cannot update or delete audit logs', async () => {
  const client = localClient();
  await client.connect();
  try {
    const triggers = await client.query<{ tgname: string }>(`
      SELECT tgname
      FROM pg_trigger
      WHERE tgrelid = 'audit_logs'::regclass
        AND NOT tgisinternal
        AND tgname IN ('audit_logs_reject_update_delete', 'audit_logs_reject_truncate')
    `);
    assert.equal(triggers.rows.length, 2);

    const inserted = await client.query<{ id: string }>(`
      INSERT INTO audit_logs (action, entity_type, metadata)
      VALUES ('audit.protection.check', 'audit_log', '{}'::jsonb)
      RETURNING id
    `);
    const id = inserted.rows[0].id;

    await client.query('BEGIN');
    try {
      await client.query('UPDATE audit_logs SET action = action WHERE id = $1', [id]);
      throw new Error('UPDATE was allowed');
    } catch (error) {
      await client.query('ROLLBACK');
      assert.match(error instanceof Error ? error.message : '', /cannot be updated or deleted/);
    }

    await client.query('BEGIN');
    try {
      await client.query('DELETE FROM audit_logs WHERE id = $1', [id]);
      throw new Error('DELETE was allowed');
    } catch (error) {
      await client.query('ROLLBACK');
      assert.match(error instanceof Error ? error.message : '', /cannot be updated or deleted/);
    }

    await client.query('BEGIN');
    try {
      await client.query('TRUNCATE audit_logs');
      throw new Error('TRUNCATE was allowed');
    } catch (error) {
      await client.query('ROLLBACK');
      assert.match(error instanceof Error ? error.message : '', /cannot be updated or deleted/);
    }

    const remaining = await client.query<{ action: string }>('SELECT action FROM audit_logs WHERE id = $1', [id]);
    assert.equal(remaining.rows[0].action, 'audit.protection.check');
    const history = await client.query<{ rows: number }>('SELECT count(*)::int AS rows FROM audit_logs');
    assert.ok(history.rows[0].rows > 1);
  } finally {
    await client.end();
  }
});
