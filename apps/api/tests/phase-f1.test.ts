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
  contacts: [] as string[],
  projects: [] as string[],
  tasks: [] as string[],
  activities: [] as string[],
  visits: [] as string[]
};

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  const parents = [...ids.tasks, ...ids.visits, ...ids.activities, ...ids.accounts];
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', parents);
  await clear('DELETE FROM activities WHERE id = ANY($1::uuid[]) OR account_id = ANY($1::uuid[])', [...ids.activities, ...ids.accounts]);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[]) OR account_id = ANY($1::uuid[])', [...ids.tasks, ...ids.accounts]);
  await clear('DELETE FROM visits WHERE id = ANY($1::uuid[])', ids.visits);
  await clear('DELETE FROM projects WHERE id = ANY($1::uuid[])', ids.projects);
  await clear('DELETE FROM contacts WHERE id = ANY($1::uuid[])', ids.contacts);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any; pagination?: { page: number; pageSize: number; total: number; totalPages: number } };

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

test('task pages, timelines, and reminder reassignment stay scoped', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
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
    const noteType = (await pool.query<{ id: string }>(`SELECT id FROM activity_types WHERE code = 'NOTE'`)).rows[0].id;
    assert.equal((await pool.query(`SELECT id FROM activity_types WHERE code = 'FOLLOW_UP'`)).rowCount, 0);

    const own = await request(port, 'POST', '/api/accounts', { legalName: `Page Test ${stamp}`, displayName: `Page Test ${stamp}` }, executive);
    assert.equal(own.status, 201, own.json.message);
    ids.accounts.push(own.json.data.id);
    const hidden = await request(port, 'POST', '/api/accounts', { legalName: `Page Hidden ${stamp}`, displayName: `Page Hidden ${stamp}` }, admin);
    assert.equal(hidden.status, 201, hidden.json.message);
    ids.accounts.push(hidden.json.data.id);
    const due = new Date().toISOString();
    const titles = [`Page F1 alpha ${stamp}`, `Page F1 beta ${stamp}`, `Page F1 gamma ${stamp}`];
    for (const title of titles) {
      const created = await request(port, 'POST', '/api/tasks', { accountId: own.json.data.id, title, priorityId: priority, dueAt: due }, executive);
      assert.equal(created.status, 201, created.json.message);
      ids.tasks.push(created.json.data.id);
    }
    const privateTask = await request(port, 'POST', '/api/tasks', {
      accountId: hidden.json.data.id, title: `Page F1 hidden ${stamp}`, priorityId: priority, dueAt: due, assigneeUserId: users.get('ADMIN')
    }, admin);
    assert.equal(privateTask.status, 201, privateTask.json.message);
    ids.tasks.push(privateTask.json.data.id);

    const first = await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1 alpha ${stamp}`)}&pageSize=1&page=1`, undefined, executive);
    assert.equal(first.status, 200);
    assert.equal(first.json.data.length, 1);
    assert.equal(first.json.pagination?.total, 1);
    assert.equal(first.json.pagination?.totalPages, 1);
    assert.equal(first.json.pagination?.pageSize, 1);
    const search = await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1`)}&pageSize=2&page=1`, undefined, executive);
    assert.equal(search.json.pagination?.total, 3);
    assert.equal(search.json.pagination?.totalPages, 2);
    assert.equal(search.json.data.length, 2);
    const second = await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1`)}&pageSize=2&page=2`, undefined, executive);
    assert.equal(second.json.data.length, 1);
    assert.equal(second.json.pagination?.page, 2);
    const past = await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1`)}&pageSize=2&page=9`, undefined, executive);
    assert.equal(past.json.data.length, 0);
    assert.equal(past.json.pagination?.total, 3);
    const capped = await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1`)}&pageSize=500`, undefined, executive);
    assert.equal(capped.json.pagination?.pageSize, 100);
    assert.equal(capped.json.data.length, 3);
    const defaults = await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1`)}&pageSize=0&page=0`, undefined, executive);
    assert.equal(defaults.json.pagination?.page, 1);
    assert.equal(defaults.json.pagination?.pageSize, 25);
    const filtered = await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1`)}&status=OPEN&priorityId=${priority}&assigneeId=${users.get('SALES_EXECUTIVE')}&pageSize=1&page=2`, undefined, executive);
    assert.equal(filtered.json.pagination?.total, 3);
    assert.equal(filtered.json.data.length, 1);
    assert.equal((await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1 hidden ${stamp}`)}`, undefined, manager)).json.pagination?.total, 0);
    assert.equal((await request(port, 'GET', `/api/tasks/${privateTask.json.data.id}`, undefined, executive)).status, 404);
    assert.equal((await request(port, 'GET', `/api/tasks?q=${encodeURIComponent(`Page F1`)}`, undefined, service)).json.pagination?.total, 0);
    const stats = await request(port, 'GET', '/api/dashboard/stats', undefined, executive);
    assert.ok(stats.json.data.myOpenTasks >= 3);
    const report = await request(port, 'GET', '/api/reports/summary', undefined, executive);
    const openCount = (report.json.data.sales.taskStatuses as Array<{ status: string; count: number }>).find((row) => row.status === 'OPEN')?.count ?? 0;
    assert.ok(openCount >= 3);

    const contact = await request(port, 'POST', '/api/contacts', { fullName: `Page Contact ${stamp}`, accountId: own.json.data.id }, executive);
    const other = await request(port, 'POST', '/api/contacts', { fullName: `Page Other ${stamp}`, accountId: own.json.data.id }, executive);
    assert.equal(contact.status, 201, contact.json.message);
    ids.contacts.push(contact.json.data.id, other.json.data.id);
    const earlier = new Date(Date.now() - 3600000).toISOString();
    const later = new Date().toISOString();
    const firstActivity = await request(port, 'POST', '/api/activities', {
      activityTypeId: noteType, accountId: own.json.data.id, contactId: contact.json.data.id, subject: `Earlier note ${stamp}`, occurredAt: earlier
    }, executive);
    const laterActivity = await request(port, 'POST', '/api/activities', {
      activityTypeId: noteType, accountId: own.json.data.id, contactId: contact.json.data.id, subject: `Later note ${stamp}`, occurredAt: later
    }, executive);
    const otherActivity = await request(port, 'POST', '/api/activities', {
      activityTypeId: noteType, accountId: own.json.data.id, contactId: other.json.data.id, subject: `Other contact ${stamp}`, occurredAt: later
    }, executive);
    assert.equal(firstActivity.status, 201, firstActivity.json.message);
    ids.activities.push(firstActivity.json.data.id, laterActivity.json.data.id, otherActivity.json.data.id);
    const timeline = await request(port, 'GET', `/api/activities?contactId=${contact.json.data.id}`, undefined, executive);
    assert.equal(timeline.status, 200);
    assert.deepEqual(timeline.json.data.map((row: { id: string }) => row.id), [laterActivity.json.data.id, firstActivity.json.data.id]);
    assert.equal((await request(port, 'GET', `/api/activities?contactId=${contact.json.data.id}`, undefined, service)).json.data.length, 0);
    assert.equal((await request(port, 'GET', `/api/activities?contactId=${contact.json.data.id}`)).status, 401);

    const project = await request(port, 'POST', '/api/projects', { name: `Page Project ${stamp}`, accountId: own.json.data.id }, executive);
    assert.equal(project.status, 201, project.json.message);
    ids.projects.push(project.json.data.id);
    const projectActivity = await request(port, 'POST', '/api/activities', {
      activityTypeId: noteType, accountId: own.json.data.id, projectId: project.json.data.id, subject: `Project note ${stamp}`, occurredAt: earlier
    }, executive);
    assert.equal(projectActivity.status, 201, projectActivity.json.message);
    ids.activities.push(projectActivity.json.data.id);
    const visit = await request(port, 'POST', '/api/visits', {
      mode: 'PLAN', accountId: own.json.data.id, projectId: project.json.data.id, visitType: 'SITE', plannedAt: new Date(Date.now() - 60000).toISOString()
    }, executive);
    assert.equal(visit.status, 201, visit.json.message);
    ids.visits.push(visit.json.data.id);
    assert.equal((await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-in`, {}, executive)).status, 200);
    assert.equal((await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-out`, { outcome: 'Project visit checked', nextAction: 'File the notes' }, executive)).status, 200);
    const projectTimeline = await request(port, 'GET', `/api/activities?projectId=${project.json.data.id}`, undefined, admin);
    const visitRows = projectTimeline.json.data.filter((row: { id: string }) => row.id === visit.json.data.id);
    assert.equal(visitRows.length, 1);
    assert.equal(visitRows[0].recordKind, 'visit');
    assert.equal(projectTimeline.json.data.some((row: { id: string }) => row.id === projectActivity.json.data.id), true);
    assert.equal(projectTimeline.json.data.some((row: { id: string }) => row.id === laterActivity.json.data.id), false);
    assert.equal((await pool.query(`SELECT id FROM activities WHERE id = $1`, [visit.json.data.id])).rowCount, 0);
    assert.equal((await request(port, 'GET', `/api/activities?projectId=${project.json.data.id}`, undefined, service)).json.data.length, 0);

    const reminder = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Remind ${stamp}`, priorityId: priority, dueAt: new Date(Date.now() - 86400000).toISOString(), assigneeUserId: users.get('SALES_EXECUTIVE')
    }, admin);
    assert.equal(reminder.status, 201, reminder.json.message);
    ids.tasks.push(reminder.json.data.id);
    await dispatchDueReminders();
    const original = await pool.query<{ id: string; reminder_status: string }>(
      `SELECT id, reminder_status FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND user_id = $2 AND kind = 'task.overdue'`,
      [reminder.json.data.id, users.get('SALES_EXECUTIVE')]
    );
    assert.equal(original.rows[0].reminder_status, 'PENDING');
    const snoozed = await request(port, 'POST', `/api/notifications/${original.rows[0].id}/snooze`, { until: '1h' }, executive);
    assert.equal(snoozed.status, 200, snoozed.json.message);
    assert.equal((await pool.query<{ reminder_status: string }>(`SELECT reminder_status FROM notifications WHERE id = $1`, [original.rows[0].id])).rows[0].reminder_status, 'SNOOZED');
    const moved = await request(port, 'PUT', `/api/tasks/${reminder.json.data.id}`, {
      accountId: own.json.data.id, title: `Remind ${stamp}`, priorityId: priority, dueAt: new Date(Date.now() - 86400000).toISOString(), assigneeUserId: users.get('SALES_MANAGER')
    }, admin);
    assert.equal(moved.status, 200, moved.json.message);
    const stopped = await pool.query<{ reminder_status: string; stop_reason: string }>(`SELECT reminder_status, stop_reason FROM notifications WHERE id = $1`, [original.rows[0].id]);
    assert.equal(stopped.rows[0].reminder_status, 'STOPPED');
    assert.equal(stopped.rows[0].stop_reason, 'REASSIGNED');
    await Promise.all([dispatchDueReminders(), dispatchDueReminders()]);
    const active = await pool.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND kind = 'task.overdue' AND reminder_status = 'PENDING'`,
      [reminder.json.data.id]
    );
    assert.equal(active.rows.length, 1);
    assert.equal(active.rows[0].user_id, users.get('SALES_MANAGER'));
    assert.notEqual(active.rows[0].id, original.rows[0].id);
    await dispatchDueReminders();
    const stillOne = await pool.query(`SELECT id FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND kind = 'task.overdue' AND reminder_status IN ('PENDING', 'SNOOZED')`, [reminder.json.data.id]);
    assert.equal(stillOne.rowCount, 1);
    for (const assignee of [users.get('SALES_EXECUTIVE'), users.get('ADMIN'), users.get('SALES_MANAGER')]) {
      await request(port, 'PUT', `/api/tasks/${reminder.json.data.id}`, {
        accountId: own.json.data.id, title: `Remind ${stamp}`, priorityId: priority, dueAt: new Date(Date.now() - 86400000).toISOString(), assigneeUserId: assignee
      }, admin);
    }
    await dispatchDueReminders();
    const latest = await pool.query<{ user_id: string }>(
      `SELECT user_id FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND kind = 'task.overdue' AND reminder_status = 'PENDING'`,
      [reminder.json.data.id]
    );
    assert.equal(latest.rows.length, 1);
    assert.equal(latest.rows[0].user_id, users.get('SALES_MANAGER'));
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE id = $1`, [original.rows[0].id])).rowCount, 1);
    const cancelled = await request(port, 'PATCH', `/api/tasks/${reminder.json.data.id}/status`, { status: 'CANCELLED' }, admin);
    assert.equal(cancelled.status, 200, cancelled.json.message);
    await dispatchDueReminders();
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND reminder_status IN ('PENDING', 'SNOOZED')`, [reminder.json.data.id])).rowCount, 0);

    const boundary = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Boundary ${stamp}`, priorityId: priority, dueAt: due
    }, executive);
    ids.tasks.push(boundary.json.data.id);
    await pool.query(
      `UPDATE tasks SET due_at = (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE (SELECT timezone FROM organization_profile)) AT TIME ZONE (SELECT timezone FROM organization_profile)) - INTERVAL '1 minute' WHERE id = $1`,
      [boundary.json.data.id]
    );
    const tomorrow = await request(port, 'POST', '/api/tasks', {
      accountId: own.json.data.id, title: `Tomorrow ${stamp}`, priorityId: priority, dueAt: new Date(Date.now() + 2 * 86400000).toISOString()
    }, executive);
    ids.tasks.push(tomorrow.json.data.id);
    const todayList = await request(port, 'GET', `/api/tasks?due=today&q=${encodeURIComponent(String(stamp))}`, undefined, executive);
    assert.equal(todayList.json.data.some((row: { id: string }) => row.id === boundary.json.data.id), false);
    assert.equal(todayList.json.data.some((row: { id: string }) => row.id === ids.tasks[0]), true);
    const overdueList = await request(port, 'GET', `/api/tasks?overdue=true&q=${encodeURIComponent(`Boundary ${stamp}`)}`, undefined, executive);
    assert.equal(overdueList.json.data.some((row: { id: string }) => row.id === boundary.json.data.id), true);
    assert.equal((await request(port, 'PATCH', `/api/tasks/${boundary.json.data.id}/status`, { status: 'COMPLETED' }, executive)).status, 200);
    assert.equal((await request(port, 'GET', `/api/tasks?overdue=true&q=${encodeURIComponent(`Boundary ${stamp}`)}`, undefined, executive)).json.data.length, 0);
    assert.equal((await request(port, 'GET', `/api/tasks?due=today&q=${encodeURIComponent(`Tomorrow ${stamp}`)}`, undefined, executive)).json.data.length, 0);
  } finally {
    server.close();
  }
});
