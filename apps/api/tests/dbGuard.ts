import dotenv from 'dotenv';
import path from 'path';
import { Client } from 'pg';

const ACCEPT_DATABASE = 'crm_accept_phase1';
const FORBIDDEN_DATABASES = new Set(['crm_dev', 'crm_test', 'staging', 'production']);

dotenv.config({ path: path.resolve(__dirname, '../.env.accept.local') });

function databaseName(url: URL): string {
  return decodeURIComponent(url.pathname.replace(/^\/+/, ''));
}

function assertTestDatabaseUrl(): string {
  const nodeEnv = (process.env.NODE_ENV || '').toLowerCase();
  if (nodeEnv === 'staging' || nodeEnv === 'production') {
    throw new Error('API tests refused before connecting. NODE_ENV must not be staging or production.');
  }

  const raw = process.env.TEST_DATABASE_URL || '';
  if (!raw) {
    throw new Error('API tests refused before connecting. Set TEST_DATABASE_URL to local crm_accept_phase1. DATABASE_URL is not used.');
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('API tests refused before connecting. TEST_DATABASE_URL is not a valid connection string.');
  }

  const database = databaseName(url);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (!local || url.port !== '5433' || database !== ACCEPT_DATABASE || FORBIDDEN_DATABASES.has(database)) {
    throw new Error('API tests refused before connecting. TEST_DATABASE_URL must use localhost or 127.0.0.1, port 5433, and database crm_accept_phase1.');
  }

  process.env.DATABASE_URL = raw;
  return raw;
}

const connectionString = assertTestDatabaseUrl();

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

if (process.env.DATABASE_URL !== connectionString) {
  throw new Error('API tests refused before connecting. The development environment must not replace TEST_DATABASE_URL.');
}

const nodeEnv = (process.env.NODE_ENV || '').toLowerCase();
if (nodeEnv === 'staging' || nodeEnv === 'production') {
  throw new Error('API tests refused before connecting. NODE_ENV must not be staging or production.');
}

async function confirmConnectedDatabase(): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query<{ name: string }>('SELECT current_database() AS name');
    const name = result.rows[0]?.name;
    if (name !== ACCEPT_DATABASE) {
      throw new Error('API tests refused because the connection is not crm_accept_phase1.');
    }
    console.log(`API tests connected to ${name}`);
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  confirmConnectedDatabase().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'API tests refused.');
    process.exit(1);
  });
}
