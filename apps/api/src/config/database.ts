import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import config from './environment';
import logger from '../utils/logger';

const pool = new Pool({
  connectionString: config.db.connectionString,
  max: config.db.maxPool,
  idleTimeoutMillis: config.db.idleTimeoutMillis,
  connectionTimeoutMillis: config.db.connectionTimeoutMillis
});

pool.on('error', (err) => {
  logger.error('Unexpected error on idle PostgreSQL client', err.message);
  if (config.runtime !== 'worker') {
    process.exit(1);
  }
});

async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

async function getClient(): Promise<PoolClient> {
  return pool.connect();
}

async function testConnection() {
  const res = await pool.query<{ current_time: Date }>('SELECT NOW() as current_time');
  return res.rows[0];
}

export { pool, query, getClient, testConnection };
