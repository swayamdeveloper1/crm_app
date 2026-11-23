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

test.after(async () => {
  await pool.end();
});

const credentialsPath = path.resolve(__dirname, '../.dev-credentials.json');
const enabled = fs.existsSync(credentialsPath);

type Account = { email: string; password: string; role: string };

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
}

function request(port: number, method: string, urlPath: string, body?: unknown, token?: string): Promise<{ status: number; json: { success?: boolean; message?: string; data?: any } }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload)
    };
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

test('identity and authorization boundaries', { skip: enabled ? false : 'local development credentials are not present' }, async () => {
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(credentialsPath, 'utf8')) as { accounts: Account[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const tokens = new Map<string, string>();
  const userIds = new Map<string, string>();

  try {
    for (const account of accounts) {
      const response = await request(port, 'POST', '/api/auth/login', {
        email: account.email,
        password: account.password
      });
      assert.equal(response.status, 200, response.json.message);
      assert.equal(response.json.data.user.roles[0], account.role);
      assert.equal(response.json.data.user.password_hash, undefined);
      tokens.set(account.role, response.json.data.token);
      userIds.set(account.role, response.json.data.user.id);
    }

    const sales = tokens.get('SALES_EXECUTIVE')!;
    const admin = tokens.get('ADMIN')!;
    const manager = tokens.get('SALES_MANAGER')!;
    const forbidden = await request(port, 'GET', '/api/users', undefined, sales);
    assert.equal(forbidden.status, 403);

    const escalation = await request(port, 'PATCH', `/api/users/${userIds.get('SALES_EXECUTIVE')}`, {
      roleCodes: ['ADMIN']
    }, sales);
    assert.equal(escalation.status, 403);

    const created = await request(port, 'POST', '/api/users', {
      name: 'Temporary CRM User',
      email: `phase1.${Date.now()}@swayam.com`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(created.status, 201);
    const tempId = created.json.data.id as string;
    const tempEmail = created.json.data.email as string;

    const removed = await request(port, 'DELETE', `/api/users/${tempId}`, undefined, admin);
    assert.equal(removed.status, 405);
    const stillThere = await request(port, 'GET', `/api/users/${tempId}`, undefined, admin);
    assert.equal(stillThere.status, 200);

    const badLogin = await request(port, 'POST', '/api/auth/login', { email: tempEmail, password: 'wrongpass1' });
    assert.equal(badLogin.status, 401);

    const disabled = await request(port, 'POST', `/api/users/${tempId}/deactivate`, {}, admin);
    assert.equal(disabled.status, 200);
    const disabledLogin = await request(port, 'POST', '/api/auth/login', { email: tempEmail, password: 'TempPass123' });
    assert.equal(disabledLogin.status, 403);

    await request(port, 'POST', `/api/users/${tempId}/activate`, {}, admin);
    const issued = await request(port, 'POST', `/api/users/${tempId}/password-reset`, {}, admin);
    assert.equal(issued.status, 200);
    assert.equal(typeof issued.json.data.token, 'string');
    const reset = await request(port, 'POST', '/api/auth/reset-password', {
      token: issued.json.data.token,
      newPassword: 'TempPass456'
    });
    assert.equal(reset.status, 200);
    const oldPassword = await request(port, 'POST', '/api/auth/login', { email: tempEmail, password: 'TempPass123' });
    assert.equal(oldPassword.status, 401);
    const newPassword = await request(port, 'POST', '/api/auth/login', { email: tempEmail, password: 'TempPass456' });
    assert.equal(newPassword.status, 200);
    const loggedOut = await request(port, 'POST', '/api/auth/logout', {}, newPassword.json.data.token);
    assert.equal(loggedOut.status, 200);
    const reused = await request(port, 'GET', '/api/auth/me', undefined, newPassword.json.data.token);
    assert.equal(reused.status, 401);

    const otherManager = await request(port, 'POST', '/api/users', {
      name: 'Temporary Team Manager',
      email: `phase1.manager.${Date.now()}@swayam.com`,
      password: 'TempPass123',
      roleCodes: ['SALES_MANAGER']
    }, admin);
    assert.equal(otherManager.status, 201, otherManager.json.message);
    const secondTeam = await request(port, 'POST', '/api/teams', {
      name: `Other Team ${Date.now()}`,
      managerUserId: otherManager.json.data.id
    }, admin);
    assert.equal(secondTeam.status, 201, secondTeam.json.message);
    const managerTeams = await request(port, 'GET', `/api/teams?q=${encodeURIComponent('Development Sales')}&pageSize=100`, undefined, manager);
    assert.equal(managerTeams.status, 200);
    const names = (managerTeams.json.data as { name: string }[]).map((team) => team.name);
    assert.equal(names.includes('Development Sales'), true);
    const managerOther = await request(port, 'GET', `/api/teams?q=${encodeURIComponent(secondTeam.json.data.name)}&pageSize=100`, undefined, manager);
    assert.equal((managerOther.json.data as { name: string }[]).some((team) => team.name === secondTeam.json.data.name), false);

    const audit = await request(port, 'GET', '/api/audit?pageSize=100', undefined, admin);
    assert.equal(audit.status, 200);
    const serialized = JSON.stringify(audit.json.data);
    assert.equal(serialized.includes('TempPass'), false);
    assert.equal(serialized.includes(issued.json.data.token), false);
    const salesAudit = await request(port, 'GET', '/api/audit', undefined, sales);
    assert.equal(salesAudit.status, 403);

    const health = await request(port, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal((health.json as { database?: { connected?: boolean } }).database?.connected, true);

    const service = tokens.get('SERVICE_EXECUTIVE')!;
    for (const token of [sales, manager, service]) {
      assert.equal((await request(port, 'GET', '/api/users', undefined, token)).status, 403);
      assert.equal((await request(port, 'POST', '/api/users', { name: 'Blocked', email: `blocked.${Date.now()}@swayam.com`, password: 'TempPass123', roleCodes: ['ADMIN'] }, token)).status, 403);
      assert.equal((await request(port, 'GET', '/api/audit', undefined, token)).status, 403);
      assert.equal((await request(port, 'GET', '/api/roles', undefined, token)).status, 403);
    }
    const hiddenTeam = encodeURIComponent(secondTeam.json.data.name);
    const salesTeams = (await request(port, 'GET', `/api/teams?q=${hiddenTeam}&pageSize=100`, undefined, sales)).json.data as { name: string }[];
    assert.equal(salesTeams.some((team) => team.name === secondTeam.json.data.name), false);
    const serviceTeams = (await request(port, 'GET', `/api/teams?q=${hiddenTeam}&pageSize=100`, undefined, service)).json.data as { name: string }[];
    assert.equal(serviceTeams.some((team) => team.name === secondTeam.json.data.name), false);

    const forged = await request(port, 'POST', '/api/users', {
      id: userIds.get('ADMIN'),
      roleIds: [userIds.get('ADMIN')],
      name: 'Forged Identity',
      email: `phase1.forged.${Date.now()}@swayam.com`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(forged.status, 201);
    assert.notEqual(forged.json.data.id, userIds.get('ADMIN'));
    assert.deepEqual(forged.json.data.roles, ['SALES_EXECUTIVE']);
    const adminStill = await request(port, 'GET', `/api/users/${userIds.get('ADMIN')}`, undefined, admin);
    assert.equal(adminStill.json.data.roles.includes('ADMIN'), true);

    const unknownRole = await request(port, 'POST', '/api/users', {
      name: 'Unknown Role',
      email: `phase1.unknown.${Date.now()}@swayam.com`,
      password: 'TempPass123',
      roleCodes: ['VIEWER']
    }, admin);
    assert.equal(unknownRole.status, 400);

    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      assert.equal((await request(port, method, '/api/audit', {}, admin)).status, 404);
      assert.equal((await request(port, method, `/api/audit/${userIds.get('ADMIN')}`, {}, sales)).status, 404);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('password change, reset expiry, and session invalidation', { skip: enabled ? false : 'local development credentials are not present' }, async () => {
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(credentialsPath, 'utf8')) as { accounts: Account[] }).accounts;
  const adminAccount = accounts.find((account) => account.role === 'ADMIN');
  assert.ok(adminAccount);
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    const adminLogin = await request(port, 'POST', '/api/auth/login', adminAccount);
    assert.equal(adminLogin.status, 200);
    const admin = adminLogin.json.data.token as string;
    const stamp = Date.now();
    const created = await request(port, 'POST', '/api/users', {
      name: 'Password Check',
      email: `phase1.password.${stamp}@swayam.com`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(created.status, 201, created.json.message);
    const email = created.json.data.email as string;
    const userId = created.json.data.id as string;

    const wrongCurrent = await request(port, 'POST', '/api/auth/password', {
      currentPassword: 'wrongpass1',
      newPassword: 'TempPass456'
    }, (await request(port, 'POST', '/api/auth/login', { email, password: 'TempPass123' })).json.data.token);
    assert.equal(wrongCurrent.status, 401);

    const session = await request(port, 'POST', '/api/auth/login', { email, password: 'TempPass123' });
    assert.equal(session.status, 200);
    const changed = await request(port, 'POST', '/api/auth/password', {
      currentPassword: 'TempPass123',
      newPassword: 'TempPass456'
    }, session.json.data.token);
    assert.equal(changed.status, 200);
    assert.equal((await request(port, 'GET', '/api/auth/me', undefined, session.json.data.token)).status, 401);
    assert.equal((await request(port, 'POST', '/api/auth/login', { email, password: 'TempPass123' })).status, 401);
    const changedLogin = await request(port, 'POST', '/api/auth/login', { email, password: 'TempPass456' });
    assert.equal(changedLogin.status, 200);

    const issued = await request(port, 'POST', `/api/users/${userId}/password-reset`, {}, admin);
    assert.equal(issued.status, 200);
    const token = issued.json.data.token as string;
    const stored = await pool.query<{ reset_token_hash: string }>('SELECT reset_token_hash FROM users WHERE id = $1', [userId]);
    assert.equal(stored.rows[0].reset_token_hash.length, 64);
    assert.notEqual(stored.rows[0].reset_token_hash, token);

    await pool.query(`UPDATE users SET reset_token_expires_at = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE id = $1`, [userId]);
    assert.equal((await request(port, 'POST', '/api/auth/reset-password', { token, newPassword: 'TempPass789' })).status, 401);
    await pool.query(`UPDATE users SET reset_token_expires_at = CURRENT_TIMESTAMP + INTERVAL '30 minutes' WHERE id = $1`, [userId]);
    assert.equal((await request(port, 'POST', '/api/auth/reset-password', { token, newPassword: 'TempPass789' })).status, 200);
    assert.equal((await request(port, 'POST', '/api/auth/reset-password', { token, newPassword: 'TempPass789' })).status, 401);
    assert.equal((await request(port, 'GET', '/api/auth/me', undefined, changedLogin.json.data.token)).status, 401);
    assert.equal((await request(port, 'POST', '/api/auth/login', { email, password: 'TempPass789' })).status, 200);
    const roleChange = await request(port, 'PATCH', `/api/users/${userId}`, { roleCodes: ['SERVICE_EXECUTIVE'] }, admin);
    assert.equal(roleChange.status, 200, roleChange.json.message);
    assert.equal((await request(port, 'POST', `/api/users/${userId}/deactivate`, {}, admin)).status, 200);
    assert.equal((await request(port, 'POST', `/api/users/${userId}/activate`, {}, admin)).status, 200);

    const listed = await request(port, 'GET', `/api/users?q=${encodeURIComponent(email)}&pageSize=25`, undefined, admin);
    assert.equal(listed.status, 200);
    assert.equal((listed.json.data as { id: string }[]).some((user) => user.id === userId), true);
    const adminMe = await request(port, 'GET', '/api/auth/me', undefined, admin);
    const forgedEdit = await request(port, 'PATCH', `/api/users/${userId}`, {
      id: adminMe.json.data.id,
      roleIds: ['00000000-0000-4000-8000-000000000000'],
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(forgedEdit.status, 200, forgedEdit.json.message);
    assert.equal(forgedEdit.json.data.id, userId);
    assert.deepEqual(forgedEdit.json.data.roles, ['SALES_EXECUTIVE']);

    for (const action of ['auth.login.success', 'auth.login.failure', 'auth.logout', 'user.created', 'user.roles.changed', 'auth.password.changed', 'user.deactivated', 'auth.password_reset.completed']) {
      const row = await request(port, 'GET', `/api/audit?action=${encodeURIComponent(action)}&pageSize=1`, undefined, admin);
      assert.equal((row.json.pagination?.total ?? 0) >= 1, true, action);
    }
    const audit = await request(port, 'GET', '/api/audit?action=auth.login.success&pageSize=100', undefined, admin);
    const auditText = JSON.stringify(audit.json.data);
    assert.equal(auditText.includes('TempPass'), false);
    assert.equal(auditText.includes(token), false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
