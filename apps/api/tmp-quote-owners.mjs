import { readFileSync } from 'node:fs';
import pg from 'pg';

const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
const match = env.match(/^DATABASE_URL=(.*)$/m);
if (!match) throw new Error('DATABASE_URL missing');
const pool = new pg.Pool({ connectionString: match[1].trim().replace(/^["']|["']$/g, '') });
const rows = await pool.query(`
  SELECT q.quotation_no, q.revision, q.status, u.email AS owner_email, c.email AS created_by
  FROM quotations q
  JOIN users u ON u.id = q.owner_user_id
  JOIN users c ON c.id = q.created_by
  ORDER BY q.quotation_no, q.revision
`);
console.log(JSON.stringify(rows.rows, null, 2));
await pool.end();
