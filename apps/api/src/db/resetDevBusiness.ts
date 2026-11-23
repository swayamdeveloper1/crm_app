import path from 'path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { assertBackupFile, assertConnectedCrmDev, assertLocalCrmDevUrl } from './devDatabaseGuard';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const DELETE_ORDER = [
  'product_interests',
  'competitor_observations',
  'documents',
  'notifications',
  'complaint_sla_notices',
  'complaint_events',
  'task_events',
  'tasks',
  'visits',
  'activities',
  'complaints',
  'quotation_decisions',
  'quotation_lines'
];

function backupArgument(): string {
  const index = process.argv.indexOf('--backup');
  const file = index >= 0 ? process.argv[index + 1] : '';
  if (!file) throw new Error('Refused. Pass --backup with the verified crm_dev dump path.');
  return path.resolve(file);
}

async function fingerprint(client: Client) {
  const roles = await client.query<{ signature: string }>(`
    SELECT md5(string_agg(row_signature, E'\n' ORDER BY row_signature)) AS signature
    FROM (
      SELECT r.id::text || '|' || r.code || '|' || r.name || '|' || r.is_system::text || '|' || r.is_active::text
        || '|' || COALESCE(r.description, '') || '|' || COALESCE(string_agg(p.code || ':' || rp.scope, ',' ORDER BY p.code), '') AS row_signature
      FROM roles r
      LEFT JOIN role_permissions rp ON rp.role_id = r.id
      LEFT JOIN permissions p ON p.id = rp.permission_id
      GROUP BY r.id
    ) signed
  `);
  const users = await client.query<{ users: number; assignments: number; signature: string }>(`
    SELECT
      (SELECT COUNT(*)::int FROM users) AS users,
      (SELECT COUNT(*)::int FROM user_roles) AS assignments,
      md5(string_agg(
        u.id::text || '|' || u.email || '|' || u.is_active::text || '|' || u.password_hash || '|' || COALESCE(u.team_id::text, '')
        || '|' || COALESCE((SELECT string_agg(ur.role_id::text, ',' ORDER BY ur.role_id) FROM user_roles ur WHERE ur.user_id = u.id), ''),
        E'\n' ORDER BY u.id
      )) AS signature
    FROM users u
  `);
  const teams = await client.query<{ teams: number; members: number }>(
    `SELECT (SELECT COUNT(*)::int FROM teams) AS teams, (SELECT COUNT(*)::int FROM team_members) AS members`
  );
  const migrations = await client.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id');
  const roleRows = await client.query<{ id: string; code: string; name: string; is_system: boolean; is_active: boolean }>(
    'SELECT id, code, name, is_system, is_active FROM roles ORDER BY code'
  );
  return {
    roles: roles.rows[0].signature,
    users: users.rows[0],
    teams: teams.rows[0],
    migrations: migrations.rows.map((row) => row.id),
    roleRows: roleRows.rows
  };
}

async function reset(): Promise<void> {
  const backup = backupArgument();
  assertBackupFile(backup);
  const url = assertLocalCrmDevUrl();
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await assertConnectedCrmDev(client);
    const before = await fingerprint(client);
    await client.query('BEGIN');
    const deleted: Record<string, number> = {};
    for (const table of DELETE_ORDER) {
      const result = await client.query(`DELETE FROM ${table}`);
      deleted[table] = result.rowCount ?? 0;
    }
    await client.query('UPDATE quotations SET previous_quotation_id = NULL');
    deleted.quotations = (await client.query('DELETE FROM quotations')).rowCount ?? 0;
    deleted.opportunity_stage_events = (await client.query('DELETE FROM opportunity_stage_events')).rowCount ?? 0;
    await client.query('UPDATE enquiries SET opportunity_id = NULL');
    await client.query('UPDATE opportunities SET enquiry_id = NULL');
    deleted.opportunities = (await client.query('DELETE FROM opportunities')).rowCount ?? 0;
    deleted.enquiries = (await client.query('DELETE FROM enquiries')).rowCount ?? 0;
    deleted.account_channels = (await client.query('DELETE FROM account_channels')).rowCount ?? 0;
    deleted.projects = (await client.query('DELETE FROM projects')).rowCount ?? 0;
    deleted.contacts = (await client.query('DELETE FROM contacts')).rowCount ?? 0;
    deleted.accounts = (await client.query('DELETE FROM accounts')).rowCount ?? 0;

    const admin = await client.query<{ id: string }>(`SELECT id FROM users WHERE email = 'admin@swayam.com'`);
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, metadata)
       VALUES ($1, 'business.reset', 'database', $2::jsonb)`,
      [admin.rows[0]?.id ?? null, JSON.stringify({ database: 'crm_dev', deleted })]
    );

    const after = await fingerprint(client);
    if (before.roles !== after.roles) throw new Error('Refused to commit. Role or permission rows changed.');
    if (before.users.signature !== after.users.signature || before.users.users !== after.users.users) {
      throw new Error('Refused to commit. User accounts or role assignments changed.');
    }
    if (before.teams.teams !== after.teams.teams || before.teams.members !== after.teams.members) {
      throw new Error('Refused to commit. Teams or memberships changed.');
    }
    if (JSON.stringify(before.migrations) !== JSON.stringify(after.migrations)) {
      throw new Error('Refused to commit. Migration history changed.');
    }
    const remaining = await client.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM accounts');
    if (remaining.rows[0].n !== 0) throw new Error('Refused to commit. Accounts were not cleared.');
    await client.query('COMMIT');
    console.log(JSON.stringify({
      database: 'crm_dev',
      backup,
      roles: before.roleRows,
      users: before.users.users,
      roleAssignments: before.users.assignments,
      migrations: before.migrations.length,
      deleted
    }));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  reset().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Reset failed.');
    process.exit(1);
  });
}
