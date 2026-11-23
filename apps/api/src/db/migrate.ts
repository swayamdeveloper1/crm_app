import fs from 'fs';
import path from 'path';
import { pool } from '../config/database';
import logger from '../utils/logger';

export function migrationsDirectory(): string {
  return path.resolve(__dirname, '../../migrations');
}

export function listMigrationIds(directory = migrationsDirectory()): string[] {
  return fs.readdirSync(directory)
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

export async function runMigrations(): Promise<string[]> {
  const applied: string[] = [];
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const existing = await client.query<{ id: string }>('SELECT id FROM schema_migrations');
    const seen = new Set(existing.rows.map((row) => row.id));
    const directory = migrationsDirectory();

    for (const file of listMigrationIds(directory)) {
      if (seen.has(file)) continue;
      const sql = fs.readFileSync(path.join(directory, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
        logger.info(`Applied migration ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    client.release();
  }
  return applied;
}
