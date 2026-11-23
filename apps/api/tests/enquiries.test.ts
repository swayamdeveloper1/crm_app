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

const fixtureIds = { enquiries: [] as string[], projects: [] as string[], contacts: [] as string[], accounts: [] as string[] };

test.after(async () => {
  if (fixtureIds.enquiries.length > 0) {
    await pool.query(`DELETE FROM task_events WHERE task_id IN (SELECT id FROM tasks WHERE enquiry_id = ANY($1::uuid[]))`, [fixtureIds.enquiries]);
    await pool.query(`DELETE FROM tasks WHERE enquiry_id = ANY($1::uuid[])`, [fixtureIds.enquiries]);
    await pool.query('DELETE FROM enquiries WHERE id = ANY($1::uuid[])', [fixtureIds.enquiries]);
  }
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

test('enquiries authorization, lifecycle, currency snapshot, and audit', { skip: fs.existsSync(credentialsPath) ? false : 'local development credentials are not present' }, async () => {
  const database = await pool.query<{ name: string }>('SELECT current_database() AS name');
  assert.equal(database.rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(credentialsPath, 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  const requirement = `secret-requirement-${stamp}`;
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
      name: `Enq Test Executive ${stamp}`,
      email: `enq.test.${stamp}@crmtest.local`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(other.status, 201, other.json.message);
    const otherLogin = await request(port, 'POST', '/api/auth/login', { email: `enq.test.${stamp}@crmtest.local`, password: 'TempPass123' });
    const otherToken = otherLogin.json.data.token as string;

    const sources = await request(port, 'GET', '/api/enquiries/sources', undefined, admin);
    const categories = await request(port, 'GET', '/api/enquiries/categories', undefined, admin);
    const reasons = await request(port, 'GET', '/api/enquiries/close-reasons', undefined, admin);
    assert.equal(sources.status, 200);
    assert.ok(sources.json.data.length >= 8);
    const sourceId = sources.json.data[0].id as string;
    const categoryId = categories.json.data[0].id as string;
    const reasonId = reasons.json.data[0].id as string;
    const currency = await request(port, 'GET', '/api/enquiries/currency', undefined, executive);
    assert.equal(currency.status, 200);

    const accountBody = (name: string, extra: Record<string, unknown> = {}) => ({ legalName: name, displayName: name, ...extra });
    const ownAccount = await request(port, 'POST', '/api/accounts', accountBody(`Enq Acct Own ${stamp}`), executive);
    const teamAccount = await request(port, 'POST', '/api/accounts', accountBody(`Enq Acct Team ${stamp}`, { ownerUserId: ids.get('SALES_EXECUTIVE') }), manager);
    const outsideAccount = await request(port, 'POST', '/api/accounts', accountBody(`Enq Acct Outside ${stamp}`, { ownerUserId: ids.get('SERVICE_EXECUTIVE') }), admin);
    const idleAccount = await request(port, 'POST', '/api/accounts', accountBody(`Enq Acct Idle ${stamp}`), admin);
    for (const created of [ownAccount, teamAccount, outsideAccount, idleAccount]) {
      assert.equal(created.status, 201, created.json.message);
      remember('accounts', created);
    }
    assert.equal((await request(port, 'PATCH', `/api/accounts/${idleAccount.json.data.id}/deactivate`, {}, admin)).status, 200);

    const ownContact = await request(port, 'POST', '/api/contacts', { fullName: `Enq Contact ${stamp}`, accountId: ownAccount.json.data.id }, executive);
    const outsideContact = await request(port, 'POST', '/api/contacts', { fullName: `Enq Outside Contact ${stamp}`, accountId: outsideAccount.json.data.id }, admin);
    const idleContact = await request(port, 'POST', '/api/contacts', { fullName: `Enq Idle Contact ${stamp}`, accountId: ownAccount.json.data.id }, executive);
    for (const created of [ownContact, outsideContact, idleContact]) {
      assert.equal(created.status, 201, created.json.message);
      remember('contacts', created);
    }
    assert.equal((await request(port, 'PATCH', `/api/contacts/${idleContact.json.data.id}/deactivate`, {}, manager)).status, 200);

    const ownProject = await request(port, 'POST', '/api/projects', { name: `Enq Project ${stamp}`, accountId: ownAccount.json.data.id }, executive);
    const outsideProject = await request(port, 'POST', '/api/projects', { name: `Enq Outside Project ${stamp}`, accountId: outsideAccount.json.data.id }, admin);
    const idleProject = await request(port, 'POST', '/api/projects', { name: `Enq Idle Project ${stamp}`, accountId: ownAccount.json.data.id }, executive);
    for (const created of [ownProject, outsideProject, idleProject]) {
      assert.equal(created.status, 201, created.json.message);
      remember('projects', created);
    }
    assert.equal((await request(port, 'PATCH', `/api/projects/${idleProject.json.data.id}/deactivate`, {}, admin)).status, 200);

    const enquiryBody = (title: string, accountId: string, extra: Record<string, unknown> = {}) => ({
      title,
      accountId,
      sourceId,
      categoryId,
      requirement,
      receivedDate: '2026-11-18',
      nextFollowUpAt: '2026-11-20T09:00:00.000Z',
      ...extra
    });

    assert.equal((await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Service ${stamp}`, ownAccount.json.data.id), service)).status, 403);
    assert.equal((await request(port, 'GET', '/api/enquiries', undefined, service)).status, 403);
    const missing = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Missing ${stamp}`, '00000000-0000-4000-8000-000000000000'), admin);
    assert.equal(missing.status, 404);
    assert.equal((await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Idle Account ${stamp}`, idleAccount.json.data.id), admin)).status, 409);
    assert.equal((await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Idle Contact ${stamp}`, ownAccount.json.data.id, { contactId: idleContact.json.data.id }), executive)).status, 409);
    assert.equal((await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Wrong Contact ${stamp}`, ownAccount.json.data.id, { contactId: outsideContact.json.data.id }), admin)).status, 400);
    assert.equal((await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Wrong Project ${stamp}`, ownAccount.json.data.id, { projectId: outsideProject.json.data.id }), admin)).status, 400);
    assert.equal((await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Idle Project ${stamp}`, ownAccount.json.data.id, { projectId: idleProject.json.data.id }), executive)).status, 409);
    assert.equal((await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Forged ${stamp}`, ownAccount.json.data.id, { ownerUserId: ids.get('ADMIN') }), executive)).status, 403);
    const noAction = await request(port, 'POST', '/api/enquiries', { ...enquiryBody(`Enq No Action ${stamp}`, ownAccount.json.data.id), nextFollowUpAt: null }, executive);
    assert.equal(noAction.status, 400);

    const created = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Own ${stamp}`, ownAccount.json.data.id, {
      enquiryNo: 'ENQ-HACK',
      contactId: ownContact.json.data.id,
      projectId: ownProject.json.data.id,
      createdBy: ids.get('ADMIN')
    }), executive);
    assert.equal(created.status, 201, created.json.message);
    remember('enquiries', created);
    assert.match(created.json.data.enquiryNo, /^ENQ-\d{6}$/);
    assert.notEqual(created.json.data.enquiryNo, 'ENQ-HACK');
    assert.equal(created.json.data.status, 'NEW');
    assert.equal(created.json.data.ownerUserId, ids.get('SALES_EXECUTIVE'));
    assert.equal(created.json.data.contactId, ownContact.json.data.id);
    assert.equal(created.json.data.projectId, ownProject.json.data.id);
    const ownId = created.json.data.id as string;

    const managerCreated = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Team ${stamp}`, teamAccount.json.data.id, { ownerUserId: ids.get('SALES_EXECUTIVE') }), manager);
    assert.equal(managerCreated.status, 201, managerCreated.json.message);
    remember('enquiries', managerCreated);
    assert.equal((await request(port, 'GET', `/api/enquiries/${managerCreated.json.data.id}`, undefined, executive)).status, 200);

    const outside = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Outside ${stamp}`, outsideAccount.json.data.id, { ownerUserId: ids.get('SERVICE_EXECUTIVE') }), admin);
    assert.equal(outside.status, 201, outside.json.message);
    remember('enquiries', outside);
    assert.equal((await request(port, 'GET', `/api/enquiries/${outside.json.data.id}`, undefined, manager)).status, 404);
    assert.equal((await request(port, 'GET', `/api/enquiries/${ownId}`, undefined, otherToken)).status, 404);

    const keptContact = await request(port, 'PUT', `/api/enquiries/${ownId}`, enquiryBody(`Enq Own ${stamp}`, outsideAccount.json.data.id, { contactId: ownContact.json.data.id }), admin);
    assert.equal(keptContact.status, 400);
    assert.equal((await request(port, 'GET', `/api/enquiries/${ownId}`, undefined, executive)).json.data.accountId, ownAccount.json.data.id);

    const sameTitle = await request(port, 'POST', '/api/enquiries/duplicates', enquiryBody(`enq   own ${stamp}`, ownAccount.json.data.id), executive);
    assert.equal(sameTitle.status, 200);
    assert.equal(sameTitle.json.data.length, 1);
    assert.equal(sameTitle.json.data[0].id, ownId);
    const adminPreview = await request(port, 'POST', '/api/enquiries/duplicates', enquiryBody(`Enq Own ${stamp}`, ownAccount.json.data.id), admin);
    assert.equal(adminPreview.status, 200);
    assert.equal(adminPreview.json.data.length, 1);
    assert.equal(adminPreview.json.data[0].id, ownId);
    assert.equal((await request(port, 'POST', '/api/enquiries/duplicates', enquiryBody(`Enq Own ${stamp}`, ownAccount.json.data.id), otherToken)).status, 404);
    const blocked = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Own ${stamp}`, ownAccount.json.data.id), executive);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.json.data.matches.length, 1);
    assert.equal(blocked.json.data.matches[0].id, ownId);
    const shortReason = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Own ${stamp}`, ownAccount.json.data.id, { duplicateOverrideReason: 'short' }), executive);
    assert.equal(shortReason.status, 400);
    const overrideReason = `Separate requirement for ${stamp}`;
    const second = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Own ${stamp}`, ownAccount.json.data.id, { duplicateOverrideReason: overrideReason }), executive);
    assert.equal(second.status, 201, second.json.message);
    remember('enquiries', second);
    assert.notEqual(second.json.data.enquiryNo, created.json.data.enquiryNo);
    const overrideAudit = await pool.query<{ action: string; metadata: string }>(
      `SELECT action, metadata::text AS metadata FROM audit_logs WHERE entity_id = $1 AND action = 'enquiry.duplicate_override'`,
      [second.json.data.id]
    );
    assert.equal(overrideAudit.rowCount, 1);
    assert.equal(overrideAudit.rows[0].metadata.includes(overrideReason), true);
    assert.equal(overrideAudit.rows[0].metadata.includes(ownId), true);
    const blockedEdit = await request(port, 'PUT', `/api/enquiries/${second.json.data.id}`, enquiryBody('Enq Own ' + stamp, ownAccount.json.data.id), executive);
    assert.equal(blockedEdit.status, 409);
    const allowedEdit = await request(port, 'PUT', `/api/enquiries/${second.json.data.id}`, enquiryBody(`Enq Own ${stamp}`, ownAccount.json.data.id, { duplicateOverrideReason: overrideReason }), executive);
    assert.equal(allowedEdit.status, 200, allowedEdit.json.message);

    const [raceA, raceB] = await Promise.all([
      request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Race A ${stamp}`, teamAccount.json.data.id), manager),
      request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Race B ${stamp}`, teamAccount.json.data.id), manager)
    ]);
    assert.equal(raceA.status, 201, raceA.json.message);
    assert.equal(raceB.status, 201, raceB.json.message);
    remember('enquiries', raceA);
    remember('enquiries', raceB);
    assert.notEqual(raceA.json.data.enquiryNo, raceB.json.data.enquiryNo);

    assert.equal((await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'QUALIFIED' }, executive)).status, 400);
    assert.equal((await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'CONVERTED' }, executive)).status, 400);
    assert.equal((await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'CLOSED' }, executive)).status, 400);
    const contacted = await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'CONTACTED' }, executive);
    assert.equal(contacted.status, 200);
    const qualified = await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'QUALIFIED' }, executive);
    assert.equal(qualified.status, 200);
    assert.equal((await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'CONVERTED' }, admin)).status, 400);
    const closed = await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'CLOSED', closeReasonId: reasonId }, executive);
    assert.equal(closed.status, 200);
    assert.equal(closed.json.data.status, 'CLOSED');
    assert.equal((await request(port, 'PATCH', `/api/enquiries/${ownId}/status`, { status: 'CONTACTED' }, admin)).status, 400);

    const rejected = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Rejected ${stamp}`, ownAccount.json.data.id), executive);
    assert.equal(rejected.status, 201, rejected.json.message);
    remember('enquiries', rejected);
    const notQualified = await request(port, 'PATCH', `/api/enquiries/${rejected.json.data.id}/status`, { status: 'NOT_QUALIFIED', closeReasonId: reasonId }, executive);
    assert.equal(notQualified.status, 200);
    assert.equal((await request(port, 'PATCH', `/api/enquiries/${rejected.json.data.id}/status`, { status: 'CONVERTED' }, admin)).status, 400);
    assert.equal((await request(port, 'PATCH', `/api/enquiries/${rejected.json.data.id}/status`, { status: 'QUALIFIED' }, admin)).status, 400);
    await assert.rejects(
      pool.query(`UPDATE enquiries SET status = 'CONVERTED', converted_at = CURRENT_TIMESTAMP WHERE id = $1`, [rejected.json.data.id]),
      (error: { message?: string }) => /qualified/i.test(error.message ?? '')
    );

    if (currency.json.data.currencyCode) {
      const priced = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Value ${stamp}`, ownAccount.json.data.id, { expectedValue: '1250.5' }), executive);
      assert.equal(priced.status, 201, priced.json.message);
      remember('enquiries', priced);
      assert.equal(priced.json.data.currencyCode, currency.json.data.currencyCode);
      assert.equal(priced.json.data.expectedValue, '1250.50');
      const unchanged = await request(port, 'PUT', `/api/enquiries/${priced.json.data.id}`, enquiryBody(`Enq Value ${stamp}`, ownAccount.json.data.id, { expectedValue: '1250.50' }), executive);
      assert.equal(unchanged.status, 200, unchanged.json.message);
      assert.equal(unchanged.json.data.currencyCode, currency.json.data.currencyCode);
      const cleared = await request(port, 'PUT', `/api/enquiries/${priced.json.data.id}`, enquiryBody(`Enq Value ${stamp}`, ownAccount.json.data.id, { expectedValue: null }), executive);
      assert.equal(cleared.status, 200);
      assert.equal(cleared.json.data.expectedValue, null);
      assert.equal(cleared.json.data.currencyCode, null);
    } else {
      const priced = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq Value ${stamp}`, ownAccount.json.data.id, { expectedValue: '1250.5' }), executive);
      assert.equal(priced.status, 409);
    }

    const listed = await request(port, 'GET', `/api/enquiries?q=${encodeURIComponent('DROP TABLE')}&status=NEW&page=1&pageSize=1&sort=enquiryNo&direction=asc`, undefined, admin);
    assert.equal(listed.status, 200);
    const injection = await request(port, 'POST', '/api/enquiries', enquiryBody(`Enq '; DROP TABLE enquiries; -- ${stamp}`, ownAccount.json.data.id), admin);
    assert.equal(injection.status, 201, injection.json.message);
    remember('enquiries', injection);
    const filtered = await request(port, 'GET', `/api/enquiries?accountId=${ownAccount.json.data.id}&priority=MEDIUM&page=1&pageSize=5`, undefined, executive);
    assert.equal(filtered.status, 200);
    assert.ok(filtered.json.pagination && filtered.json.pagination.total >= 1);
    assert.equal(toPublicError({ code: '23505', message: 'duplicate key value violates unique constraint enquiries_enquiry_no_key' }).message, 'A database error occurred');

    const audit = await pool.query<{ action: string; metadata: string }>(
      'SELECT action, metadata::text AS metadata FROM audit_logs WHERE entity_id = $1',
      [ownId]
    );
    const actions = audit.rows.map((row) => row.action);
    assert.ok(actions.includes('enquiry.created'));
    assert.ok(actions.includes('enquiry.status_changed'));
    const metadata = audit.rows.map((row) => row.metadata).join(' ');
    assert.equal(metadata.includes(requirement), false);
  } finally {
    server.close();
  }
});
