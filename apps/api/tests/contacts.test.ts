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
test.after(async () => {
  await pool.query(`DELETE FROM contacts WHERE full_name LIKE 'Contact Test %' OR account_id IN (SELECT id FROM accounts WHERE legal_name LIKE 'Contact Acct %')`);
  await pool.query(`DELETE FROM accounts WHERE legal_name LIKE 'Contact Acct %'`);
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

const credentialsPath = path.resolve(__dirname, '../.dev-credentials.json');

test('contacts authorization, duplicates, primary contact, and audit', { skip: fs.existsSync(credentialsPath) ? false : 'local development credentials are not present' }, async () => {
  const database = await pool.query<{ name: string }>('SELECT current_database() AS name');
  assert.equal(database.rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(credentialsPath, 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  const phone = (prefix: string) => `${prefix}${String(stamp).slice(-8)}`;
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
      name: 'Contact Test Executive',
      email: `contact.test.${stamp}@crmtest.local`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(other.status, 201, other.json.message);
    const otherLogin = await request(port, 'POST', '/api/auth/login', { email: `contact.test.${stamp}@crmtest.local`, password: 'TempPass123' });
    assert.equal(otherLogin.status, 200);
    const otherToken = otherLogin.json.data.token as string;

    const accountBody = (name: string, extra: Record<string, unknown> = {}) => ({
      legalName: name,
      displayName: name,
      primaryEmail: `${name.split(' ').join('.').toLowerCase()}.${stamp}@crmtest.local`,
      ...extra
    });
    const ownAccount = await request(port, 'POST', '/api/accounts', accountBody(`Contact Acct Own ${stamp}`), executive);
    assert.equal(ownAccount.status, 201, ownAccount.json.message);
    const teamAccount = await request(port, 'POST', '/api/accounts', accountBody(`Contact Acct Team ${stamp}`, { ownerUserId: ids.get('SALES_EXECUTIVE') }), manager);
    assert.equal(teamAccount.status, 201, teamAccount.json.message);
    const outsideAccount = await request(port, 'POST', '/api/accounts', accountBody(`Contact Acct Outside ${stamp}`, { ownerUserId: ids.get('SERVICE_EXECUTIVE') }), admin);
    assert.equal(outsideAccount.status, 201, outsideAccount.json.message);
    const ownAccountId = ownAccount.json.data.id as string;
    const teamAccountId = teamAccount.json.data.id as string;
    const outsideAccountId = outsideAccount.json.data.id as string;

    const contactBody = (name: string, accountId: string, extra: Record<string, unknown> = {}) => ({
      fullName: name,
      accountId,
      ...extra
    });

    assert.equal((await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Service ${stamp}`, ownAccountId), service)).status, 403);
    const missing = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Missing ${stamp}`, '00000000-0000-4000-8000-000000000000'), admin);
    assert.equal(missing.status, 404);

    const created = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Own ${stamp}`, ownAccountId, {
      email: `secret.mail.${stamp}@crmtest.local`,
      mobile: phone('91'),
      whatsappNumber: phone('92'),
      designation: 'Buyer',
      buyingRole: 'DECISION_MAKER',
      isPrimary: true,
      notes: `private-note-${stamp}`,
      createdBy: ids.get('ADMIN')
    }), executive);
    assert.equal(created.status, 201, created.json.message);
    assert.equal(created.json.data.createdBy, ids.get('SALES_EXECUTIVE'));
    assert.equal(created.json.data.accountId, ownAccountId);
    assert.equal(created.json.data.isPrimary, true);
    const ownId = created.json.data.id as string;

    const managerCreated = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Team ${stamp}`, teamAccountId, { buyingRole: 'APPROVER' }), manager);
    assert.equal(managerCreated.status, 201, managerCreated.json.message);
    assert.equal((await request(port, 'GET', `/api/contacts/${managerCreated.json.data.id}`, undefined, manager)).status, 200);

    const outside = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Outside ${stamp}`, outsideAccountId), admin);
    assert.equal(outside.status, 201, outside.json.message);
    assert.equal((await request(port, 'GET', `/api/contacts/${outside.json.data.id}`, undefined, manager)).status, 404);
    assert.equal((await request(port, 'GET', `/api/contacts/${outside.json.data.id}`, undefined, admin)).status, 200);
    assert.equal((await request(port, 'GET', `/api/contacts/${ownId}`, undefined, otherToken)).status, 404);
    assert.equal((await request(port, 'GET', `/api/contacts/${ownId}`, undefined, service)).status, 404);
    const serviceList = await request(port, 'GET', '/api/contacts', undefined, service);
    assert.equal(serviceList.status, 200);
    assert.equal(serviceList.json.data.length, 0);
    assert.equal((await request(port, 'PUT', `/api/contacts/${ownId}`, contactBody(`Contact Test Own ${stamp}`, ownAccountId), service)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/contacts/${ownId}/deactivate`, {}, service)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/contacts/${ownId}/deactivate`, {}, executive)).status, 403);

    const moved = await request(port, 'PUT', `/api/contacts/${ownId}`, contactBody(`Contact Test Own ${stamp}`, outsideAccountId, {
      email: `secret.mail.${stamp}@crmtest.local`,
      mobile: phone('91'),
      isPrimary: true
    }), executive);
    assert.equal(moved.status, 404);
    const unchanged = await request(port, 'GET', `/api/contacts/${ownId}`, undefined, executive);
    assert.equal(unchanged.json.data.accountId, ownAccountId);

    const adminMove = await request(port, 'PUT', `/api/contacts/${outside.json.data.id}`, contactBody(`Contact Test Outside ${stamp}`, teamAccountId), admin);
    assert.equal(adminMove.status, 200, adminMove.json.message);
    assert.equal(adminMove.json.data.accountId, teamAccountId);

    const duplicateEmail = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Mail ${stamp}`, ownAccountId, { email: `SECRET.MAIL.${stamp}@crmtest.local` }), executive);
    assert.equal(duplicateEmail.status, 409);
    assert.ok(duplicateEmail.json.data.matches[0].matchedOn.includes('email'));
    assert.equal(duplicateEmail.json.data.matches[0].hidden, false);
    const override = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Mail ${stamp}`, ownAccountId, {
      email: `secret.mail.${stamp}@crmtest.local`,
      duplicateOverrideReason: 'Confirmed a second person'
    }), executive);
    assert.equal(override.status, 201, override.json.message);
    assert.notEqual(override.json.data.id, ownId);

    const phoneCheck = await request(port, 'POST', '/api/contacts/duplicates', contactBody(`Contact Test Phone ${stamp}`, ownAccountId, { mobile: phone('91') }), executive);
    assert.equal(phoneCheck.status, 200);
    assert.equal(phoneCheck.json.data.matches.length, 0);
    assert.ok(phoneCheck.json.data.warnings.some((match: { matchedOn: string[] }) => match.matchedOn.includes('mobile')));
    const sharedPhone = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Phone ${stamp}`, ownAccountId, { mobile: phone('91'), buyingRole: 'END_USER' }), executive);
    assert.equal(sharedPhone.status, 201, sharedPhone.json.message);
    const secondPhone = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Blank ${stamp}`, ownAccountId), executive);
    const thirdPhone = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Blank Two ${stamp}`, ownAccountId), executive);
    assert.equal(secondPhone.status, 201);
    assert.equal(thirdPhone.status, 201);

    const secondPrimary = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Primary ${stamp}`, ownAccountId, { isPrimary: true, buyingRole: 'INFLUENCER' }), executive);
    assert.equal(secondPrimary.status, 201, secondPrimary.json.message);
    const firstAfter = await request(port, 'GET', `/api/contacts/${ownId}`, undefined, executive);
    assert.equal(firstAfter.json.data.isPrimary, false);
    assert.equal(secondPrimary.json.data.isPrimary, true);
    const primaryCount = await pool.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM contacts WHERE account_id = $1 AND is_primary = TRUE AND is_active = TRUE',
      [ownAccountId]
    );
    assert.equal(primaryCount.rows[0].n, 1);

    const rivalA = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Race A ${stamp}`, teamAccountId), manager);
    const rivalB = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Race B ${stamp}`, teamAccountId), manager);
    assert.equal(rivalA.status, 201);
    assert.equal(rivalB.status, 201);
    const [raceA, raceB] = await Promise.all([
      request(port, 'PUT', `/api/contacts/${rivalA.json.data.id}`, contactBody(`Contact Test Race A ${stamp}`, teamAccountId, { isPrimary: true }), manager),
      request(port, 'PUT', `/api/contacts/${rivalB.json.data.id}`, contactBody(`Contact Test Race B ${stamp}`, teamAccountId, { isPrimary: true }), manager)
    ]);
    assert.equal(raceA.status, 200, raceA.json.message);
    assert.equal(raceB.status, 200, raceB.json.message);
    const raceCount = await pool.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM contacts WHERE account_id = $1 AND is_primary = TRUE AND is_active = TRUE',
      [teamAccountId]
    );
    assert.equal(raceCount.rows[0].n, 1);

    const retired = await request(port, 'PATCH', `/api/contacts/${secondPrimary.json.data.id}/deactivate`, {}, manager);
    assert.equal(retired.status, 200);
    assert.equal(retired.json.data.isActive, false);
    assert.equal(retired.json.data.isPrimary, false);
    assert.equal(retired.json.data.id, secondPrimary.json.data.id);
    const accountStill = await request(port, 'GET', `/api/accounts/${ownAccountId}`, undefined, executive);
    assert.equal(accountStill.status, 200);
    assert.equal(accountStill.json.data.isActive, true);
    const kept = await request(port, 'GET', `/api/contacts/${secondPrimary.json.data.id}`, undefined, executive);
    assert.equal(kept.status, 200);
    assert.equal(kept.json.data.isActive, false);

    const inactiveAccount = await request(port, 'POST', '/api/accounts', accountBody(`Contact Acct Idle ${stamp}`), admin);
    assert.equal((await request(port, 'PATCH', `/api/accounts/${inactiveAccount.json.data.id}/deactivate`, {}, admin)).status, 200);
    const blocked = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test Idle ${stamp}`, inactiveAccount.json.data.id), admin);
    assert.equal(blocked.status, 409);

    const injection = await request(port, 'POST', '/api/contacts', contactBody(`Contact Test '; DROP TABLE contacts; -- ${stamp}`, ownAccountId, { buyingRole: 'END_USER' }), admin);
    assert.equal(injection.status, 201, injection.json.message);
    const listed = await request(port, 'GET', `/api/contacts?q=${encodeURIComponent('DROP TABLE')}&accountId=${ownAccountId}&buyingRole=END_USER&page=1&pageSize=1&sort=fullName&direction=asc`, undefined, admin);
    assert.equal(listed.status, 200);
    assert.equal(listed.json.data.length, 1);
    assert.ok(listed.json.pagination && listed.json.pagination.total >= 1);
    assert.equal(toPublicError({ code: '23505', message: 'duplicate key value violates unique constraint contacts_pkey' }).message, 'A database error occurred');

    const audit = await pool.query<{ action: string; metadata: string }>(
      `SELECT action, metadata::text AS metadata FROM audit_logs WHERE entity_id = $1 OR entity_id = $2`,
      [ownId, override.json.data.id]
    );
    const actions = audit.rows.filter((row) => row.action).map((row) => row.action);
    assert.ok(actions.includes('contact.created'));
    assert.ok(actions.includes('contact.primary_changed'));
    assert.ok(actions.includes('contact.duplicate_override'));
    const moveAudit = await pool.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action = 'contact.account_changed'`,
      [outside.json.data.id]
    );
    assert.equal(moveAudit.rowCount, 1);
    const retiredAudit = await pool.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action = 'contact.deactivated'`,
      [secondPrimary.json.data.id]
    );
    assert.equal(retiredAudit.rowCount, 1);
    const metadata = audit.rows.map((row) => row.metadata).join(' ').toLowerCase();
    assert.equal(metadata.includes(`secret.mail.${stamp}`), false);
    assert.equal(metadata.includes(phone('91')), false);
    assert.equal(metadata.includes(phone('92')), false);
    assert.equal(metadata.includes(`private-note-${stamp}`), false);
    assert.equal(metadata.includes('temppass123'), false);
  } finally {
    server.close();
  }
});
