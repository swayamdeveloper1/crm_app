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
import { dispatchDueReminders } from '../src/modules/pipeline/pipeline.service';
import { snoozeUntil } from '../src/modules/pipeline/reminders';
const ids = { accounts: [] as string[], enquiries: [] as string[], tasks: [] as string[], opportunities: [] as string[], quotations: [] as string[], products: [] as string[] };

test.after(async () => {
  const clear = async (sql: string, values: string[]) => { if (values.length) await pool.query(sql, [values]); };
  if (ids.opportunities.length) {
    const linked = await pool.query<{ id: string }>('SELECT id FROM tasks WHERE opportunity_id = ANY($1::uuid[])', [ids.opportunities]);
    for (const row of linked.rows) if (!ids.tasks.includes(row.id)) ids.tasks.push(row.id);
  }
  const entities = [...ids.tasks, ...ids.enquiries, ...ids.opportunities, ...ids.quotations];
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', entities);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM quotation_lines WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotation_decisions WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotations WHERE id = ANY($1::uuid[])', ids.quotations);
  await clear('UPDATE enquiries SET opportunity_id = NULL WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM enquiries WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM products WHERE id = ANY($1::uuid[])', ids.products);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { message?: string; data?: any };

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

function request(port: number, method: string, urlPath: string, body?: unknown, token?: string) {
  return new Promise<{ status: number; json: Json; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const payload = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string | number> = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode || 0, headers: res.headers, json: text && text.startsWith('{') ? JSON.parse(text) : {} });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('snooze tomorrow uses the organization timezone boundary', () => {
  const until = snoozeUntil('tomorrow', new Date('2026-11-19T20:30:00.000Z'), 'Asia/Dubai');
  assert.equal(until.toISOString(), '2026-11-21T05:00:00.000Z');
  assert.equal(snoozeUntil('10m', new Date('2026-11-19T20:30:00.000Z'), 'Asia/Dubai').toISOString(), '2026-11-19T20:40:00.000Z');
});

test('notifications stay with the recipient and reminders do not duplicate', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    const userIds = new Map<string, string>();
    const teams = new Map<string, string | null>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
      const me = await request(port, 'GET', '/api/auth/me', undefined, login.json.data.token);
      userIds.set(account.role, me.json.data.id);
      teams.set(account.role, me.json.data.teamId ?? null);
    }
    const admin = tokens.get('ADMIN')!;
    const manager = tokens.get('SALES_MANAGER')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;

    const unauthenticated = await request(port, 'GET', '/api/notifications/stream');
    assert.equal(unauthenticated.status, 401);

    const account = await request(port, 'POST', '/api/accounts', { legalName: `Note Acct ${stamp}`, displayName: `Note Acct ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const priorityId = lists.json.data.task_priorities[0].id;
    const dueLater = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const task = await request(port, 'POST', '/api/tasks', {
      title: `Note task ${stamp}`, accountId: account.json.data.id, priorityId, dueAt: dueLater, assigneeUserId: userIds.get('SALES_EXECUTIVE')
    }, admin);
    assert.equal(task.status, 201, task.json.message);
    ids.tasks.push(task.json.data.id);
    const assigned = await pool.query<{ id: string }>(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'task.assigned' AND user_id = $2`, [task.json.data.id, userIds.get('SALES_EXECUTIVE')]);
    assert.equal(assigned.rowCount, 1);
    const salesList = await request(port, 'GET', '/api/notifications?page=1&pageSize=50', undefined, executive);
    assert.equal(salesList.json.data.items.some((row: { id: string }) => row.id === assigned.rows[0].id), true);
    assert.equal(salesList.json.data.page, 1);
    assert.equal(salesList.json.data.pageSize, 50);
    const listedTotal = salesList.json.data.total as number;
    assert.equal(salesList.json.data.totalPages, listedTotal === 0 ? 0 : Math.ceil(listedTotal / 50));
    const fractional = await request(port, 'GET', '/api/notifications?page=1.9&pageSize=20.8', undefined, executive);
    assert.equal(fractional.status, 200);
    assert.equal(fractional.json.data.page, 1);
    assert.equal(fractional.json.data.pageSize, 20);
    const managerList = await request(port, 'GET', '/api/notifications?page=1&pageSize=100', undefined, manager);
    assert.equal(managerList.json.data.items.some((row: { id: string }) => row.id === assigned.rows[0].id), false);
    const serviceList = await request(port, 'GET', '/api/notifications?page=1&pageSize=100', undefined, service);
    assert.equal(serviceList.json.data.items.some((row: { id: string }) => row.id === assigned.rows[0].id), false);
    assert.equal((await request(port, 'POST', `/api/notifications/${assigned.rows[0].id}/read`, {}, manager)).status, 404);

    await pool.query(`UPDATE tasks SET due_at = CURRENT_TIMESTAMP - INTERVAL '2 hours' WHERE id = $1`, [task.json.data.id]);
    await dispatchDueReminders();
    await dispatchDueReminders();
    const overdue = await pool.query<{ id: string; reminder_status: string }>(`SELECT id, reminder_status FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [task.json.data.id]);
    assert.equal(overdue.rowCount, 1);
    assert.equal(overdue.rows[0].reminder_status, 'PENDING');
    const summary = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
    assert.equal(summary.status, 200);
    assert.equal(typeof summary.json.data.unread, 'number');
    assert.equal(summary.json.data.reminders.some((row: { id: string }) => row.id === overdue.rows[0].id), true);

    const snoozed = await request(port, 'POST', `/api/notifications/${overdue.rows[0].id}/snooze`, { until: 'tomorrow' }, executive);
    assert.equal(snoozed.status, 200, snoozed.json.message);
    const stored = await pool.query<{ snooze_until: Date; reminder_status: string }>(`SELECT snooze_until, reminder_status FROM notifications WHERE id = $1`, [overdue.rows[0].id]);
    assert.equal(stored.rows[0].reminder_status, 'SNOOZED');
    assert.ok(stored.rows[0].snooze_until);
    const afterRefresh = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
    assert.equal(afterRefresh.json.data.reminders.some((row: { id: string }) => row.id === overdue.rows[0].id), false);

    const beforeRead = afterRefresh.json.data.unread as number;
    assert.equal((await request(port, 'POST', `/api/notifications/${assigned.rows[0].id}/read`, {}, executive)).status, 200);
    const afterOne = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
    assert.equal(afterOne.json.data.unread, beforeRead - 1);
    assert.equal((await request(port, 'POST', '/api/notifications/read-all', {}, executive)).status, 200);
    const afterAll = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
    assert.equal(afterAll.json.data.unread, 0);

    assert.equal((await request(port, 'PATCH', `/api/tasks/${task.json.data.id}/status`, { status: 'COMPLETED' }, admin)).status, 200);
    await dispatchDueReminders();
    const stopped = await pool.query<{ reminder_status: string; stop_reason: string }>(`SELECT reminder_status, stop_reason FROM notifications WHERE id = $1`, [overdue.rows[0].id]);
    assert.equal(stopped.rows[0].reminder_status, 'STOPPED');
    assert.equal(stopped.rows[0].stop_reason, 'COMPLETED');
    await dispatchDueReminders();
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue' AND reminder_status <> 'STOPPED'`, [task.json.data.id])).rowCount, 0);

    const sources = await request(port, 'GET', '/api/enquiries/sources', undefined, executive);
    const categories = await request(port, 'GET', '/api/enquiries/categories', undefined, executive);
    const past = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const enquiry = await request(port, 'POST', '/api/enquiries', {
      title: `Note enquiry ${stamp}`, accountId: account.json.data.id, sourceId: sources.json.data[0].id, categoryId: categories.json.data[0].id,
      requirement: `note-requirement-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: past
    }, executive);
    assert.equal(enquiry.status, 201, enquiry.json.message);
    ids.enquiries.push(enquiry.json.data.id);
    const followUps = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE enquiry_id = $1`, [enquiry.json.data.id]);
    followUps.rows.forEach((row) => ids.tasks.push(row.id));
    await dispatchDueReminders();
    await dispatchDueReminders();
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind LIKE 'enquiry.%'`, [enquiry.json.data.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [followUps.rows[0].id])).rowCount, 1);
    assert.equal((await request(port, 'PATCH', `/api/tasks/${followUps.rows[0].id}/status`, { status: 'COMPLETED' }, executive)).status, 200);
    await dispatchDueReminders();
    await dispatchDueReminders();
    const enquiryReminder = await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'enquiry.overdue' AND user_id = $2`, [enquiry.json.data.id, userIds.get('SALES_EXECUTIVE')]);
    assert.equal(enquiryReminder.rowCount, 1);
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'enquiry.overdue' AND user_id <> $2`, [enquiry.json.data.id, userIds.get('SALES_EXECUTIVE')])).rowCount, 0);

    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${enquiry.json.data.id}/status`, { status }, executive)).status, 200);
    const converted = await request(port, 'POST', `/api/opportunities/from-enquiry/${enquiry.json.data.id}`, {}, executive);
    assert.equal(converted.status, 201, converted.json.message);
    ids.opportunities.push(converted.json.data.id);
    const category = lists.json.data.product_categories[0].id;
    const unit = lists.json.data.units[0].id;
    const tax = lists.json.data.tax_categories.find((row: { code: string }) => row.code === 'STANDARD').id;
    const product = await request(port, 'POST', '/api/products', { code: `NOTE${stamp}`.slice(0, 20), name: `Note Product ${stamp}`, categoryId: category, unitId: unit, taxCategoryId: tax, defaultPrice: '100.00' }, admin);
    assert.equal(product.status, 201, product.json.message);
    ids.products.push(product.json.data.id);
    const quotation = await request(port, 'POST', '/api/quotations', { opportunityId: converted.json.data.id, accountId: account.json.data.id, quoteDate: '2026-11-18', lines: [{ productId: product.json.data.id, quantity: '1', rate: '100.00', discountPct: '0' }] }, executive);
    assert.equal(quotation.status, 201, quotation.json.message);
    ids.quotations.push(quotation.json.data.id);
    const submitted = await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/submit`, {}, executive);
    assert.equal(submitted.status, 200, submitted.json.message);
    const approval = await pool.query<{ user_id: string }>(`SELECT user_id FROM notifications WHERE entity_id = $1 AND kind = 'quotation.submitted'`, [quotation.json.data.id]);
    assert.equal(approval.rows.some((row) => row.user_id === userIds.get('SALES_EXECUTIVE')), false);
    assert.equal(approval.rows.some((row) => row.user_id === userIds.get('SERVICE_EXECUTIVE')), false);
    const quote = await pool.query<{ team_id: string | null }>(`SELECT team_id FROM quotations WHERE id = $1`, [quotation.json.data.id]);
    if (teams.get('SALES_MANAGER') && teams.get('SALES_MANAGER') === quote.rows[0].team_id) {
      assert.equal(approval.rows.some((row) => row.user_id === userIds.get('SALES_MANAGER')), true);
    }
    assert.equal(approval.rows.some((row) => row.user_id === userIds.get('ADMIN')), true);

    const streamUser = await request(port, 'POST', '/api/users', {
      name: `Note Stream ${stamp}`,
      email: `note.stream.${stamp}@crmtest.local`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(streamUser.status, 201, streamUser.json.message);
    const streamLogin = await request(port, 'POST', '/api/auth/login', { email: streamUser.json.data.email, password: 'TempPass123' });
    assert.equal(streamLogin.status, 200, streamLogin.json.message);
    const streamToken = streamLogin.json.data.token as string;

    const stream = await new Promise<{ status: number; type: string; body: string }>((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, path: '/api/notifications/stream', method: 'GET', headers: { Authorization: `Bearer ${streamToken}` } }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk.toString('utf8'); });
        const timer = setTimeout(() => { req.destroy(); resolve({ status: res.statusCode || 0, type: String(res.headers['content-type'] || ''), body }); }, 500);
        res.on('end', () => { clearTimeout(timer); resolve({ status: res.statusCode || 0, type: String(res.headers['content-type'] || ''), body }); });
      });
      req.on('error', (error) => {
        if ((error as NodeJS.ErrnoException).code === 'ECONNRESET') return;
        reject(error);
      });
      req.end();
    });
    assert.equal(stream.status, 200);
    assert.match(stream.type, /text\/event-stream/);
    assert.match(stream.body, /event: ready/);

    const loggedOut = await request(port, 'POST', '/api/auth/logout', {}, streamToken);
    assert.equal(loggedOut.status, 200);
    assert.equal((await request(port, 'GET', '/api/notifications/summary', undefined, streamToken)).status, 401);
    assert.equal((await request(port, 'POST', `/api/users/${streamUser.json.data.id}/deactivate`, {}, admin)).status, 200);
  } finally {
    server.close();
  }
});
