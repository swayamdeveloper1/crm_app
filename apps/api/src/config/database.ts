import { AsyncLocalStorage } from 'node:async_hooks';
import { Client, Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import config from './environment';
import logger from '../utils/logger';

type RequestClient = PoolClient;

const requestDb = new AsyncLocalStorage<RequestClient>();

function workerRuntime(): boolean {
  return (process.env.RUNTIME || config.runtime) === 'worker';
}

function createNodePool(): Pool {
  const created = new Pool({
    connectionString: config.db.connectionString,
    options: '-c search_path=public',
    max: config.db.maxPool,
    idleTimeoutMillis: config.db.idleTimeoutMillis,
    connectionTimeoutMillis: config.db.connectionTimeoutMillis
  });
  created.on('error', (err) => {
    logger.error('Unexpected error on idle PostgreSQL client', err.message);
    if (!workerRuntime()) process.exit(1);
  });
  return created;
}

const pool: Pool = workerRuntime() ? (null as unknown as Pool) : createNodePool();

type WorkerDbClient = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  release: (err?: Error | boolean) => void;
  end: () => Promise<void>;
};

async function openHyperdriveClient(): Promise<WorkerDbClient> {
  const client = new Client({ connectionString: process.env.DATABASE_URL || config.db.connectionString });
  await client.connect();
  await client.query('SET search_path TO public');
  const requestClient = client as unknown as WorkerDbClient;
  requestClient.release = () => undefined;
  return requestClient;
}

let openWorkerClient = openHyperdriveClient;

export function setWorkerDbConnector(factory: (() => Promise<WorkerDbClient>) | null): void {
  openWorkerClient = factory ?? openHyperdriveClient;
}

export async function withRequestDb<T>(fn: () => Promise<T>): Promise<T> {
  if (!workerRuntime()) return fn();
  const client = await openWorkerClient();
  try {
    return await requestDb.run(client as unknown as RequestClient, fn);
  } finally {
    await client.end().catch((error: unknown) => {
      logger.error('Failed to close the Worker database client', error instanceof Error ? error.message : 'unknown');
    });
  }
}

async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
  const scoped = requestDb.getStore();
  if (scoped) return scoped.query<T>(text, params);
  if (workerRuntime()) throw new Error('Database client is missing for this Worker request');
  return pool.query<T>(text, params);
}

async function getClient(): Promise<PoolClient> {
  const scoped = requestDb.getStore();
  if (scoped) return scoped;
  if (workerRuntime()) throw new Error('Database client is missing for this Worker request');
  return pool.connect();
}

async function testConnection() {
  const res = await query<{ current_time: Date }>('SELECT NOW() as current_time');
  return res.rows[0];
}

export { pool, query, getClient, testConnection };
