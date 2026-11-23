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

const ids = {
  accounts: [] as string[],
  tasks: [] as string[],
  activities: [] as string[],
  visits: [] as string[],
  enquiries: [] as string[],
  opportunities: [] as string[]
};

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  const parents = [...ids.tasks, ...ids.visits, ...ids.enquiries, ...ids.opportunities, ...ids.accounts];
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', parents);
  await clear('DELETE FROM activities WHERE id = ANY($1::uuid[]) OR account_id = ANY($1::uuid[])', [...ids.activities, ...ids.accounts]);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[]) OR account_id = ANY($1::uuid[])', [...ids.tasks, ...ids.accounts]);
  await clear('DELETE FROM visits WHERE id = ANY($1::uuid[])', ids.visits);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM enquiries WHERE id = ANY($1::uuid[])', ids.enquiries);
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
    if (payload.length) req.write(payload);
    req.end();
  });
}

test('tasks, follow-ups, visits, and reminders stay inside the existing scopes', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    const users = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
      users.set(account.role, login.json.data.user.id);
    }
    const admin = tokens.get('ADMIN')!;
    const manager = tokens.get('SALES_MANAGER')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    const priority = (await pool.query<{ id: string }>(`SELECT id FROM task_priorities WHERE code = 'NORMAL'`)).rows[0].id;
    const lossReason = (await pool.query<{ id: string }>(`SELECT id FROM opportunity_loss_reasons WHERE code = 'PRICE'`)).rows[0].id;

    const own = await request(port, 'POST', '/api/accounts', { legalName: `Task Test ${stamp}`, displayName: `Task Test ${stamp}` }, executive);
    assert.equal(own.status, 201, own.json.message);
    ids.accounts.push(own.json.data.id);
    const hidden = await request(port, 'POST', '/api/accounts', { legalName: `Task Hidden ${stamp}`, displayName: `Task Hidden ${stamp}` }, admin);
    assert.equal(hidden.status, 201, hidden.json.message);
    ids.accounts.push(hidden.json.data.id);

    const forged = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Forged ${stamp}`, priorityId: priority, dueAt: new Date().toISOString(), assigneeUserId: users.get('SALES_MANAGER')
    }, executive);
    assert.equal(forged.status, 403);
    const missingAssignee = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Missing ${stamp}`, priorityId: priority, dueAt: new Date().toISOString(), assigneeUserId: '00000000-0000-4000-8000-000000000000'
    }, admin);
    assert.equal(missingAssignee.status, 400);
    const outsideTeam = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Outside ${stamp}`, priorityId: priority, dueAt: new Date().toISOString(), assigneeUserId: users.get('ADMIN')
    }, manager);
    assert.equal(outsideTeam.status, 403);

    const dueNow = new Date().toISOString();
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const openTask = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Open ${stamp}`, priorityId: priority, dueAt: dueNow
    }, executive);
    assert.equal(openTask.status, 201, openTask.json.message);
    ids.tasks.push(openTask.json.data.id);
    const overdueTask = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Overdue ${stamp}`, priorityId: priority, dueAt: yesterday
    }, executive);
    assert.equal(overdueTask.status, 201, overdueTask.json.message);
    ids.tasks.push(overdueTask.json.data.id);
    await pool.query(
      `UPDATE tasks SET due_at = (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE (SELECT timezone FROM organization_profile)) AT TIME ZONE (SELECT timezone FROM organization_profile)) - INTERVAL '1 minute' WHERE id = $1`,
      [overdueTask.json.data.id]
    );
    const today = await request(port, 'GET', '/api/tasks?due=today', undefined, executive);
    assert.equal(today.status, 200);
    assert.ok(today.json.data.some((row: { id: string }) => row.id === openTask.json.data.id));
    assert.equal(today.json.data.some((row: { id: string }) => row.id === overdueTask.json.data.id), false);

    const serviceTask = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Service ${stamp}`, priorityId: priority, dueAt: dueNow
    }, service);
    assert.equal(serviceTask.status, 400);
    assert.equal((await request(port, 'GET', `/api/tasks/${openTask.json.data.id}`, undefined, service)).status, 404);
    const adminTask = await request(port, 'POST', '/api/tasks', {
      accountId: hidden.json.data.id, title: `Admin ${stamp}`, priorityId: priority, dueAt: yesterday, assigneeUserId: users.get('SALES_EXECUTIVE')
    }, admin);
    assert.equal(adminTask.status, 201, adminTask.json.message);
    ids.tasks.push(adminTask.json.data.id);
    assert.equal((await request(port, 'GET', `/api/tasks/${adminTask.json.data.id}`, undefined, manager)).status, 200);
    const privateTask = await request(port, 'POST', '/api/tasks', {
      accountId: hidden.json.data.id, title: `Private ${stamp}`, priorityId: priority, dueAt: dueNow, assigneeUserId: users.get('ADMIN')
    }, admin);
    assert.equal(privateTask.status, 201, privateTask.json.message);
    ids.tasks.push(privateTask.json.data.id);
    assert.equal((await request(port, 'GET', `/api/tasks/${privateTask.json.data.id}`, undefined, manager)).status, 404);
    assert.equal((await request(port, 'GET', `/api/tasks/${privateTask.json.data.id}`, undefined, executive)).status, 404);

    await dispatchDueReminders();
    const before = await pool.query<{ user_id: string; reminder_status: string }>(
      `SELECT user_id, reminder_status FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND kind = 'task.overdue'`,
      [adminTask.json.data.id]
    );
    assert.equal(before.rows.some((row) => row.user_id === users.get('SALES_EXECUTIVE') && row.reminder_status === 'PENDING'), true);
    const reassigned = await request(port, 'PUT', `/api/tasks/${adminTask.json.data.id}`, {
      accountId: hidden.json.data.id, title: `Admin ${stamp}`, priorityId: priority, dueAt: yesterday, assigneeUserId: users.get('SALES_MANAGER')
    }, admin);
    assert.equal(reassigned.status, 200, reassigned.json.message);
    const stopped = await pool.query<{ reminder_status: string; stop_reason: string }>(
      `SELECT reminder_status, stop_reason FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND user_id = $2 AND kind = 'task.overdue'`,
      [adminTask.json.data.id, users.get('SALES_EXECUTIVE')]
    );
    assert.equal(stopped.rows[0].reminder_status, 'STOPPED');
    assert.equal(stopped.rows[0].stop_reason, 'REASSIGNED');
    await dispatchDueReminders();
    const nextReminder = await pool.query<{ user_id: string; reminder_status: string }>(
      `SELECT user_id, reminder_status FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND reminder_status = 'PENDING'`,
      [adminTask.json.data.id]
    );
    assert.equal(nextReminder.rows.some((row) => row.user_id === users.get('SALES_EXECUTIVE')), false);
    assert.equal(nextReminder.rows.some((row) => row.user_id === users.get('SALES_MANAGER')), true);

    const completed = await request(port, 'PATCH', `/api/tasks/${overdueTask.json.data.id}/status`, { status: 'COMPLETED', outcome: 'The buyer asked for a revised date.' }, executive);
    assert.equal(completed.status, 200, completed.json.message);
    const stored = await pool.query<{ description: string }>(`SELECT description FROM tasks WHERE id = $1`, [overdueTask.json.data.id]);
    assert.match(stored.rows[0].description, /The buyer asked for a revised date/);
    const outcomeRows = await pool.query(`SELECT id FROM activities WHERE account_id = $1 AND outcome = 'The buyer asked for a revised date.'`, [own.json.data.id]);
    assert.equal(outcomeRows.rowCount, 0);
    await dispatchDueReminders();
    const stoppedTask = await pool.query<{ reminder_status: string }>(
      `SELECT reminder_status FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND reminder_status IN ('PENDING', 'SNOOZED')`,
      [overdueTask.json.data.id]
    );
    assert.equal(stoppedTask.rowCount, 0);

    const sources = await request(port, 'GET', '/api/enquiries/sources', undefined, executive);
    const categories = await request(port, 'GET', '/api/enquiries/categories', undefined, executive);
    const enquiry = await request(port, 'POST', '/api/enquiries', {
      title: `Follow ${stamp}`, accountId: own.json.data.id, sourceId: sources.json.data[0].id, categoryId: categories.json.data[0].id,
      requirement: `follow-requirement-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: new Date(Date.now() + 86400000).toISOString()
    }, executive);
    assert.equal(enquiry.status, 201, enquiry.json.message);
    ids.enquiries.push(enquiry.json.data.id);
    const follow = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE enquiry_id = $1`, [enquiry.json.data.id]);
    follow.rows.forEach((row) => ids.tasks.push(row.id));
    const history = await request(port, 'GET', `/api/tasks?enquiryId=${enquiry.json.data.id}`, undefined, executive);
    assert.equal(history.status, 200);
    assert.equal(history.json.data.length, 1);
    const crossed = await request(port, 'POST', '/api/tasks', {
      accountId: hidden.json.data.id, enquiryId: enquiry.json.data.id, title: `Cross ${stamp}`, priorityId: priority, dueAt: dueNow
    }, admin);
    assert.equal(crossed.status, 400);

    const opportunity = await request(port, 'POST', '/api/opportunities', {
      accountId: own.json.data.id, title: `Closed ${stamp}`, expectedValue: '100', probability: 10, expectedCloseDate: '2099-06-15', nextActionWaivedReason: 'Phase F does not need a follow-up'
    }, executive);
    assert.equal(opportunity.status, 201, opportunity.json.message);
    ids.opportunities.push(opportunity.json.data.id);
    const lost = await request(port, 'PATCH', `/api/opportunities/${opportunity.json.data.id}/stage`, {
      stageCode: 'LOST', lossReasonId: lossReason, closureNote: 'The buyer chose another supplier.'
    }, executive);
    assert.equal(lost.status, 200, lost.json.message);
    await pool.query(`UPDATE opportunities SET next_follow_up_at = CURRENT_TIMESTAMP - INTERVAL '1 day', next_action_waived_reason = NULL WHERE id = $1`, [opportunity.json.data.id]);
    await dispatchDueReminders();
    const closedReminder = await pool.query(`SELECT id FROM notifications WHERE entity_type = 'opportunity' AND entity_id = $1 AND reminder_status IN ('PENDING', 'SNOOZED')`, [opportunity.json.data.id]);
    assert.equal(closedReminder.rowCount, 0);

    const planned = new Date(Date.now() + 86400000).toISOString();
    const visit = await request(port, 'POST', '/api/visits', { mode: 'PLAN', accountId: own.json.data.id, visitType: 'SITE', plannedAt: planned }, executive);
    assert.equal(visit.status, 201, visit.json.message);
    ids.visits.push(visit.json.data.id);
    assert.equal((await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-in`, {}, executive)).status, 200);
    const done = await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-out`, { outcome: 'Site checked', nextAction: 'Send the notes' }, executive);
    assert.equal(done.status, 200, done.json.message);
    const timeline = await request(port, 'GET', `/api/activities?accountId=${own.json.data.id}`, undefined, executive);
    assert.equal(timeline.status, 200);
    const visitRows = timeline.json.data.filter((row: { id: string; recordKind: string }) => row.id === visit.json.data.id);
    assert.equal(visitRows.length, 1);
    assert.equal(visitRows[0].recordKind, 'visit');
    const copied = await pool.query(`SELECT id FROM activities WHERE id = $1`, [visit.json.data.id]);
    assert.equal(copied.rowCount, 0);
    const serviceTimeline = await request(port, 'GET', `/api/activities?accountId=${own.json.data.id}`, undefined, service);
    assert.equal(serviceTimeline.json.data.some((row: { id: string }) => row.id === visit.json.data.id), false);

    const dashboard = await request(port, 'GET', '/api/dashboard/stats', undefined, executive);
    assert.equal(dashboard.status, 200);
    assert.equal(typeof dashboard.json.data.myOpenTasks, 'number');
    assert.equal(typeof dashboard.json.data.dueTodayTasks, 'number');
    const serviceDashboard = await request(port, 'GET', '/api/dashboard/stats', undefined, service);
    assert.equal(serviceDashboard.json.data.sales, null);
    assert.equal(typeof serviceDashboard.json.data.myOpenTasks, 'number');
    const report = await request(port, 'GET', '/api/reports/summary', undefined, executive);
    assert.ok(Array.isArray(report.json.data.sales.taskStatuses));
    assert.ok(report.json.data.sales.followUps);
    const serviceReport = await request(port, 'GET', '/api/reports/summary', undefined, service);
    assert.equal(serviceReport.json.data.sales, null);
    assert.ok(Array.isArray(serviceReport.json.data.work.taskStatuses));
  } finally {
    server.close();
  }
});
