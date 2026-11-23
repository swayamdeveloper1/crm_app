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

const baselinePath = path.resolve(__dirname, 'fixtures/builtin-role-grants.json');
const created = { users: [] as string[], roles: [] as string[], accounts: [] as string[], tasks: [] as string[] };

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

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', created.tasks);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', created.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[])', created.tasks);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', created.accounts);
  await clear(`UPDATE roles SET is_active = FALSE, name_key = name_key || ' ' || id::text, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::uuid[]) AND is_system = FALSE`, created.roles);
  await clear('UPDATE users SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::uuid[])', created.users);
  await pool.end();
});

test('dynamic roles keep the built-in matrix and enforce custom scopes', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) && fs.existsSync(baselinePath) ? false : 'local baseline or credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')) as Array<{ role: string; code: string; scope: string }>;
  const current = await pool.query<{ role: string; code: string; scope: string }>(
    `SELECT r.code AS role, p.code, rp.scope
     FROM roles r
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE r.code IN ('ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE')
     ORDER BY r.code, p.code, rp.scope`
  );
  const key = (row: { role: string; code: string; scope: string }) => `${row.role}|${row.code}|${row.scope}`;
  const now = new Set(current.rows.map(key));
  for (const row of baseline) assert.equal(now.has(key(row)), true, `${row.role} ${row.code} ${row.scope}`);
  const added = current.rows.filter((row) => !baseline.some((item) => key(item) === key(row)));
  assert.deepEqual(added.map(key).sort(), ['ADMIN|roles.read|ALL', 'ADMIN|roles.write|ALL']);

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
    for (const token of [admin, manager, executive, service]) {
      const me = await request(port, 'GET', '/api/auth/me', undefined, token);
      assert.equal(me.status, 200, me.json.message);
    }
    const adminMe = await request(port, 'GET', '/api/auth/me', undefined, admin);
    assert.equal(adminMe.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'accounts.read' && grant.scope === 'ALL'), true);
    const managerMe = await request(port, 'GET', '/api/auth/me', undefined, manager);
    assert.equal(managerMe.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'accounts.read' && grant.scope === 'TEAM'), true);
    const executiveMe = await request(port, 'GET', '/api/auth/me', undefined, executive);
    assert.equal(executiveMe.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'accounts.read' && grant.scope === 'OWN'), true);
    const serviceMe = await request(port, 'GET', '/api/auth/me', undefined, service);
    assert.equal(serviceMe.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'accounts.read' && grant.scope === 'LINKED'), true);
    assert.equal(serviceMe.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'roles.read'), false);

    const registry = await request(port, 'GET', '/api/roles/registry', undefined, admin);
    assert.equal(registry.status, 200);
    const codes = (registry.json.data.modules as Array<{ permissions: Array<{ code: string; scopes: string[] }> }>).flatMap((group) => group.permissions);
    assert.equal(codes.some((item) => item.code === 'quotations.approve'), true);
    assert.equal(codes.some((item) => item.code === 'reports.export' || item.code.startsWith('documents.')), false);
    assert.equal(codes.find((item) => item.code === 'enquiries.read')?.scopes.includes('LINKED'), false);
    assert.equal(codes.find((item) => item.code === 'audit.read')?.scopes.includes('TEAM'), false);
    assert.equal((await request(port, 'GET', '/api/roles/registry', undefined, executive)).status, 403);

    const builtIn = (await request(port, 'GET', '/api/roles', undefined, admin)).json.data as Array<{ id: string; code: string; isSystem: boolean }>;
    const adminRole = builtIn.find((role) => role.code === 'ADMIN')!;
    assert.equal((await request(port, 'PUT', `/api/roles/${adminRole.id}`, { name: 'Renamed Admin', permissions: [] }, admin)).status, 409);
    assert.equal((await request(port, 'POST', `/api/roles/${adminRole.id}/active`, { isActive: false }, admin)).status, 409);
    assert.equal((await request(port, 'GET', '/api/roles/00000000-0000-4000-8000-000000000000', undefined, admin)).status, 404);

    const coordinator = await request(port, 'POST', '/api/roles', {
      name: `G2 Project Coordinator ${stamp}`,
      description: 'Coordinates team project work',
      permissions: [
        { code: 'projects.read', scope: 'TEAM' }, { code: 'projects.write', scope: 'TEAM' },
        { code: 'tasks.read', scope: 'TEAM' }, { code: 'tasks.write', scope: 'TEAM' },
        { code: 'visits.read', scope: 'TEAM' }, { code: 'visits.write', scope: 'TEAM' },
        { code: 'accounts.read', scope: 'LINKED' }, { code: 'contacts.read', scope: 'LINKED' },
        { code: 'reports.read', scope: 'TEAM' }
      ]
    }, admin);
    assert.equal(coordinator.status, 201, coordinator.json.message);
    created.roles.push(coordinator.json.data.id);
    assert.equal((await request(port, 'POST', '/api/roles', { name: `g2   project coordinator ${stamp}`, permissions: [] }, admin)).status, 409);
    assert.equal((await request(port, 'POST', '/api/roles', { name: `G2 Bad Scope ${stamp}`, permissions: [{ code: 'enquiries.read', scope: 'LINKED' }] }, admin)).status, 400);
    assert.equal((await request(port, 'POST', '/api/roles', { name: `G2 Forged ${stamp}`, permissions: [{ code: 'documents.delete', scope: 'ALL' }] }, admin)).status, 400);

    const copied = await request(port, 'POST', '/api/roles', { name: `G2 Copied Coordinator ${stamp}`, baseRoleId: coordinator.json.data.id, permissions: [] }, admin);
    assert.equal(copied.status, 201, copied.json.message);
    created.roles.push(copied.json.data.id);
    assert.equal(copied.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'projects.read' && grant.scope === 'TEAM'), true);

    const edited = await request(port, 'PUT', `/api/roles/${copied.json.data.id}`, {
      name: `G2 Copied Coordinator ${stamp}`,
      permissions: [{ code: 'reports.read', scope: 'ALL' }]
    }, admin);
    assert.equal(edited.status, 200, edited.json.message);
    assert.equal(edited.json.data.permissions.some((grant: { code: string }) => grant.code === 'projects.read'), false);
    const audit = await pool.query(`SELECT action FROM audit_logs WHERE entity_id = $1 AND action IN ('role.created', 'role.permission_removed', 'role.scope_changed', 'role.permission_added')`, [copied.json.data.id]);
    assert.equal(audit.rows.some((row) => row.action === 'role.created'), true);
    assert.equal(audit.rows.some((row) => row.action === 'role.permission_removed'), true);

    const viewer = await request(port, 'POST', '/api/roles', {
      name: `G2 Management Viewer ${stamp}`,
      permissions: [
        { code: 'reports.read', scope: 'ALL' }, { code: 'accounts.read', scope: 'ALL' },
        { code: 'opportunities.read', scope: 'ALL' }, { code: 'quotations.read', scope: 'ALL' }, { code: 'projects.read', scope: 'ALL' }
      ]
    }, admin);
    assert.equal(viewer.status, 201, viewer.json.message);
    created.roles.push(viewer.json.data.id);
    const quotationManager = await request(port, 'POST', '/api/roles', {
      name: `G2 Quotation Manager ${stamp}`,
      permissions: [
        { code: 'quotations.read', scope: 'TEAM' }, { code: 'quotations.write', scope: 'TEAM' }, { code: 'quotations.approve', scope: 'TEAM' },
        { code: 'opportunities.read', scope: 'TEAM' }, { code: 'accounts.read', scope: 'TEAM' }, { code: 'contacts.read', scope: 'TEAM' },
        { code: 'reports.read', scope: 'TEAM' }
      ]
    }, admin);
    assert.equal(quotationManager.status, 201, quotationManager.json.message);
    created.roles.push(quotationManager.json.data.id);
    const serviceManager = await request(port, 'POST', '/api/roles', {
      name: `G2 Service Manager ${stamp}`,
      permissions: [
        { code: 'complaints.read', scope: 'TEAM' }, { code: 'complaints.write', scope: 'TEAM' },
        { code: 'tasks.read', scope: 'TEAM' }, { code: 'tasks.write', scope: 'TEAM' },
        { code: 'visits.read', scope: 'TEAM' }, { code: 'visits.write', scope: 'TEAM' },
        { code: 'accounts.read', scope: 'LINKED' }, { code: 'contacts.read', scope: 'LINKED' }, { code: 'reports.read', scope: 'TEAM' }
      ]
    }, admin);
    assert.equal(serviceManager.status, 201, serviceManager.json.message);
    created.roles.push(serviceManager.json.data.id);
    const ownRole = await request(port, 'POST', '/api/roles', { name: `G2 Own Accounts ${stamp}`, permissions: [{ code: 'accounts.read', scope: 'OWN' }, { code: 'profile.read', scope: 'OWN' }, { code: 'password.change', scope: 'OWN' }] }, admin);
    assert.equal(ownRole.status, 201, ownRole.json.message);
    created.roles.push(ownRole.json.data.id);
    const noneRole = await request(port, 'POST', '/api/roles', { name: `G2 No Accounts ${stamp}`, permissions: [{ code: 'reports.read', scope: 'NONE' }, { code: 'profile.read', scope: 'OWN' }] }, admin);
    assert.equal(noneRole.status, 201, noneRole.json.message);
    created.roles.push(noneRole.json.data.id);
    assert.equal(noneRole.json.data.permissions.some((grant: { code: string }) => grant.code === 'reports.read'), false);
    const delegator = await request(port, 'POST', '/api/roles', {
      name: `G2 Limited Assigner ${stamp}`,
      permissions: [
        { code: 'users.read', scope: 'ALL' }, { code: 'users.write', scope: 'ALL' }, { code: 'roles.assign', scope: 'ALL' },
        { code: 'accounts.read', scope: 'OWN' }, { code: 'profile.read', scope: 'OWN' }
      ]
    }, admin);
    assert.equal(delegator.status, 201, delegator.json.message);
    created.roles.push(delegator.json.data.id);

    const password = 'TempPass123';
    const makeUser = async (label: string, roleCode: string, teamId?: string | null) => {
      const createdUser = await request(port, 'POST', '/api/users', {
        name: `G2 ${label} ${stamp}`,
        email: `g2.${label}.${stamp}@crmtest.local`,
        password,
        roleCodes: [roleCode],
        teamId: teamId ?? null
      }, admin);
      assert.equal(createdUser.status, 201, createdUser.json.message);
      created.users.push(createdUser.json.data.id);
      const login = await request(port, 'POST', '/api/auth/login', { email: createdUser.json.data.email, password });
      assert.equal(login.status, 200, login.json.message);
      return { id: createdUser.json.data.id as string, token: login.json.data.token as string, teamId: login.json.data.user.teamId as string | null };
    };

    const salesTeam = executiveMe.json.data.teamId as string | null;
    const coordinatorUser = await makeUser('coordinator', coordinator.json.data.code, salesTeam);
    const viewerUser = await makeUser('viewer', viewer.json.data.code);
    const quoteUser = await makeUser('quotes', quotationManager.json.data.code, salesTeam);
    const serviceUser = await makeUser('service', serviceManager.json.data.code, serviceMe.json.data.teamId);
    const ownUser = await makeUser('own', ownRole.json.data.code);
    const noneUser = await makeUser('none', noneRole.json.data.code);
    const delegatorUser = await makeUser('delegator', delegator.json.data.code);

    const ownAccount = await request(port, 'POST', '/api/accounts', { legalName: `G2 Own ${stamp}`, displayName: `G2 Own ${stamp}` }, executive);
    assert.equal(ownAccount.status, 201, ownAccount.json.message);
    created.accounts.push(ownAccount.json.data.id);
    const otherAccount = await request(port, 'POST', '/api/accounts', { legalName: `G2 Other ${stamp}`, displayName: `G2 Other ${stamp}` }, admin);
    assert.equal(otherAccount.status, 201, otherAccount.json.message);
    created.accounts.push(otherAccount.json.data.id);

    const ownList = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent(`G2 Own ${stamp}`)}&page=1&pageSize=25`, undefined, ownUser.token);
    assert.equal(ownList.status, 200);
    assert.equal(ownList.json.pagination?.total, 0);
    assert.equal((await request(port, 'GET', `/api/accounts/${ownAccount.json.data.id}`, undefined, ownUser.token)).status, 404);
    const executiveList = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent('G2')}&page=1&pageSize=1`, undefined, executive);
    assert.equal(executiveList.status, 200);
    assert.equal(executiveList.json.pagination?.total, 1);
    assert.equal((await request(port, 'GET', `/api/accounts?q=${encodeURIComponent('G2')}&page=2&pageSize=1`, undefined, executive)).json.data.length, 0);
    const viewerList = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent('G2')}&page=1&pageSize=25`, undefined, viewerUser.token);
    assert.equal(viewerList.status, 200);
    assert.equal(viewerList.json.pagination?.total, 2);
    assert.equal((await request(port, 'POST', '/api/accounts', { legalName: `G2 Blocked ${stamp}`, displayName: `G2 Blocked ${stamp}` }, viewerUser.token)).status, 403);
    assert.equal((await request(port, 'GET', '/api/accounts', undefined, noneUser.token)).status, 403);
    assert.equal((await request(port, 'GET', '/api/quotations', undefined, noneUser.token)).status, 403);
    assert.equal((await request(port, 'POST', '/api/quotations/00000000-0000-4000-8000-000000000000/decision', { decision: 'APPROVED' }, noneUser.token)).status, 403);
    assert.equal((await request(port, 'GET', '/api/reports/summary', undefined, viewerUser.token)).status, 200);
    assert.equal((await request(port, 'GET', '/api/reports/summary', undefined, noneUser.token)).status, 403);
    assert.equal((await request(port, 'POST', '/api/reports/export', {}, viewerUser.token)).status, 404);
    assert.notEqual((await request(port, 'POST', '/api/quotations/00000000-0000-4000-8000-000000000000/decision', { decision: 'APPROVED' }, quoteUser.token)).status, 403);

    if (salesTeam) {
      const teamList = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent('G2')}&pageSize=25`, undefined, quoteUser.token);
      assert.equal(teamList.status, 200);
      assert.equal(teamList.json.data.some((row: { id: string }) => row.id === ownAccount.json.data.id), true);
      if (adminMe.json.data.teamId !== salesTeam) {
        assert.equal(teamList.json.data.some((row: { id: string }) => row.id === otherAccount.json.data.id), false);
      }
    }

    const priority = await pool.query<{ id: string }>('SELECT id FROM task_priorities LIMIT 1');
    const linkedTask = await request(port, 'POST', '/api/tasks', {
      title: `G2 linked ${stamp}`, priorityId: priority.rows[0].id, assigneeUserId: coordinatorUser.id,
      dueAt: new Date(Date.now() + 86400000).toISOString(), accountId: otherAccount.json.data.id
    }, admin);
    assert.equal(linkedTask.status, 201, linkedTask.json.message);
    created.tasks.push(linkedTask.json.data.id);
    const linked = await request(port, 'GET', `/api/accounts/${otherAccount.json.data.id}`, undefined, coordinatorUser.token);
    assert.equal(linked.status, 200, linked.json.message);
    assert.equal((await request(port, 'GET', `/api/accounts/${ownAccount.json.data.id}`, undefined, coordinatorUser.token)).status, 404);
    assert.equal((await request(port, 'POST', '/api/enquiries', { title: 'blocked' }, coordinatorUser.token)).status, 403);
    assert.equal((await request(port, 'GET', '/api/complaints', undefined, serviceUser.token)).status, 200);
    assert.equal((await request(port, 'POST', '/api/quotations', {}, serviceUser.token)).status, 403);

    const dashboard = await request(port, 'GET', '/api/dashboard/stats', undefined, noneUser.token);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.json.data.accounts, null);
    const adminQuotes = await request(port, 'GET', '/api/quotations?page=1&pageSize=25', undefined, admin);
    const teamQuotes = await request(port, 'GET', '/api/quotations?page=1&pageSize=25', undefined, quoteUser.token);
    assert.equal(teamQuotes.status, 200);
    assert.equal(teamQuotes.json.pagination!.total <= adminQuotes.json.pagination!.total, true);

    assert.equal((await request(port, 'POST', `/api/roles/${noneRole.json.data.id}/active`, { isActive: false }, admin)).status, 409);
    assert.equal((await request(port, 'PATCH', `/api/users/${noneUser.id}`, { roleCodes: [ownRole.json.data.code] }, admin)).status, 200);
    assert.equal((await request(port, 'POST', `/api/roles/${noneRole.json.data.id}/active`, { isActive: false }, admin)).status, 200);
    assert.equal((await request(port, 'POST', '/api/users', { name: `G2 Rejected ${stamp}`, email: `g2.rejected.${stamp}@crmtest.local`, password, roleCodes: [noneRole.json.data.code] }, admin)).status, 400);
    assert.equal((await request(port, 'POST', `/api/roles/${coordinator.json.data.id}/active`, { isActive: false }, admin)).status, 409);
    const stale = noneUser.token;
    await request(port, 'PUT', `/api/roles/${noneRole.json.data.id}`, { name: `G2 No Accounts ${stamp}`, permissions: [{ code: 'accounts.read', scope: 'ALL' }, { code: 'profile.read', scope: 'OWN' }] }, admin);
    await request(port, 'POST', `/api/roles/${noneRole.json.data.id}/active`, { isActive: true }, admin);
    await request(port, 'PATCH', `/api/users/${noneUser.id}`, { roleCodes: [noneRole.json.data.code] }, admin);
    const reassigned = await request(port, 'GET', '/api/auth/me', undefined, stale);
    assert.equal(reassigned.status, 401);
    const relogin = await request(port, 'POST', '/api/auth/login', { email: `g2.none.${stamp}@crmtest.local`, password });
    assert.equal((await request(port, 'GET', '/api/accounts?q=G2&pageSize=5', undefined, relogin.json.data.token)).status, 200);
    await request(port, 'PUT', `/api/roles/${noneRole.json.data.id}`, { name: `G2 No Accounts ${stamp}`, permissions: [{ code: 'profile.read', scope: 'OWN' }] }, admin);
    const revoked = await request(port, 'GET', '/api/accounts', undefined, relogin.json.data.token);
    assert.equal(revoked.status, 403);
    const refreshed = await request(port, 'GET', '/api/auth/me', undefined, relogin.json.data.token);
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.json.data.permissions.some((grant: { code: string }) => grant.code === 'accounts.read'), false);

    const forged = await request(port, 'POST', '/api/users', {
      id: users.get('ADMIN'), roleIds: [adminRole.id], name: `G2 Forged ${stamp}`, email: `g2.forged.${stamp}@crmtest.local`, password, roleCodes: [ownRole.json.data.code]
    }, admin);
    assert.equal(forged.status, 201, forged.json.message);
    created.users.push(forged.json.data.id);
    assert.deepEqual(forged.json.data.roles, [ownRole.json.data.code]);
    assert.equal((await request(port, 'POST', '/api/users', { name: `G2 Widen ${stamp}`, email: `g2.widen.${stamp}@crmtest.local`, password, roleCodes: ['ADMIN'] }, delegatorUser.token)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/users/${users.get('ADMIN')}`, { roleCodes: ['SALES_EXECUTIVE'] }, admin)).status, 409);
    const filtered = await request(port, 'GET', `/api/users?role=${encodeURIComponent(ownRole.json.data.code)}&pageSize=100`, undefined, admin);
    assert.equal(filtered.json.data.some((row: { id: string }) => row.id === ownUser.id), true);
    assert.equal(filtered.json.data.some((row: { id: string }) => row.id === viewerUser.id), false);
    const roleUsers = await request(port, 'GET', `/api/roles/${ownRole.json.data.id}`, undefined, admin);
    assert.equal(roleUsers.json.data.users.some((row: { id: string }) => row.id === ownUser.id), true);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
