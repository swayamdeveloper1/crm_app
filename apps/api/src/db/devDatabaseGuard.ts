import fs from 'fs';
import { Client } from 'pg';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function assertLocalCrmDevUrl(connectionString = process.env.DATABASE_URL): URL {
  if (!connectionString) throw new Error('Refused. DATABASE_URL is not set.');
  const env = process.env.NODE_ENV;
  if (env === 'production' || env === 'staging') {
    throw new Error('Refused. This command never runs when NODE_ENV is staging or production.');
  }
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('Refused. DATABASE_URL is not a valid connection string.');
  }
  if (!LOCAL_HOSTS.has(url.hostname) || !['5432', '5433'].includes(url.port) || url.pathname !== '/crm_dev') {
    throw new Error('Refused. This command only runs against local PostgreSQL database crm_dev.');
  }
  return url;
}

export async function assertConnectedCrmDev(client: Client): Promise<void> {
  const result = await client.query<{ db: string }>('SELECT current_database() AS db');
  if (result.rows[0]?.db !== 'crm_dev') {
    throw new Error('Refused. The connected database is not crm_dev.');
  }
}

export function assertBackupFile(filePath: string): void {
  if (!fs.existsSync(filePath)) throw new Error('Refused. The backup file does not exist.');
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size < 1000) throw new Error('Refused. The backup file is missing or empty.');
  const header = fs.readFileSync(filePath).subarray(0, 5).toString('utf8');
  if (header !== 'PGDMP') throw new Error('Refused. The backup is not a PostgreSQL custom-format dump.');
  if (!filePath.toLowerCase().includes('crm_dev')) {
    throw new Error('Refused. The backup path must identify crm_dev.');
  }
}
