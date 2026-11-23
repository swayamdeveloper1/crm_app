import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import './dbGuard';
import app from '../src/app';
import { pool } from '../src/config/database';
import { resetMemoryRateLimitStore } from '../src/middleware/rateLimit';
import { dispatchDueReminders } from '../src/modules/pipeline/pipeline.service';
import { closeUserStreams, publishNotification, subscribe } from '../src/modules/pipeline/notificationHub';
import { snoozeUntil } from '../src/modules/pipeline/reminders';
const ids = { accounts: [] as string[], enquiries: [] as string[], tasks: [] as string[], opportunities: [] as string[], quotations: [] as string[] };
const results: string[] = [];

function pass(name: string) { results.push(`PASS ${name}`); }
function fail(name: string, error: unknown) { results.push(`FAIL ${name} ${error instanceof Error ? error.message : String(error)}`); }

type Login = { email: string; password: string; role: string };
type Json = { message?: string; data?: any };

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
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode || 0, json: text && text.startsWith('{') ? JSON.parse(text) : {} });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function check(name: string, fn: () => void) {
  try { fn(); pass(name); } catch (error) { fail(name, error); }
}
async function checkAsync(name: string, fn: () => Promise<void>) {
  try { await fn(); pass(name); } catch (error) { fail(name, error); }
}

check('10m snooze offset', () => {
  const now = new Date('2026-06-15T08:00:00.000Z');
  assert.equal(snoozeUntil('10m', now, 'Asia/Dubai').toISOString(), '2026-06-15T08:10:00.000Z');
});
check('30m snooze offset', () => {
  const now = new Date('2026-06-15T08:00:00.000Z');
  assert.equal(snoozeUntil('30m', now, 'Asia/Dubai').toISOString(), '2026-06-15T08:30:00.000Z');
});
check('1h snooze offset', () => {
  const now = new Date('2026-06-15T08:00:00.000Z');
  assert.equal(snoozeUntil('1h', now, 'Asia/Dubai').toISOString(), '2026-06-15T09:00:00.000Z');
});
check('tomorrow before Dubai midnight', () => {
  assert.equal(snoozeUntil('tomorrow', new Date('2026-11-19T19:59:00.000Z'), 'Asia/Dubai').toISOString(), '2026-11-20T05:00:00.000Z');
});
check('tomorrow after Dubai midnight', () => {
  assert.equal(snoozeUntil('tomorrow', new Date('2026-11-19T20:01:00.000Z'), 'Asia/Dubai').toISOString(), '2026-11-21T05:00:00.000Z');
});
check('Dubai summer and winter stay at 09:00 plus four', () => {
  assert.equal(snoozeUntil('tomorrow', new Date('2026-07-15T20:30:00.000Z'), 'Asia/Dubai').toISOString(), '2026-07-17T05:00:00.000Z');
  assert.equal(snoozeUntil('tomorrow', new Date('2026-01-15T20:30:00.000Z'), 'Asia/Dubai').toISOString(), '2026-01-17T05:00:00.000Z');
});
check('US daylight boundary uses the next local morning', () => {
  assert.equal(snoozeUntil('tomorrow', new Date('2026-03-07T17:00:00.000Z'), 'America/New_York').toISOString(), '2026-03-08T13:00:00.000Z');
  assert.equal(snoozeUntil('tomorrow', new Date('2026-01-15T17:00:00.000Z'), 'America/New_York').toISOString(), '2026-01-16T14:00:00.000Z');
});

