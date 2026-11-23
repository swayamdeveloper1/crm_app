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
import { toPublicError } from '../src/utils/appError';

const fixtureIds = { accounts: [] as string[], contacts: [] as string[], projects: [] as string[] };

test.after(async () => {
  if (fixtureIds.projects.length > 0) await pool.query('DELETE FROM projects WHERE id = ANY($1::uuid[])', [fixtureIds.projects]);
  if (fixtureIds.contacts.length > 0) await pool.query('DELETE FROM contacts WHERE id = ANY($1::uuid[])', [fixtureIds.contacts]);
  if (fixtureIds.accounts.length > 0) await pool.query('DELETE FROM accounts WHERE id = ANY($1::uuid[])', [fixtureIds.accounts]);
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any; errors?: Record<string, string>; pagination?: { total: number; page: number; pageSize: number } };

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

function remember(kind: keyof typeof fixtureIds, response: { json: Json }) {
  const id = response.json.data?.id;
  if (typeof id === 'string') fixtureIds[kind].push(id);
}

const credentialsPath = path.resolve(__dirname, '../.dev-credentials.json');

test('projects authorization, codes, relationships, and audit', { skip: fs.existsSync(credentialsPath) ? false : 'local development credentials are not present' }, async () => {
  const database = await pool.query<{ name: string }>('SELECT current_database() AS name');
  assert.equal(database.rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(credentialsPath, 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    const ids = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
      const me = await request(port, 'GET', '/api/auth/me', undefined, login.json.data.token);
      ids.set(account.role, me.json.data.id);
    }
    const admin = tokens.get('ADMIN')!;
    const manager = tokens.get('SALES_MANAGER')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    const other = await request(port, 'POST', '/api/users', {
      name: `Proj Test Executive ${stamp}`,
      email: `proj.test.${stamp}@crmtest.local`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(other.status, 201, other.json.message);
    const otherLogin = await request(port, 'POST', '/api/auth/login', { email: `proj.test.${stamp}@crmtest.local`, password: 'TempPass123' });
    const otherToken = otherLogin.json.data.token as string;

    const accountBody = (name: string, extra: Record<string, unknown> = {}) => ({ legalName: name, displayName: name, ...extra });
    const ownAccount = await request(port, 'POST', '/api/accounts', accountBody(`Proj Test Own ${stamp}`), executive);
    const teamAccount = await request(port, 'POST', '/api/accounts', accountBody(`Proj Test Team ${stamp}`, { ownerUserId: ids.get('SALES_EXECUTIVE') }), manager);
    const outsideAccount = await request(port, 'POST', '/api/accounts', accountBody(`Proj Test Outside ${stamp}`, { ownerUserId: ids.get('SERVICE_EXECUTIVE') }), admin);
    const idleAccount = await request(port, 'POST', '/api/accounts', accountBody(`Proj Test Idle ${stamp}`), admin);
    for (const created of [ownAccount, teamAccount, outsideAccount, idleAccount]) {
      assert.equal(created.status, 201, created.json.message);
      remember('accounts', created);
    }
    assert.equal((await request(port, 'PATCH', `/api/accounts/${idleAccount.json.data.id}/deactivate`, {}, admin)).status, 200);

    const ownContact = await request(port, 'POST', '/api/contacts', { fullName: `Proj Test Contact ${stamp}`, accountId: ownAccount.json.data.id }, executive);
    const outsideContact = await request(port, 'POST', '/api/contacts', { fullName: `Proj Test Outside Contact ${stamp}`, accountId: outsideAccount.json.data.id }, admin);
    const idleContact = await request(port, 'POST', '/api/contacts', { fullName: `Proj Test Idle Contact ${stamp}`, accountId: ownAccount.json.data.id }, executive);
    for (const created of [ownContact, outsideContact, idleContact]) {
      assert.equal(created.status, 201, created.json.message);
      remember('contacts', created);
    }
    assert.equal((await request(port, 'PATCH', `/api/contacts/${idleContact.json.data.id}/deactivate`, {}, manager)).status, 200);

    const projectBody = (name: string, accountId: string, extra: Record<string, unknown> = {}) => ({ name, accountId, ...extra });
    assert.equal((await request(port, 'POST', '/api/projects', projectBody(`Proj Test Service ${stamp}`, ownAccount.json.data.id), service)).status, 403);
    const missing = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Missing ${stamp}`, '00000000-0000-4000-8000-000000000000'), admin);
    assert.equal(missing.status, 404);
    const inactiveAccount = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Idle Account ${stamp}`, idleAccount.json.data.id), admin);
    assert.equal(inactiveAccount.status, 409);
    const inactiveContact = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Idle Contact ${stamp}`, ownAccount.json.data.id, { primaryContactId: idleContact.json.data.id }), executive);
    assert.equal(inactiveContact.status, 409);
    const wrongContact = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Wrong Contact ${stamp}`, ownAccount.json.data.id, { primaryContactId: outsideContact.json.data.id }), admin);
    assert.equal(wrongContact.status, 400);
    const badDate = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Dates ${stamp}`, ownAccount.json.data.id, { startDate: '2026-05-10', expectedEndDate: '2026-05-01' }), executive);
    assert.equal(badDate.status, 400);
    const forged = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Forged ${stamp}`, ownAccount.json.data.id, { ownerUserId: ids.get('ADMIN') }), executive);
    assert.equal(forged.status, 403);

    const created = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Own ${stamp}`, ownAccount.json.data.id, {
      projectCode: 'PRJ-HACK',
      primaryContactId: ownContact.json.data.id,
      description: `secret-note-${stamp}`,
      createdBy: ids.get('ADMIN')
    }), executive);
    assert.equal(created.status, 201, created.json.message);
    remember('projects', created);
    assert.match(created.json.data.projectCode, /^PRJ-\d{6}$/);
    assert.notEqual(created.json.data.projectCode, 'PRJ-HACK');
    assert.equal(created.json.data.ownerUserId, ids.get('SALES_EXECUTIVE'));
    assert.equal(created.json.data.primaryContactId, ownContact.json.data.id);
    assert.equal(created.json.data.status, 'PLANNED');
    const ownId = created.json.data.id as string;

    const managerCreated = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Team ${stamp}`, teamAccount.json.data.id, { ownerUserId: ids.get('SALES_EXECUTIVE') }), manager);
    assert.equal(managerCreated.status, 201, managerCreated.json.message);
    remember('projects', managerCreated);
    assert.equal((await request(port, 'GET', `/api/projects/${managerCreated.json.data.id}`, undefined, manager)).status, 200);

    const outside = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Outside ${stamp}`, outsideAccount.json.data.id, { ownerUserId: ids.get('SERVICE_EXECUTIVE') }), admin);
    assert.equal(outside.status, 201, outside.json.message);
    remember('projects', outside);
    assert.equal((await request(port, 'GET', `/api/projects/${outside.json.data.id}`, undefined, manager)).status, 404);
    assert.equal((await request(port, 'GET', `/api/projects/${ownId}`, undefined, otherToken)).status, 404);
    assert.equal((await request(port, 'GET', `/api/projects/${ownId}`, undefined, service)).status, 404);
    const serviceList = await request(port, 'GET', '/api/projects', undefined, service);
    assert.equal(serviceList.status, 200);
    assert.equal(serviceList.json.data.length, 0);
    assert.equal((await request(port, 'PUT', `/api/projects/${ownId}`, projectBody(`Proj Test Own ${stamp}`, ownAccount.json.data.id), service)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/projects/${ownId}/deactivate`, {}, executive)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/projects/${ownId}/deactivate`, {}, service)).status, 403);

    const blockedMove = await request(port, 'PUT', `/api/projects/${ownId}`, projectBody(`Proj Test Own ${stamp}`, outsideAccount.json.data.id, { primaryContactId: ownContact.json.data.id }), executive);
    assert.equal(blockedMove.status, 404);
    assert.equal((await request(port, 'GET', `/api/projects/${ownId}`, undefined, executive)).json.data.accountId, ownAccount.json.data.id);

    const sameName = await request(port, 'POST', '/api/projects/duplicates', projectBody(`proj   test own ${stamp}`, ownAccount.json.data.id), executive);
    assert.equal(sameName.status, 200);
    assert.equal(sameName.json.data.length, 1);
    assert.equal(sameName.json.data[0].id, ownId);
    const secondName = await request(port, 'POST', '/api/projects', projectBody(`Proj Test Own ${stamp}`, ownAccount.json.data.id), executive);
    assert.equal(secondName.status, 201, secondName.json.message);
    remember('projects', secondName);
    assert.notEqual(secondName.json.data.projectCode, created.json.data.projectCode);

    const [raceA, raceB] = await Promise.all([
      request(port, 'POST', '/api/projects', projectBody(`Proj Test Race A ${stamp}`, teamAccount.json.data.id), manager),
      request(port, 'POST', '/api/projects', projectBody(`Proj Test Race B ${stamp}`, teamAccount.json.data.id), manager)
    ]);
    assert.equal(raceA.status, 201, raceA.json.message);
    assert.equal(raceB.status, 201, raceB.json.message);
    remember('projects', raceA);
    remember('projects', raceB);
    assert.match(raceA.json.data.projectCode, /^PRJ-\d{6}$/);
    assert.match(raceB.json.data.projectCode, /^PRJ-\d{6}$/);
    assert.notEqual(raceA.json.data.projectCode, raceB.json.data.projectCode);

    const skipped = await request(port, 'PATCH', `/api/projects/${ownId}/status`, { status: 'COMPLETED' }, executive);
    assert.equal(skipped.status, 400);
    const active = await request(port, 'PATCH', `/api/projects/${ownId}/status`, { status: 'ACTIVE' }, executive);
    assert.equal(active.status, 200);
    const completed = await request(port, 'PATCH', `/api/projects/${ownId}/status`, { status: 'COMPLETED' }, executive);
    assert.equal(completed.status, 200);
    assert.equal(completed.json.data.id, ownId);

    const moved = await request(port, 'PUT', `/api/projects/${ownId}`, projectBody(`Proj Test Own ${stamp}`, teamAccount.json.data.id, { primaryContactId: ownContact.json.data.id, description: `secret-note-${stamp}` }), admin);
    assert.equal(moved.status, 200, moved.json.message);
    assert.equal(moved.json.data.accountId, teamAccount.json.data.id);
    assert.equal(moved.json.data.primaryContactId, null);

    const retired = await request(port, 'PATCH', `/api/projects/${secondName.json.data.id}/deactivate`, {}, manager);
    assert.equal(retired.status, 200);
    assert.equal(retired.json.data.isActive, false);
    assert.equal(retired.json.data.id, secondName.json.data.id);
    assert.equal(retired.json.data.status, 'PLANNED');
    const accountStill = await request(port, 'GET', `/api/accounts/${ownAccount.json.data.id}`, undefined, executive);
    assert.equal(accountStill.status, 200);
    assert.equal(accountStill.json.data.isActive, true);

    await assert.rejects(
      pool.query('UPDATE projects SET primary_contact_id = $1 WHERE id = $2', [outsideContact.json.data.id, ownId]),
      (error: { code?: string }) => error.code === '23503'
    );

    const injection = await request(port, 'POST', '/api/projects', projectBody(`Proj Test '; DROP TABLE projects; -- ${stamp}`, ownAccount.json.data.id), admin);
    assert.equal(injection.status, 201, injection.json.message);
    remember('projects', injection);
    const listed = await request(port, 'GET', `/api/projects?q=${encodeURIComponent('DROP TABLE')}&page=1&pageSize=1&sort=name&direction=asc`, undefined, admin);
    assert.equal(listed.status, 200);
    assert.equal(listed.json.data.length, 1);
    assert.ok(listed.json.pagination && listed.json.pagination.total >= 1);
    assert.equal(toPublicError({ code: '23505', message: 'duplicate key value violates unique constraint projects_project_code_key' }).message, 'A database error occurred');

    const audit = await pool.query<{ action: string; metadata: string }>(
      'SELECT action, metadata::text AS metadata FROM audit_logs WHERE entity_id = $1',
      [ownId]
    );
    const actions = audit.rows.map((row) => row.action);
    assert.ok(actions.includes('project.created'));
    assert.ok(actions.includes('project.status_changed'));
    assert.ok(actions.includes('project.account_changed'));
    const metadata = audit.rows.map((row) => row.metadata).join(' ');
    assert.equal(metadata.includes(`secret-note-${stamp}`), false);
    assert.equal(metadata.includes('primaryContactCleared'), true);
    const retiredAudit = await pool.query('SELECT action FROM audit_logs WHERE entity_id = $1 AND action = $2', [secondName.json.data.id, 'project.deactivated']);
    assert.equal(retiredAudit.rowCount, 1);
  } finally {
    server.close();
  }
});
