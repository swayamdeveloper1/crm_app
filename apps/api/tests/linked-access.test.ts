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

const ids = {
  accounts: [] as string[],
  contacts: [] as string[],
  projects: [] as string[],
  complaints: [] as string[],
  tasks: [] as string[],
  users: [] as string[]
};

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  await clear('DELETE FROM complaint_events WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', [...ids.complaints, ...ids.tasks]);
  await clear('DELETE FROM complaints WHERE id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM contacts WHERE id = ANY($1::uuid[])', ids.contacts);
  await clear('DELETE FROM projects WHERE id = ANY($1::uuid[])', ids.projects);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any; pagination?: { total: number; page: number; pageSize: number } };

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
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

test('linked access follows assignment and account ownership', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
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
    const manager = tokens.get('SALES_MANAGER')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const categoryId = lists.json.data.complaint_categories[0].id;
    const priorityId = lists.json.data.complaint_priorities[0].id;
    const taskPriorityId = lists.json.data.task_priorities[0].id;

    const other = await request(port, 'POST', '/api/users', {
      name: `Link Test Engineer ${stamp}`,
      email: `link.engineer.${stamp}@crmtest.local`,
      password: 'TempPass123',
      roleCodes: ['SERVICE_EXECUTIVE']
    }, admin);
    assert.equal(other.status, 201, other.json.message);
    ids.users.push(other.json.data.id);

    const accountBody = (name: string, phone: string) => ({ legalName: name, displayName: name, primaryEmail: `${phone}@crmtest.local`, primaryPhone: phone });
    const owned = await request(port, 'POST', '/api/accounts', accountBody(`Link Test Owned ${stamp}`, `97100${String(stamp).slice(-5)}`), executive);
    assert.equal(owned.status, 201, owned.json.message);
    ids.accounts.push(owned.json.data.id);
    const unrelated = await request(port, 'POST', '/api/accounts', accountBody(`Link Test Unrelated ${stamp}`, `97200${String(stamp).slice(-5)}`), admin);
    assert.equal(unrelated.status, 201, unrelated.json.message);
    ids.accounts.push(unrelated.json.data.id);
    const taskAccount = await request(port, 'POST', '/api/accounts', accountBody(`Link Test Task ${stamp}`, `97300${String(stamp).slice(-5)}`), admin);
    assert.equal(taskAccount.status, 201, taskAccount.json.message);
    ids.accounts.push(taskAccount.json.data.id);

    const linkedContact = await request(port, 'POST', '/api/contacts', { fullName: `Link Test Contact ${stamp}`, accountId: owned.json.data.id }, executive);
    const hiddenContact = await request(port, 'POST', '/api/contacts', { fullName: `Link Test Hidden Contact ${stamp}`, accountId: unrelated.json.data.id }, admin);
    assert.equal(linkedContact.status, 201, linkedContact.json.message);
    assert.equal(hiddenContact.status, 201, hiddenContact.json.message);
    ids.contacts.push(linkedContact.json.data.id, hiddenContact.json.data.id);

    const linkedProject = await request(port, 'POST', '/api/projects', { name: `Link Test Project ${stamp}`, accountId: owned.json.data.id }, executive);
    const siblingProject = await request(port, 'POST', '/api/projects', { name: `Link Test Sibling ${stamp}`, accountId: owned.json.data.id }, executive);
    const hiddenProject = await request(port, 'POST', '/api/projects', { name: `Link Test Hidden Project ${stamp}`, accountId: unrelated.json.data.id }, admin);
    const taskProject = await request(port, 'POST', '/api/projects', { name: `Link Test Task Project ${stamp}`, accountId: taskAccount.json.data.id }, admin);
    for (const created of [linkedProject, siblingProject, hiddenProject, taskProject]) assert.equal(created.status, 201, created.json.message);
    ids.projects.push(linkedProject.json.data.id, siblingProject.json.data.id, hiddenProject.json.data.id, taskProject.json.data.id);

    const beforeAccounts = await request(port, 'GET', '/api/dashboard/stats', undefined, service);
    const beforeProjects = await request(port, 'GET', '/api/projects?page=1&pageSize=1', undefined, service);
    assert.equal(beforeAccounts.status, 200);
    assert.equal(beforeProjects.status, 200);

    const complaint = await request(port, 'POST', '/api/complaints', {
      accountId: owned.json.data.id, contactId: linkedContact.json.data.id, projectId: linkedProject.json.data.id,
      categoryId, priorityId, subject: `Link Test Ticket ${stamp}`, description: 'Assigned service work for the owned account.', receivedDate: '2026-11-18'
    }, service);
    assert.equal(complaint.status, 201, complaint.json.message);
    ids.complaints.push(complaint.json.data.id);

    const foreign = await request(port, 'POST', '/api/complaints', {
      accountId: unrelated.json.data.id, categoryId, priorityId, assigneeUserId: other.json.data.id,
      subject: `Link Test Foreign ${stamp}`, description: 'Assigned to a different service executive.', receivedDate: '2026-11-18'
    }, admin);
    assert.equal(foreign.status, 201, foreign.json.message);
    ids.complaints.push(foreign.json.data.id);

    const task = await request(port, 'POST', '/api/tasks', {
      accountId: taskAccount.json.data.id, projectId: taskProject.json.data.id, title: `Link Test Task ${stamp}`,
      priorityId: taskPriorityId, dueAt: '2026-12-01T10:00:00.000Z', assigneeUserId: userIds.get('SERVICE_EXECUTIVE')
    }, admin);
    assert.equal(task.status, 201, task.json.message);
    ids.tasks.push(task.json.data.id);

    assert.equal((await request(port, 'GET', `/api/accounts/${owned.json.data.id}`, undefined, service)).status, 200);
    assert.equal((await request(port, 'GET', `/api/accounts/${taskAccount.json.data.id}`, undefined, service)).status, 200);
    assert.equal((await request(port, 'GET', `/api/accounts/${unrelated.json.data.id}`, undefined, service)).status, 404);
    assert.equal((await request(port, 'PUT', `/api/accounts/${owned.json.data.id}`, accountBody(`Link Test Owned ${stamp}`, `97100${String(stamp).slice(-5)}`), service)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/accounts/${owned.json.data.id}/deactivate`, {}, service)).status, 403);

    const ownedSearch = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent(`Link Test Owned ${stamp}`)}&page=1&pageSize=1`, undefined, service);
    assert.equal(ownedSearch.status, 200);
    assert.equal(ownedSearch.json.pagination?.total, 1);
    assert.equal(ownedSearch.json.data[0].id, owned.json.data.id);
    const hiddenSearch = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent(`Link Test Unrelated ${stamp}`)}&page=1&pageSize=1`, undefined, service);
    assert.equal(hiddenSearch.status, 200);
    assert.equal(hiddenSearch.json.pagination?.total, 0);
    assert.equal(hiddenSearch.json.data.length, 0);

    assert.equal((await request(port, 'GET', `/api/contacts/${linkedContact.json.data.id}`, undefined, service)).status, 200);
    assert.equal((await request(port, 'GET', `/api/contacts/${hiddenContact.json.data.id}`, undefined, service)).status, 404);
    const contactSearch = await request(port, 'GET', `/api/contacts?q=${encodeURIComponent(`Link Test Contact ${stamp}`)}&page=1&pageSize=1`, undefined, service);
    assert.equal(contactSearch.json.pagination?.total, 1);
    const hiddenContactSearch = await request(port, 'GET', `/api/contacts?q=${encodeURIComponent(`Link Test Hidden Contact ${stamp}`)}&page=1&pageSize=1`, undefined, service);
    assert.equal(hiddenContactSearch.json.pagination?.total, 0);

    assert.equal((await request(port, 'GET', `/api/projects/${linkedProject.json.data.id}`, undefined, service)).status, 200);
    assert.equal((await request(port, 'GET', `/api/projects/${taskProject.json.data.id}`, undefined, service)).status, 200);
    assert.equal((await request(port, 'GET', `/api/projects/${siblingProject.json.data.id}`, undefined, service)).status, 404);
    assert.equal((await request(port, 'GET', `/api/projects/${hiddenProject.json.data.id}`, undefined, service)).status, 404);
    const projectSearch = await request(port, 'GET', `/api/projects?q=${encodeURIComponent(`Link Test Project ${stamp}`)}&page=1&pageSize=1`, undefined, service);
    assert.equal(projectSearch.json.pagination?.total, 1);
    assert.equal(projectSearch.json.data[0].id, linkedProject.json.data.id);
    const siblingSearch = await request(port, 'GET', `/api/projects?q=${encodeURIComponent(`Link Test Sibling ${stamp}`)}&page=1&pageSize=1`, undefined, service);
    assert.equal(siblingSearch.json.pagination?.total, 0);
    const visibleProjects = await request(port, 'GET', `/api/projects?q=${stamp}&page=1&pageSize=100`, undefined, service);
    assert.equal(visibleProjects.json.pagination?.total, 2);
    assert.deepEqual(
      (visibleProjects.json.data as Array<{ id: string }>).map((row) => row.id).sort(),
      [linkedProject.json.data.id, taskProject.json.data.id].sort()
    );

    assert.equal((await request(port, 'GET', `/api/complaints/${complaint.json.data.id}`, undefined, service)).status, 200);
    assert.equal((await request(port, 'GET', `/api/complaints/${foreign.json.data.id}`, undefined, service)).status, 404);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${complaint.json.data.id}/status`, { status: 'IN_PROGRESS', note: 'Inspection started.' }, service)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${foreign.json.data.id}/status`, { status: 'IN_PROGRESS', note: 'Should stay hidden.' }, service)).status, 404);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${complaint.json.data.id}/status`, { status: 'IN_PROGRESS', note: 'Sales cannot update service work.' }, executive)).status, 403);
    const serviceComplaints = await request(port, 'GET', '/api/complaints', undefined, service);
    assert.equal(serviceComplaints.json.data.some((row: { id: string }) => row.id === complaint.json.data.id), true);
    assert.equal(serviceComplaints.json.data.some((row: { id: string }) => row.id === foreign.json.data.id), false);
    const salesComplaints = await request(port, 'GET', '/api/complaints', undefined, executive);
    assert.equal(salesComplaints.json.data.some((row: { id: string }) => row.id === complaint.json.data.id), true);
    assert.equal(salesComplaints.json.data.some((row: { id: string }) => row.id === foreign.json.data.id), false);
    assert.equal((await request(port, 'GET', `/api/complaints/${foreign.json.data.id}`, undefined, executive)).status, 404);
    assert.equal((await request(port, 'GET', `/api/complaints/${complaint.json.data.id}`, undefined, executive)).status, 200);

    const afterAccounts = await request(port, 'GET', '/api/dashboard/stats', undefined, service);
    assert.equal(afterAccounts.status, 200);
    assert.equal(afterAccounts.json.data.accounts, beforeAccounts.json.data.accounts + 2);
    assert.equal(afterAccounts.json.data.contacts, beforeAccounts.json.data.contacts + 1);
    const afterProjects = await request(port, 'GET', '/api/projects?page=1&pageSize=1', undefined, service);
    assert.equal(afterProjects.json.pagination?.total, beforeProjects.json.pagination!.total + 2);
    const visibleAccounts = await request(port, 'GET', `/api/accounts?q=${stamp}&page=1&pageSize=100`, undefined, service);
    assert.equal(visibleAccounts.json.pagination?.total, 2);
    assert.deepEqual(
      (visibleAccounts.json.data as Array<{ id: string }>).map((row) => row.id).sort(),
      [owned.json.data.id, taskAccount.json.data.id].sort()
    );
    const visibleContacts = await request(port, 'GET', `/api/contacts?q=${stamp}&page=1&pageSize=100`, undefined, service);
    assert.equal(visibleContacts.json.pagination?.total, 1);
    assert.equal(visibleContacts.json.data[0].id, linkedContact.json.data.id);
    const serviceReport = await request(port, 'GET', '/api/reports/summary', undefined, service);
    const salesReport = await request(port, 'GET', '/api/reports/summary', undefined, executive);
    assert.equal(serviceReport.status, 200);
    assert.equal(salesReport.status, 200);
    assert.equal(serviceReport.json.data.service.complaints.some((row: { status: string }) => row.status === 'IN_PROGRESS'), true);
    assert.equal(salesReport.json.data.service.complaints.some((row: { status: string }) => row.status === 'IN_PROGRESS'), true);

    assert.equal((await request(port, 'GET', `/api/accounts/${owned.json.data.id}`, undefined, admin)).status, 200);
    assert.equal((await request(port, 'GET', `/api/accounts/${unrelated.json.data.id}`, undefined, admin)).status, 200);
    assert.equal((await request(port, 'GET', `/api/accounts/${owned.json.data.id}`, undefined, executive)).status, 200);
    assert.equal((await request(port, 'GET', `/api/accounts/${unrelated.json.data.id}`, undefined, executive)).status, 404);
    assert.equal((await request(port, 'GET', `/api/accounts/${taskAccount.json.data.id}`, undefined, executive)).status, 404);
    assert.equal((await request(port, 'GET', `/api/accounts/${owned.json.data.id}`, undefined, manager)).status, 200);
    assert.equal((await request(port, 'GET', `/api/accounts/${unrelated.json.data.id}`, undefined, manager)).status, 404);
    assert.equal((await request(port, 'GET', `/api/complaints/${foreign.json.data.id}`, undefined, admin)).status, 200);
    assert.equal((await request(port, 'POST', `/api/users/${other.json.data.id}/deactivate`, {}, admin)).status, 200);
  } finally {
    server.close();
  }
});
