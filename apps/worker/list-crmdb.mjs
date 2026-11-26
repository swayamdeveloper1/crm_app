import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../api/package.json', import.meta.url));
const { Client } = require('pg');
const text = readFileSync('d:/Swayam Solutions/Projects/CRM_App/.env', 'utf8');
const url = new URL(text.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, ''));
url.pathname = '/crm_db';
const client = new Client({ connectionString: url.toString() });
await client.connect();
try {
  const tables = await client.query(`
    SELECT schemaname, relname AS table, n_live_tup::int AS estimate
    FROM pg_stat_user_tables
    ORDER BY n_live_tup DESC
    LIMIT 25
  `);
  console.log(JSON.stringify(tables.rows));
} finally {
  await client.end();
}
