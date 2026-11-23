import bcrypt from 'bcryptjs';
import { pool } from '../config/database';
import logger from '../utils/logger';

function assertPassword(password: string): void {
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD must be at least 8 characters and include a letter and a number');
  }
}

export async function bootstrapAdmin(): Promise<void> {
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';
  const name = (process.env.BOOTSTRAP_ADMIN_NAME || 'Administrator').trim() || 'Administrator';
  if (!email && !password) {
    logger.info('No bootstrap admin configured. Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD to create the first sign-in.');
    return;
  }
  if (!email || !password) {
    throw new Error('Set both BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD, or leave both empty');
  }
  assertPassword(password);

  const existing = await pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rowCount) {
    logger.info(`Bootstrap admin already exists for ${email}`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const created = await pool.query<{ id: string }>(
    `INSERT INTO users (full_name, email, login_name, password_hash, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     RETURNING id`,
    [name, email, email, passwordHash]
  );
  const assigned = await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'ADMIN'
     RETURNING role_id`,
    [created.rows[0].id]
  );
  if (!assigned.rowCount) {
    throw new Error('Bootstrap admin was created, but the ADMIN role is missing');
  }
  logger.info(`Bootstrap admin created for ${email}`);
}
