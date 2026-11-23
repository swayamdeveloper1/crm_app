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

const ids = { accounts: [] as string[], opportunities: [] as string[], complaints: [] as string[] };

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  await clear('DELETE FROM complaint_sla_notices WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', [...ids.opportunities, ...ids.complaints]);
  await clear('DELETE FROM complaint_events WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaints WHERE id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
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

test('management reports use scoped records', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  const stale = await pool.query<{ id: string }>("SELECT id FROM opportunities WHERE expected_close_date = '2099-06-15' OR closed_at = '2099-06-14 20:30:00+00'");
  if (stale.rows.length) {
    const staleIds = stale.rows.map((row) => row.id);
    await pool.query('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', [staleIds]);
    await pool.query('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', [staleIds]);
    await pool.query('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', [staleIds]);
  }
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    const userIds = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
      userIds.set(account.role, (await request(port, 'GET', '/api/auth/me', undefined, login.json.data.token)).json.data.id);
    }
    const admin = tokens.get('ADMIN')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const reasonId = lists.json.data.opportunity_loss_reasons[0].id as string;
    const categoryId = lists.json.data.complaint_categories[0].id as string;
    const priority = await pool.query<{ id: string }>("SELECT id FROM complaint_priorities WHERE code = 'URGENT'");
    const account = await request(port, 'POST', '/api/accounts', { legalName: `Report Test ${stamp}`, displayName: `Report Test ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const outside = await request(port, 'POST', '/api/accounts', { legalName: `Report Outside ${stamp}`, displayName: `Report Outside ${stamp}` }, admin);
    assert.equal(outside.status, 201, outside.json.message);
    ids.accounts.push(outside.json.data.id);

    const openBody = (accountId: string, title: string, expectedValue: string, probability: number) => ({
      accountId, title, expectedValue, probability, expectedCloseDate: '2099-06-15', nextActionWaivedReason: 'Report fixture does not need a follow-up'
    });
    const open = await request(port, 'POST', '/api/opportunities', openBody(account.json.data.id, `Report Open ${stamp}`, '1000', 25), executive);
    assert.equal(open.status, 201, open.json.message);
    ids.opportunities.push(open.json.data.id);
    const hidden = await request(port, 'POST', '/api/opportunities', openBody(outside.json.data.id, `Report Hidden ${stamp}`, '9999', 10), admin);
    assert.equal(hidden.status, 201, hidden.json.message);
    ids.opportunities.push(hidden.json.data.id);
    const lost = await request(port, 'POST', '/api/opportunities', openBody(account.json.data.id, `Report Lost ${stamp}`, '80', 40), executive);
    assert.equal(lost.status, 201, lost.json.message);
    ids.opportunities.push(lost.json.data.id);
    const lostMove = await request(port, 'PATCH', `/api/opportunities/${lost.json.data.id}/stage`, {
      stageCode: 'LOST', lossReasonId: reasonId, closureNote: 'The buyer chose another supplier.', competitorName: 'Northwind'
    }, executive);
    assert.equal(lostMove.status, 200, lostMove.json.message);
    const won = await request(port, 'POST', '/api/opportunities', openBody(account.json.data.id, `Report Won ${stamp}`, '400', 60), executive);
    assert.equal(won.status, 201, won.json.message);
    ids.opportunities.push(won.json.data.id);
    for (const stageCode of ['NEEDS_ANALYSIS', 'PROPOSAL', 'NEGOTIATION']) {
      const moved = await request(port, 'PATCH', `/api/opportunities/${won.json.data.id}/stage`, { stageCode }, executive);
      assert.equal(moved.status, 200, moved.json.message);
    }
    const wonMove = await request(port, 'PATCH', `/api/opportunities/${won.json.data.id}/stage`, {
      stageCode: 'WON', wonExceptionReason: 'The buyer confirmed this order in writing.'
    }, executive);
    assert.equal(wonMove.status, 200, wonMove.json.message);
    await pool.query(`UPDATE opportunities SET closed_at = '2099-06-14 20:30:00+00' WHERE id = ANY($1::uuid[])`, [[lost.json.data.id, won.json.data.id]]);

    const period = 'from=2099-06-01&to=2099-06-30';
    const own = await request(port, 'GET', `/api/reports/summary?${period}`, undefined, executive);
    assert.equal(own.status, 200, own.json.message);
    const ownForecast = own.json.data.sales.forecast.months.find((row: { period: string }) => row.period === '2099-06');
    assert.equal(Number(ownForecast.expected_value), 1000);
    assert.equal(Number(ownForecast.weighted_value), 250);
    assert.equal(Number(own.json.data.sales.forecast.wonExpectedValue.won_expected_value), 400);
    assert.equal(own.json.data.sales.performance.won, 1);
    assert.equal(own.json.data.sales.performance.lost, 1);
    assert.equal(Number(own.json.data.sales.performance.wonExpectedValue), 400);
    assert.equal(Number(own.json.data.sales.performance.lostExpectedValue), 80);
    assert.equal(own.json.data.sales.performance.conversionRate, 50);
    assert.equal(own.json.data.sales.lostReasons.length, 1);
    assert.equal(own.json.data.sales.competitors[0].competitor, 'Northwind');
    assert.equal(own.json.data.sales.lostQuarters[0].period, '2099-Q2');
    const stageCount = own.json.data.sales.pipeline.reduce((sum: number, row: { count: number }) => sum + Number(row.count), 0);
    assert.equal(stageCount, own.json.data.sales.owners.reduce((sum: number, row: { count: number }) => sum + Number(row.count), 0));

    const boundary = await request(port, 'GET', '/api/reports/summary?from=2099-06-15&to=2099-06-15', undefined, executive);
    assert.equal(boundary.json.data.sales.performance.won, 1);
    const previousDay = await request(port, 'GET', '/api/reports/summary?from=2099-06-14&to=2099-06-14', undefined, executive);
    assert.equal(previousDay.json.data.sales.performance.won, 0);
    assert.equal(previousDay.json.data.sales.performance.conversionRate, null);

    const all = await request(port, 'GET', `/api/reports/summary?${period}`, undefined, admin);
    const allForecast = all.json.data.sales.forecast.months.find((row: { period: string }) => row.period === '2099-06');
    assert.equal(Number(allForecast.expected_value), 10999);
    const filtered = await request(port, 'GET', `/api/reports/summary?${period}&ownerId=${userIds.get('SALES_EXECUTIVE')}`, undefined, admin);
    const filteredForecast = filtered.json.data.sales.forecast.months.find((row: { period: string }) => row.period === '2099-06');
    assert.equal(Number(filteredForecast.expected_value), 1000);
    assert.equal((await request(port, 'GET', '/api/reports/summary?ownerId=not-a-user', undefined, admin)).status, 400);

    const complaint = await request(port, 'POST', '/api/complaints', {
      accountId: account.json.data.id, categoryId, priorityId: priority.rows[0].id, subject: `Report SLA ${stamp}`, description: 'Report the response time for this complaint.', receivedDate: '2099-01-01'
    }, service);
    assert.equal(complaint.status, 201, complaint.json.message);
    ids.complaints.push(complaint.json.data.id);
    await pool.query(`UPDATE complaints SET created_at = '2099-01-01 00:00:00+04', first_response_at = '2099-01-01 02:00:00+04' WHERE id = $1`, [complaint.json.data.id]);
    const serviceReport = await request(port, 'GET', '/api/reports/summary?from=2099-01-01&to=2099-01-01', undefined, service);
    assert.equal(serviceReport.json.data.sales, null);
    assert.equal(serviceReport.json.data.service.open, 1);
    assert.equal(serviceReport.json.data.service.overdue, 0);
    assert.equal(serviceReport.json.data.service.responseBreaches, 0);
    assert.equal(serviceReport.json.data.service.responseAttainment, 100);
    assert.equal(serviceReport.json.data.service.averageResponseHours, '2.00');
    const empty = await request(port, 'GET', '/api/reports/summary?from=2098-01-01&to=2098-01-01', undefined, service);
    assert.equal(empty.json.data.service.open, 0);
    assert.equal(empty.json.data.service.responseAttainment, null);

    const dashboard = await request(port, 'GET', '/api/dashboard/stats', undefined, service);
    assert.equal(dashboard.json.data.sales, null);
    assert.equal(typeof dashboard.json.data.service.open, 'number');
    const salesDashboard = await request(port, 'GET', '/api/dashboard/stats', undefined, executive);
    assert.ok(salesDashboard.json.data.sales.performance);
    assert.equal(salesDashboard.json.data.sales.forecast.months.some((row: { period: string; weighted_value: string }) => row.period === '2099-06' && Number(row.weighted_value) === 250), true);
  } finally {
    server.close();
  }
});
