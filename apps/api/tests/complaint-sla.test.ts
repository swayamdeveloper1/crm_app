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

const ids = { accounts: [] as string[], complaints: [] as string[], users: [] as string[], teams: [] as string[] };

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  await clear('DELETE FROM complaint_sla_notices WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaint_events WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaints WHERE id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await clear('DELETE FROM teams WHERE id = ANY($1::uuid[])', ids.teams);
  await pool.end();
});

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
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode || 0, json: raw ? JSON.parse(raw) : {} });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('complaint SLA clocks, alerts, and closure', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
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
    const priorities = await pool.query<{ id: string; code: string; response_hours: number; resolution_hours: number }>('SELECT id, code, response_hours, resolution_hours FROM complaint_priorities');
    const byCode = new Map(priorities.rows.map((row) => [row.code, row]));
    const categoryId = lists.json.data.complaint_categories[0].id;
    const account = await request(port, 'POST', '/api/accounts', { legalName: `Sla Test ${stamp}`, displayName: `Sla Test ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const outside = await request(port, 'POST', '/api/accounts', { legalName: `Sla Outside ${stamp}`, displayName: `Sla Outside ${stamp}` }, admin);
    assert.equal(outside.status, 201, outside.json.message);
    ids.accounts.push(outside.json.data.id);
    const other = await request(port, 'POST', '/api/users', { name: `Sla Engineer ${stamp}`, email: `sla.engineer.${stamp}@crmtest.local`, password: 'TempPass123', roleCodes: ['SERVICE_EXECUTIVE'] }, admin);
    assert.equal(other.status, 201, other.json.message);
    ids.users.push(other.json.data.id);

    const openComplaint = async (priorityId: string, subject: string, token = service) => {
      const created = await request(port, 'POST', '/api/complaints', {
        accountId: account.json.data.id, categoryId, priorityId, subject, description: 'SLA clock check for this complaint.', receivedDate: '2026-11-18'
      }, token);
      assert.equal(created.status, 201, created.json.message);
      ids.complaints.push(created.json.data.id);
      return created.json.data.id as string;
    };

    for (const code of ['LOW', 'NORMAL', 'HIGH', 'URGENT']) {
      const priority = byCode.get(code)!;
      const id = await openComplaint(priority.id, `Sla ${code} ${stamp}`);
      const detail = await request(port, 'GET', `/api/complaints/${id}`, undefined, service);
      const createdAt = new Date(detail.json.data.createdAt).getTime();
      const responseAt = new Date(detail.json.data.responseDeadline).getTime();
      const resolutionAt = new Date(detail.json.data.resolutionDeadline).getTime();
      assert.ok(Math.abs(responseAt - createdAt - priority.response_hours * 3600000) < 2000, code);
      assert.ok(Math.abs(resolutionAt - createdAt - priority.resolution_hours * 3600000) < 2000, code);
      assert.equal(detail.json.data.firstResponseAt, null);
    }

    const tracked = await openComplaint(byCode.get('URGENT')!.id, `Sla Tracked ${stamp}`);
    const started = await request(port, 'PATCH', `/api/complaints/${tracked}/status`, { status: 'IN_PROGRESS', note: 'Work has started.' }, service);
    assert.equal(started.status, 200, started.json.message);
    const responded = await request(port, 'GET', `/api/complaints/${tracked}`, undefined, service);
    const firstResponse = responded.json.data.firstResponseAt;
    assert.ok(firstResponse);
    assert.equal(responded.json.data.responseState, 'met');
    assert.equal((await request(port, 'PATCH', `/api/complaints/${tracked}/status`, { status: 'WAITING', note: 'Waiting for the site key.' }, service)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${tracked}/status`, { status: 'IN_PROGRESS', note: 'The site is open again.' }, service)).status, 200);
    const again = await request(port, 'GET', `/api/complaints/${tracked}`, undefined, service);
    assert.equal(new Date(again.json.data.firstResponseAt).toISOString(), new Date(firstResponse).toISOString());
    const paused = await pool.query<{ sla_paused_seconds: number }>('SELECT sla_paused_seconds FROM complaints WHERE id = $1', [tracked]);
    assert.ok(paused.rows[0].sla_paused_seconds >= 0);

    const waiting = await openComplaint(byCode.get('URGENT')!.id, `Sla Waiting ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${waiting}/status`, { status: 'IN_PROGRESS', note: 'Started before the wait.' }, service)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${waiting}/status`, { status: 'WAITING', note: 'Waiting for a replacement part.' }, service)).status, 200);
    await pool.query(`UPDATE complaints SET created_at = CURRENT_TIMESTAMP - INTERVAL '23 hours', waiting_started_at = CURRENT_TIMESTAMP - INTERVAL '2 hours' WHERE id = $1`, [waiting]);
    const pausedView = await request(port, 'GET', `/api/complaints/${waiting}`, undefined, service);
    assert.notEqual(pausedView.json.data.resolutionState, 'breached');
    assert.equal((await request(port, 'PATCH', `/api/complaints/${waiting}/status`, { status: 'IN_PROGRESS', note: 'The part has arrived.' }, service)).status, 200);
    const resumed = await pool.query<{ sla_paused_seconds: number }>('SELECT sla_paused_seconds FROM complaints WHERE id = $1', [waiting]);
    assert.ok(resumed.rows[0].sla_paused_seconds >= 7000);

    const warn = await openComplaint(byCode.get('URGENT')!.id, `Sla Warn ${stamp}`);
    await pool.query(`UPDATE complaints SET team_id = NULL, created_at = CURRENT_TIMESTAMP - INTERVAL '3 hours 30 minutes' WHERE id = $1`, [warn]);
    await dispatchDueReminders();
    const warnNotices = await pool.query<{ kind: string }>('SELECT kind FROM complaint_sla_notices WHERE complaint_id = $1 ORDER BY kind', [warn]);
    assert.deepEqual(warnNotices.rows.map((row) => row.kind), ['response_warning']);

    const late = await openComplaint(byCode.get('URGENT')!.id, `Sla Late ${stamp}`);
    await pool.query(`UPDATE complaints SET team_id = NULL, created_at = CURRENT_TIMESTAMP - INTERVAL '6 hours' WHERE id = $1`, [late]);
    await dispatchDueReminders();
    const lateNotices = await pool.query<{ kind: string }>('SELECT kind FROM complaint_sla_notices WHERE complaint_id = $1 ORDER BY kind', [late]);
    assert.deepEqual(lateNotices.rows.map((row) => row.kind), ['response_breach']);

    const resolutionWarn = await openComplaint(byCode.get('URGENT')!.id, `Sla Resolve Soon ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${resolutionWarn}/status`, { status: 'IN_PROGRESS', note: 'Response is recorded.' }, service)).status, 200);
    await pool.query(`UPDATE complaints SET team_id = NULL, created_at = CURRENT_TIMESTAMP - INTERVAL '21 hours' WHERE id = $1`, [resolutionWarn]);
    await dispatchDueReminders();
    const resolutionNotices = await pool.query<{ kind: string }>('SELECT kind FROM complaint_sla_notices WHERE complaint_id = $1 ORDER BY kind', [resolutionWarn]);
    assert.deepEqual(resolutionNotices.rows.map((row) => row.kind), ['resolution_warning']);

    const team = await pool.query<{ id: string }>(`INSERT INTO teams (name, manager_user_id) VALUES ($1, $2) RETURNING id`, [`Sla Team ${stamp}`, userIds.get('SALES_MANAGER')]);
    ids.teams.push(team.rows[0].id);
    const managed = await openComplaint(byCode.get('URGENT')!.id, `Sla Managed ${stamp}`);
    await pool.query('UPDATE complaints SET team_id = $2, created_at = CURRENT_TIMESTAMP - INTERVAL \'6 hours\' WHERE id = $1', [managed, team.rows[0].id]);
    await dispatchDueReminders();
    const managedNotes = await pool.query<{ user_id: string }>('SELECT user_id FROM notifications WHERE entity_id = $1 AND kind = $2 ORDER BY user_id', [managed, 'complaint.sla.response_breach']);
    assert.deepEqual(managedNotes.rows.map((row) => row.user_id).sort(), [userIds.get('SALES_MANAGER'), userIds.get('SERVICE_EXECUTIVE')].sort());

    const same = await openComplaint(byCode.get('URGENT')!.id, `Sla Same Person ${stamp}`);
    await pool.query('UPDATE teams SET manager_user_id = $2 WHERE id = $1', [team.rows[0].id, userIds.get('SERVICE_EXECUTIVE')]);
    await pool.query('UPDATE complaints SET team_id = $2, created_at = CURRENT_TIMESTAMP - INTERVAL \'6 hours\' WHERE id = $1', [same, team.rows[0].id]);
    await dispatchDueReminders();
    const sameNotes = await pool.query('SELECT user_id FROM notifications WHERE entity_id = $1 AND kind = $2', [same, 'complaint.sla.response_breach']);
    assert.equal(sameNotes.rowCount, 1);
    assert.equal(sameNotes.rows[0].user_id, userIds.get('SERVICE_EXECUTIVE'));

    const moved = await openComplaint(byCode.get('URGENT')!.id, `Sla Reassign ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${moved}/assignee`, { assigneeUserId: other.json.data.id }, admin)).status, 200);
    await pool.query(`UPDATE complaints SET team_id = NULL, created_at = CURRENT_TIMESTAMP - INTERVAL '6 hours' WHERE id = $1`, [moved]);
    await dispatchDueReminders();
    const movedNotes = await pool.query<{ user_id: string }>('SELECT user_id FROM notifications WHERE entity_id = $1 AND kind = $2', [moved, 'complaint.sla.response_breach']);
    assert.deepEqual(movedNotes.rows.map((row) => row.user_id), [other.json.data.id]);

    const duplicate = await openComplaint(byCode.get('URGENT')!.id, `Sla Duplicate ${stamp}`);
    await pool.query(`UPDATE complaints SET team_id = NULL, created_at = CURRENT_TIMESTAMP - INTERVAL '6 hours' WHERE id = $1`, [duplicate]);
    await Promise.all([dispatchDueReminders(), dispatchDueReminders()]);
    const duplicateNotices = await pool.query('SELECT kind FROM complaint_sla_notices WHERE complaint_id = $1 AND kind = $2', [duplicate, 'response_breach']);
    assert.equal(duplicateNotices.rowCount, 1);
    await dispatchDueReminders();
    const stillOne = await pool.query('SELECT kind FROM complaint_sla_notices WHERE complaint_id = $1 AND kind = $2', [duplicate, 'response_breach']);
    assert.equal(stillOne.rowCount, 1);

    const closed = await openComplaint(byCode.get('NORMAL')!.id, `Sla Close ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${closed}/status`, { status: 'IN_PROGRESS', note: 'Inspection started.' }, service)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${closed}/status`, { status: 'RESOLVED', note: 'The fault was corrected.' }, service)).status, 200);
    const resolved = await request(port, 'GET', `/api/complaints/${closed}`, undefined, service);
    const resolvedAt = resolved.json.data.firstResolvedAt;
    const ownResponse = resolved.json.data.firstResponseAt;
    assert.ok(resolvedAt);
    assert.equal(resolved.json.data.resolutionState, 'met');
    assert.equal((await request(port, 'PATCH', `/api/complaints/${closed}/status`, { status: 'CLOSURE_REQUESTED', note: 'The repair is complete and ready for review.' }, service)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${closed}/status`, { status: 'CLOSED', note: 'Confirmed by administration.' }, service)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${closed}/status`, { status: 'CLOSED', note: 'Confirmed by administration.' }, admin)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${closed}/status`, { status: 'REOPENED', note: 'The fault returned.' }, admin)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${closed}/status`, { status: 'IN_PROGRESS', note: 'Checking the fault again.' }, service)).status, 200);
    const reopened = await request(port, 'GET', `/api/complaints/${closed}`, undefined, admin);
    assert.equal(new Date(reopened.json.data.firstResponseAt).toISOString(), new Date(ownResponse).toISOString());
    assert.equal(new Date(reopened.json.data.firstResolvedAt).toISOString(), new Date(resolvedAt).toISOString());
    await pool.query(`UPDATE complaints SET created_at = CURRENT_TIMESTAMP - INTERVAL '80 hours' WHERE id = $1`, [closed]);
    await dispatchDueReminders();
    const afterClose = await pool.query('SELECT kind FROM complaint_sla_notices WHERE complaint_id = $1', [closed]);
    assert.equal(afterClose.rowCount, 0);

    const hidden = await request(port, 'POST', '/api/complaints', {
      accountId: outside.json.data.id, categoryId, priorityId: byCode.get('LOW')!.id, assigneeUserId: other.json.data.id,
      subject: `Sla Hidden ${stamp}`, description: 'This complaint belongs to another account.', receivedDate: '2026-11-18'
    }, admin);
    assert.equal(hidden.status, 201, hidden.json.message);
    ids.complaints.push(hidden.json.data.id);
    assert.equal((await request(port, 'GET', `/api/complaints/${hidden.json.data.id}`, undefined, service)).status, 404);
    assert.equal((await request(port, 'GET', `/api/complaints/${tracked}`, undefined, executive)).status, 200);
    const report = await request(port, 'GET', '/api/reports/summary', undefined, executive);
    assert.equal(report.status, 200);
    assert.ok(report.json.data.service.priorities.length >= 1);
    const future = await request(port, 'GET', '/api/reports/summary?from=2099-01-01&to=2099-01-31', undefined, executive);
    assert.equal(future.json.data.service.open, 0);
  } finally {
    server.close();
  }
});
