import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { AddressInfo } from 'node:net';
import './dbGuard';
import app from '../src/app';
import { pool } from '../src/config/database';
import { resetMemoryRateLimitStore } from '../src/middleware/rateLimit';
import { addDays, daysInclusive, financialYearMonths, financialYearStart, isIsoDate, monthsBetween, parseFinancialYear, resolvePreset } from '../src/modules/dashboard/dashboard.executive';

const createdAccounts: string[] = [];

test.after(async () => {
  if (createdAccounts.length) await pool.query('DELETE FROM accounts WHERE id = ANY($1::uuid[])', [createdAccounts]);
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any };

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

function request(port: number, method: string, urlPath: string, body?: unknown, token?: string) {
  return new Promise<{ status: number; json: Json }>((resolve, reject) => {
    const payload = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string | number> = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode || 0, json: raw ? JSON.parse(raw) : {} });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('date ranges stay inside the requested calendar', () => {
  assert.equal(isIsoDate('2026-02-31'), false);
  assert.equal(isIsoDate('2026-02-28'), true);
  assert.equal(daysInclusive('2026-01-01', '2026-01-07'), 7);
  assert.deepEqual(monthsBetween('2026-11-20', '2027-01-02'), ['2026-11', '2026-12', '2027-01']);
  const lastMonth = resolvePreset('last_month', '2026-03-15', null, null);
  assert.deepEqual(lastMonth, { from: '2026-02-01', to: '2026-02-28', previousFrom: '2026-01-04', previousTo: '2026-01-31' });
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.throws(() => resolvePreset('custom', '2026-03-15', '2026-05-02', '2026-05-01'), /valid date range/);
  assert.equal(financialYearStart('2026-11-26'), 2026);
  assert.equal(financialYearStart('2026-03-31'), 2025);
  assert.equal(financialYearStart('2026-04-01'), 2026);
  assert.deepEqual(financialYearMonths(2026), ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03']);
  assert.deepEqual(resolvePreset('financial_year', '2026-11-26', null, null), { from: '2026-04-01', to: '2027-03-31', previousFrom: '2025-04-01', previousTo: '2026-03-31' });
  assert.equal(parseFinancialYear('2024', '2026-11-26'), 2024);
  assert.throws(() => parseFinancialYear('1999', '2026-11-26'), /financial year/);
  assert.throws(() => parseFinancialYear('2027', '2026-11-26'), /financial year/);
});

test('admin executive figures match the database and stay inside each role scope', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
    }
    const admin = tokens.get('ADMIN')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    assert.equal((await request(port, 'GET', '/api/dashboard/executive')).status, 401);
    assert.equal((await request(port, 'GET', '/api/dashboard/executive?preset=custom&from=2026-05-02&to=2026-05-01', undefined, admin)).status, 400);
    assert.equal((await request(port, 'GET', '/api/dashboard/executive?preset=sometime', undefined, admin)).status, 400);

    const dashboard = await request(port, 'GET', '/api/dashboard/executive?preset=this_year', undefined, admin);
    assert.equal(dashboard.status, 200, dashboard.json.message);
    const data = dashboard.json.data;
    const [accountCount, contactCount, openEnquiries, openOpportunities, approvals, projects, tasks] = await Promise.all([
      pool.query<{ n: number; added: number }>(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE created_at >= ($1::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1)) AND created_at < (($2::date + 1)::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1)))::int AS added FROM accounts`, [data.range.from, data.range.to]),
      pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM contacts`),
      pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM enquiries WHERE status IN ('NEW','ASSIGNED','CONTACTED','QUALIFIED')`),
      pool.query<{ n: number; value: string }>(`SELECT COUNT(*)::int AS n, COALESCE(SUM(expected_value), 0)::text AS value FROM opportunities WHERE status = 'OPEN'`),
      pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM quotations WHERE status = 'SUBMITTED'`),
      pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM projects WHERE status = 'ACTIVE'`),
      pool.query<{ pending: number; overdue: number }>(`SELECT COUNT(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS'))::int AS pending, COUNT(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS') AND due_at < CURRENT_TIMESTAMP)::int AS overdue FROM tasks`)
    ]);
    assert.equal(data.kpis.accounts.value, accountCount.rows[0].n);
    assert.equal(data.kpis.accounts.periodCount, accountCount.rows[0].added);
    assert.equal(data.kpis.contacts.value, contactCount.rows[0].n);
    assert.equal(data.kpis.openEnquiries.value, openEnquiries.rows[0].n);
    assert.equal(data.kpis.activeOpportunities.value, openOpportunities.rows[0].n);
    assert.equal(Number(data.kpis.activeOpportunities.pipelineValue), Number(openOpportunities.rows[0].value));
    assert.equal(data.kpis.pendingApprovals, approvals.rows[0].n);
    assert.equal(data.operations.activeProjects, projects.rows[0].n);
    assert.equal(data.operations.pendingTasks, tasks.rows[0].pending);
    assert.equal(data.operations.overdueTasks, tasks.rows[0].overdue);
    if (data.kpis.accounts.previousCount === 0) assert.equal(data.kpis.accounts.trend?.percent ?? null, null);

    const closed = await pool.query<{ won: number; lost: number; won_value: string }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'WON')::int AS won,
              COUNT(*) FILTER (WHERE status = 'LOST')::int AS lost,
              COALESCE(SUM(expected_value) FILTER (WHERE status = 'WON'), 0)::text AS won_value
       FROM opportunities
       WHERE status IN ('WON','LOST')
         AND closed_at >= ($1::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))
         AND closed_at < (($2::date + 1)::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))`,
      [data.range.from, data.range.to]
    );
    assert.equal(data.sales.won, closed.rows[0].won);
    assert.equal(data.sales.lost, closed.rows[0].lost);
    assert.equal(Number(data.sales.wonExpectedValue), Number(closed.rows[0].won_value));

    const performance = await request(port, 'GET', '/api/dashboard/executive?preset=financial_year', undefined, admin);
    assert.equal(performance.status, 200, performance.json.message);
    const business = performance.json.data.business;
    assert.equal(business.sales.months.length, 12);
    assert.equal(business.financialYear.from.endsWith('-04-01'), true);
    assert.equal(business.financialYear.to.endsWith('-03-31'), true);
    const booked = await pool.query<{ period: string; value: string }>(
      `SELECT to_char(closed_at AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1), 'YYYY-MM') AS period,
              COALESCE(SUM(expected_value) FILTER (WHERE currency_code = (SELECT currency_code FROM organization_profile LIMIT 1)), 0)::text AS value
       FROM opportunities
       WHERE status = 'WON'
         AND closed_at >= ($1::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))
         AND closed_at < (($2::date + 1)::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))
       GROUP BY 1`,
      [business.financialYear.from, business.financialYear.to]
    );
    const bookedByMonth = new Map(booked.rows.map((row) => [row.period, Number(row.value)]));
    for (const month of business.sales.months) {
      assert.equal(Number(month.value), bookedByMonth.get(month.period) ?? 0);
    }
    assert.equal(business.moneyReceived, null);
    const openNow = await pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM opportunities WHERE status = 'OPEN'`);
    assert.equal(business.activeOpportunities.count, openNow.rows[0].n);
    const waiting = await pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM quotations WHERE status = 'SUBMITTED'`);
    assert.equal(business.pendingApprovals, waiting.rows[0].n);

    const beforeExecutive = await request(port, 'GET', '/api/dashboard/executive?preset=this_year', undefined, executive);
    const beforeService = await request(port, 'GET', '/api/dashboard/executive?preset=this_year', undefined, service);
    assert.equal(beforeService.json.data.sales, null);
    const created = await request(port, 'POST', '/api/accounts', { legalName: `Exec Dash ${stamp}`, displayName: `Exec Dash ${stamp}` }, admin);
    assert.equal(created.status, 201, created.json.message);
    createdAccounts.push(created.json.data.id);
    await pool.query(`UPDATE accounts SET created_at = '2199-04-15 08:00:00+04' WHERE id = $1`, [created.json.data.id]);
    const afterAdmin = await request(port, 'GET', '/api/dashboard/executive?preset=custom&from=2199-04-01&to=2199-04-30', undefined, admin);
    const afterExecutive = await request(port, 'GET', '/api/dashboard/executive?preset=this_year', undefined, executive);
    const afterService = await request(port, 'GET', '/api/dashboard/executive?preset=this_year', undefined, service);
    const counted = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM accounts
       WHERE created_at >= ('2199-04-01'::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))
         AND created_at < (('2199-04-30'::date + 1)::timestamp AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1))`
    );
    assert.equal(afterAdmin.json.data.kpis.accounts.periodCount, counted.rows[0].n);
    assert.equal(afterAdmin.json.data.kpis.accounts.value, data.kpis.accounts.value + 1);
    assert.equal(afterExecutive.json.data.kpis.accounts.value, beforeExecutive.json.data.kpis.accounts.value);
    assert.equal(afterService.json.data.kpis.accounts.value, beforeService.json.data.kpis.accounts.value);
    assert.equal((await request(port, 'GET', '/api/dashboard/stats', undefined, executive)).status, 200);
  } finally {
    server.close();
  }
});
