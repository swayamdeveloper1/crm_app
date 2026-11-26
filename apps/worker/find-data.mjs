import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../api/package.json', import.meta.url));
const { Client } = require('pg');

const text = readFileSync('d:/Swayam Solutions/Projects/CRM_App/.env', 'utf8');
const url = text.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/^["']|["']$/g, '');
const admin = new URL(url);
admin.pathname = '/postgres';
const client = new Client({ connectionString: admin.toString() });
await client.connect();
try {
  const databases = await client.query(`SELECT datname FROM pg_database WHERE datistemplate = FALSE ORDER BY datname`);
  const report = [];
  for (const row of databases.rows) {
    const next = new Client({ connectionString: admin.toString().replace(/\/postgres(\?|$)/, `/${row.datname}$1`) });
    try {
      await next.connect();
      const tables = await next.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'accounts'`);
      if (tables.rowCount !== 1) {
        report.push({ database: row.datname, accountsTable: false });
        continue;
      }
      const counts = await next.query(`
        SELECT
          (SELECT COUNT(*)::int FROM users) AS users,
          (SELECT COUNT(*)::int FROM accounts) AS accounts,
          (SELECT COUNT(*)::int FROM contacts) AS contacts,
          (SELECT COUNT(*)::int FROM enquiries) AS enquiries
      `);
      report.push({ database: row.datname, ...counts.rows[0] });
    } catch (error) {
      report.push({ database: row.datname, failed: error.code || 'unknown' });
    } finally {
      await next.end().catch(() => undefined);
    }
  }
  console.log(JSON.stringify(report));
} finally {
  await client.end();
}
