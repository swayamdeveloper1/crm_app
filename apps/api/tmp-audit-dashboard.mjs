import { Client } from 'pg';

const urls = [
  'postgresql://postgres:postgres@localhost:5432/crm_dev',
  'postgresql://postgres:postgres@localhost:5432/postgres',
  'postgresql://postgres:postgres@localhost:5432/crm_test',
  'postgresql://postgres:postgres@localhost:5432/crm_accept_phase1'
];

for (const connectionString of urls) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 2500 });
  const label = connectionString.replace(/:[^:@/]+@/, ':***@');
  try {
    await client.connect();
    const org = await client.query(
      `SELECT current_database() AS db, currency_code, timezone, country_code FROM organization_profile LIMIT 1`
    );
    const sales = await client.query(
      `SELECT status, currency_code, COUNT(*)::int AS n, COALESCE(SUM(expected_value), 0)::text AS value
       FROM opportunities GROUP BY 1, 2 ORDER BY 1, 2`
    );
    const months = await client.query(
      `SELECT to_char(closed_at AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1), 'YYYY-MM') AS period,
              COUNT(*)::int AS n, COALESCE(SUM(expected_value), 0)::text AS value
       FROM opportunities WHERE status = 'WON' GROUP BY 1 ORDER BY 1`
    );
    const enq = await client.query(`SELECT status, COUNT(*)::int AS n FROM enquiries GROUP BY 1 ORDER BY 1`);
    const quotes = await client.query(`SELECT currency_code, COUNT(*)::int AS n FROM quotations GROUP BY 1 ORDER BY 1`);
    console.log(JSON.stringify({ label, org: org.rows, sales: sales.rows, months: months.rows, enq: enq.rows, quotes: quotes.rows }));
    await client.end();
  } catch (error) {
    console.log(JSON.stringify({ label, error: error instanceof Error ? error.message : String(error) }));
  }
}