async function main() {
const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
resetMemoryRateLimitStore();
const server = http.createServer(app);
const port = await listen(server);
const stamp = Date.now();
try {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  const zone = await pool.query<{ timezone: string }>('SELECT timezone FROM organization_profile LIMIT 1');
  check('organization timezone is Asia/Dubai', () => assert.equal(zone.rows[0].timezone, 'Asia/Dubai'));
  const worker = fs.readFileSync(path.resolve(__dirname, '../../worker/src/index.ts'), 'utf8');
  const serviceSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/pipeline/pipeline.service.ts'), 'utf8');
  check('worker and API call the same reminder function', () => {
    assert.match(worker, /dispatchDueReminders/);
    assert.match(serviceSource, /runDueReminders\(\)/);
  });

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
  const manager = tokens.get('SALES_MANAGER')!;
  const service = tokens.get('SERVICE_EXECUTIVE')!;
  const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
  const priorityId = lists.json.data.task_priorities[0].id;
  const account = await request(port, 'POST', '/api/accounts', { legalName: `Verify ${stamp}`, displayName: `Verify ${stamp}` }, executive);
  assert.equal(account.status, 201, account.json.message);
  ids.accounts.push(account.json.data.id);

  const makeTask = async (title: string, dueAt: string) => {
    const created = await request(port, 'POST', '/api/tasks', {
      title, accountId: account.json.data.id, priorityId, dueAt, assigneeUserId: userIds.get('SALES_EXECUTIVE')
    }, admin);
    assert.equal(created.status, 201, created.json.message);
    ids.tasks.push(created.json.data.id);
    return created.json.data.id as string;
  };

  const overdueId = await makeTask(`Verify overdue ${stamp}`, new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString());
  await dispatchDueReminders();
  await dispatchDueReminders();
  const overdue = await pool.query<{ id: string; user_id: string }>(`SELECT id, user_id FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue' AND reminder_status = 'PENDING'`, [overdueId]);
  check('one overdue reminder for the assignee', () => {
    assert.equal(overdue.rowCount, 1);
    assert.equal(overdue.rows[0].user_id, userIds.get('SALES_EXECUTIVE'));
  });
  await Promise.all([dispatchDueReminders(), dispatchDueReminders()]);
  await checkAsync('concurrent scheduler runs stay unique', async () => {
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [overdueId])).rowCount, 1);
  });

  const reminderId = overdue.rows[0].id;
  for (const choice of ['10m', '30m', '1h', 'tomorrow'] as const) {
    const before = Date.now();
    const response = await request(port, 'POST', `/api/notifications/${reminderId}/snooze`, { until: choice }, executive);
    const stored = await pool.query<{ snooze_until: Date; reminder_status: string }>(`SELECT snooze_until, reminder_status FROM notifications WHERE id = $1`, [reminderId]);
    const expected = snoozeUntil(choice, new Date(before), 'Asia/Dubai').getTime();
    const actual = new Date(stored.rows[0].snooze_until).getTime();
    check(`snooze ${choice} persists near the calculated time`, () => {
      assert.equal(response.status, 200, response.json.message);
      assert.equal(stored.rows[0].reminder_status, 'SNOOZED');
      assert.ok(Math.abs(actual - expected) < 5000, `${actual} vs ${expected}`);
    });
    const hidden = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
    check(`snoozed ${choice} stays hidden`, () => {
      assert.equal(hidden.json.data.reminders.some((row: { id: string }) => row.id === reminderId), false);
    });
  }
  await pool.query(`UPDATE notifications SET snooze_until = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE id = $1`, [reminderId]);
  const eligible = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
  check('expired snooze becomes eligible', () => {
    assert.equal(eligible.json.data.reminders.some((row: { id: string }) => row.id === reminderId), true);
  });
  const unreadBefore = eligible.json.data.unread as number;
  const acked = await request(port, 'POST', `/api/notifications/${reminderId}/acknowledge`, {}, executive);
  const afterAck = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
  check('acknowledge hides the popup and keeps it unread', () => {
    assert.equal(acked.status, 200);
    assert.equal(afterAck.json.data.reminders.some((row: { id: string }) => row.id === reminderId), false);
    assert.equal(afterAck.json.data.unread, unreadBefore);
  });
  const read = await request(port, 'POST', `/api/notifications/${reminderId}/read`, {}, executive);
  const afterRead = await request(port, 'GET', '/api/notifications/summary', undefined, executive);
  check('mark read lowers the unread count', () => {
    assert.equal(read.status, 200);
    assert.equal(afterRead.json.data.unread, unreadBefore - 1);
  });
  await checkAsync('another user cannot snooze or acknowledge', async () => {
    assert.equal((await request(port, 'POST', `/api/notifications/${reminderId}/snooze`, { until: '10m' }, manager)).status, 404);
    assert.equal((await request(port, 'POST', `/api/notifications/${reminderId}/acknowledge`, {}, service)).status, 404);
    assert.equal((await request(port, 'GET', '/api/notifications?page=1&pageSize=1', undefined, executive)).status, 200);
  });

  const cancelId = await makeTask(`Verify cancel ${stamp}`, new Date(Date.now() - 60 * 60 * 1000).toISOString());
  await dispatchDueReminders();
  assert.equal((await request(port, 'PATCH', `/api/tasks/${cancelId}/status`, { status: 'CANCELLED' }, admin)).status, 200);
  await dispatchDueReminders();
  const cancelled = await pool.query<{ reminder_status: string; stop_reason: string }>(`SELECT reminder_status, stop_reason FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [cancelId]);
  check('cancelled task stops its reminder', () => {
    assert.equal(cancelled.rows[0].reminder_status, 'STOPPED');
    assert.equal(cancelled.rows[0].stop_reason, 'CANCELLED');
  });

  const sources = await request(port, 'GET', '/api/enquiries/sources', undefined, executive);
  const categories = await request(port, 'GET', '/api/enquiries/categories', undefined, executive);
  const past = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const enquiry = await request(port, 'POST', '/api/enquiries', {
    title: `Verify enquiry ${stamp}`, accountId: account.json.data.id, sourceId: sources.json.data[0].id, categoryId: categories.json.data[0].id,
    requirement: `verify-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: past
  }, executive);
  assert.equal(enquiry.status, 201, enquiry.json.message);
  ids.enquiries.push(enquiry.json.data.id);
  const follow = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE enquiry_id = $1`, [enquiry.json.data.id]);
  follow.rows.forEach((row) => ids.tasks.push(row.id));
  await dispatchDueReminders();
  await dispatchDueReminders();
  await checkAsync('open enquiry follow-up creates one task reminder and no enquiry reminder', async () => {
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [follow.rows[0].id])).rowCount, 1);
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind LIKE 'enquiry.%'`, [enquiry.json.data.id])).rowCount, 0);
  });
  assert.equal((await request(port, 'PATCH', `/api/tasks/${follow.rows[0].id}/status`, { status: 'COMPLETED' }, executive)).status, 200);
  await dispatchDueReminders();
  await checkAsync('completed follow-up stops and the enquiry gets one reminder', async () => {
    assert.equal((await pool.query<{ reminder_status: string }>(`SELECT reminder_status FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [follow.rows[0].id])).rows[0].reminder_status, 'STOPPED');
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'enquiry.overdue' AND user_id = $2`, [enquiry.json.data.id, userIds.get('SALES_EXECUTIVE')])).rowCount, 1);
  });

  for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${enquiry.json.data.id}/status`, { status }, executive)).status, 200);
  const converted = await request(port, 'POST', `/api/opportunities/from-enquiry/${enquiry.json.data.id}`, {}, executive);
  assert.equal(converted.status, 201, converted.json.message);
  ids.opportunities.push(converted.json.data.id);
  const opportunityTask = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE opportunity_id = $1 AND status IN ('OPEN','IN_PROGRESS')`, [converted.json.data.id]);
  opportunityTask.rows.forEach((row) => ids.tasks.push(row.id));
  if (opportunityTask.rows[0]) {
    assert.equal((await request(port, 'PATCH', `/api/tasks/${opportunityTask.rows[0].id}/status`, { status: 'COMPLETED' }, executive)).status, 200);
  }
  await pool.query(`UPDATE opportunities SET next_follow_up_at = CURRENT_TIMESTAMP - INTERVAL '2 hours', next_action_waived_reason = NULL WHERE id = $1`, [converted.json.data.id]);
  await dispatchDueReminders();
  await dispatchDueReminders();
  await checkAsync('open opportunity follow-up creates one reminder for its owner', async () => {
    const rows = await pool.query<{ user_id: string }>(`SELECT user_id FROM notifications WHERE entity_id = $1 AND kind = 'opportunity.overdue'`, [converted.json.data.id]);
    assert.equal(rows.rowCount, 1);
    assert.equal(rows.rows[0].user_id, userIds.get('SALES_EXECUTIVE'));
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'opportunity.overdue' AND user_id = $2`, [converted.json.data.id, userIds.get('SERVICE_EXECUTIVE')])).rowCount, 0);
  });

  const activeId = await makeTask(`Verify active ${stamp}`, new Date(Date.now() - 30 * 60 * 1000).toISOString());
  await dispatchDueReminders();
  const beforeDeactivate = await pool.query<{ reminder_status: string }>(`SELECT reminder_status FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [activeId]);
  assert.equal((await request(port, 'PATCH', `/api/accounts/${account.json.data.id}/deactivate`, {}, admin)).status, 200);
  await dispatchDueReminders();
  const afterDeactivate = await pool.query<{ reminder_status: string; stop_reason: string | null }>(`SELECT reminder_status, stop_reason FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue'`, [activeId]);
  check('deactivated account stops the task reminder', () => {
    assert.equal(beforeDeactivate.rows[0].reminder_status, 'PENDING');
    assert.equal(afterDeactivate.rows[0].reminder_status, 'STOPPED');
    assert.equal(afterDeactivate.rows[0].stop_reason, 'INACTIVE');
  });

  const got = { a: 0, b: 0, closed: false };
  const salesId = userIds.get('SALES_EXECUTIVE')!;
  const managerId = userIds.get('SALES_MANAGER')!;
  const stopA = subscribe(salesId, () => { got.a += 1; }, () => { got.closed = true; });
  const stopB = subscribe(managerId, () => { got.b += 1; }, () => undefined);
  publishNotification(salesId);
  closeUserStreams(salesId);
  stopA();
  stopB();
  check('stream events stay with the recipient and logout closes that stream', () => {
    assert.equal(got.a, 1);
    assert.equal(got.b, 0);
    assert.equal(got.closed, true);
  });

  const page = await request(port, 'GET', '/api/notifications?page=1&pageSize=1', undefined, executive);
  check('paged list still returns one item and a total', () => {
    assert.equal(page.status, 200);
    assert.equal(page.json.data.items.length, 1);
    assert.equal(typeof page.json.data.total, 'number');
  });
  const all = await request(port, 'POST', '/api/notifications/read-all', {}, executive);
  check('mark all read still succeeds', () => assert.equal(all.status, 200));
} catch (error) {
  fail('verification run', error);
} finally {
  const clear = async (sql: string, values: string[]) => { if (values.length) await pool.query(sql, [values]); };
  const entities = [...ids.tasks, ...ids.enquiries, ...ids.opportunities];
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', entities);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[])', ids.tasks);
  await clear('UPDATE enquiries SET opportunity_id = NULL WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM enquiries WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  server.close();
  await pool.end();
  console.log(results.join('\n'));
  if (results.some((line) => line.startsWith('FAIL'))) process.exitCode = 1;
}
}

main();
