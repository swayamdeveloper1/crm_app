import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { assertSeedEnvironment } from './seedGuard';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const EXPECTED = [
  { email: 'admin@swayam.com', role: 'ADMIN' },
  { email: 'manager@swayam.com', role: 'SALES_MANAGER' },
  { email: 'sales1@swayam.com', role: 'SALES_EXECUTIVE' },
  { email: 'engineer@swayam.com', role: 'SERVICE_EXECUTIVE' }
] as const;

type DevAccount = {
  email: string;
  password: string;
  name: string;
  role: string;
};

function loadAccounts(): DevAccount[] {
  const file = path.resolve(__dirname, '../../.dev-credentials.json');
  if (!fs.existsSync(file)) {
    throw new Error('Development credentials file is missing. Seed refused to invent passwords.');
  }
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { accounts?: DevAccount[] };
  const accounts = (parsed.accounts ?? []).map((account) => ({
    ...account,
    email: account.email.trim().toLowerCase()
  }));
  const emails = accounts.map((account) => account.email).sort();
  const expected = EXPECTED.map((account) => account.email).sort();
  if (JSON.stringify(emails) !== JSON.stringify(expected)) {
    throw new Error('Development credentials must contain exactly the four CRM development accounts.');
  }
  for (const account of accounts) {
    const role = EXPECTED.find((item) => item.email === account.email)?.role;
    if (account.role !== role || !account.password || account.password.length < 8 || !account.name) {
      throw new Error('A development account is missing its approved role, name, or password.');
    }
  }
  return accounts;
}

async function seed(): Promise<void> {
  assertSeedEnvironment(process.env.NODE_ENV);
  const accounts = loadAccounts();
  const connectionString = process.env.DATABASE_URL
    || 'postgresql://postgres:postgres@localhost:5433/crm_dev';
  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const ids = new Map<string, string>();
    for (const account of accounts) {
      const passwordHash = await bcrypt.hash(account.password, 10);
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (full_name, email, login_name, password_hash, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (email) DO UPDATE
         SET full_name = EXCLUDED.full_name,
             password_hash = EXCLUDED.password_hash,
             is_active = TRUE,
             updated_at = CURRENT_TIMESTAMP
         RETURNING id`,
        [account.name, account.email, account.email.split('@')[0], passwordHash]
      );
      const userId = user.rows[0].id;
      ids.set(account.role, userId);
      await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1, id FROM roles WHERE code = $2`,
        [userId, account.role]
      );
    }

    const managerId = ids.get('SALES_MANAGER');
    const executiveId = ids.get('SALES_EXECUTIVE');
    const team = await client.query<{ id: string }>(
      `INSERT INTO teams (name, manager_user_id)
       VALUES ('Development Sales', $1)
       ON CONFLICT (name) DO UPDATE
       SET manager_user_id = EXCLUDED.manager_user_id,
           is_active = TRUE,
           updated_at = CURRENT_TIMESTAMP
       RETURNING id`,
      [managerId]
    );
    const teamId = team.rows[0].id;
    for (const userId of [managerId, executiveId]) {
      await client.query(
        `INSERT INTO team_members (team_id, user_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET team_id = EXCLUDED.team_id`,
        [teamId, userId]
      );
      await client.query(
        'UPDATE users SET team_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
        [userId, teamId]
      );
    }
    await client.query(
      'UPDATE users SET manager_user_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
      [executiveId, managerId]
    );

    await client.query('COMMIT');
    console.log('Development seed completed for the four local CRM accounts. Passwords stay in the gitignored credentials file.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Seed failed');
  process.exit(1);
});
