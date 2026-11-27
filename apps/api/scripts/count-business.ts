import { Client } from 'pg';

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/crm_dev'
  });
  await client.connect();
  const result = await client.query(`
    SELECT
      (SELECT COUNT(*)::int FROM accounts) AS accounts,
      (SELECT COUNT(*) FILTER (WHERE display_name_key LIKE 'synth %')::int FROM accounts) AS synth_accounts,
      (SELECT COUNT(*)::int FROM contacts) AS contacts,
      (SELECT COUNT(*)::int FROM projects) AS projects,
      (SELECT COUNT(*)::int FROM enquiries) AS enquiries,
      (SELECT COUNT(*)::int FROM opportunities) AS opportunities,
      (SELECT COUNT(*)::int FROM quotations) AS quotations,
      (SELECT COUNT(*)::int FROM activities) AS activities,
      (SELECT COUNT(*)::int FROM tasks) AS tasks,
      (SELECT COUNT(*)::int FROM visits) AS visits,
      (SELECT COUNT(*)::int FROM complaints) AS complaints,
      (SELECT MIN(received_date)::text FROM enquiries) AS enquiry_min,
      (SELECT MAX(received_date)::text FROM enquiries) AS enquiry_max,
      (SELECT MIN(closed_at)::text FROM opportunities WHERE status = 'WON') AS won_min,
      (SELECT MAX(closed_at)::text FROM opportunities WHERE status = 'WON') AS won_max
  `);
  console.log(JSON.stringify(result.rows[0], null, 2));
  await client.end();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
