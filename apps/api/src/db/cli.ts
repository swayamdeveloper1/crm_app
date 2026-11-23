import { pool } from '../config/database';
import logger from '../utils/logger';
import { runMigrations } from './migrate';

runMigrations()
  .then(async (applied) => {
    logger.info(applied.length ? `Migrations applied: ${applied.join(', ')}` : 'No pending migrations');
    await pool.end();
  })
  .catch(async (err: unknown) => {
    logger.error('Migration failed', err instanceof Error ? err.message : 'unknown');
    await pool.end();
    process.exit(1);
  });
