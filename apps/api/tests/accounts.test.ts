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
  await pool.query(`DELETE FROM contacts WHERE account_id IN (SELECT id FROM accounts WHERE legal_name LIKE 'Acct Test %')`);
  await pool.query(`DELETE FROM accounts WHERE legal_name LIKE 'Acct Test %'`);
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

test('accounts authorization, duplicates, lifecycle, and audit', { skip: fs.existsSync(credentialsPath) ? false : 'local development credentials are not present' }, async () => {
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
      name: 'Acct Test Executive',
      email: `acct.test.${stamp}@crmtest.local`,
      password: 'TempPass123',
      roleCodes: ['SALES_EXECUTIVE']
    }, admin);
    assert.equal(other.status, 201, other.json.message);
    const otherLogin = await request(port, 'POST', '/api/auth/login', { email: `acct.test.${stamp}@crmtest.local`, password: 'TempPass123' });
    assert.equal(otherLogin.status, 200);
    const otherToken = otherLogin.json.data.token;

    const base = (name: string, extra: Record<string, unknown> = {}) => ({
      legalName: name,
      displayName: name,
      primaryEmail: `${name.split(' ').join('.').toLowerCase()}@crmtest.local`,
      primaryPhone: `98100${String(stamp).slice(-5)}`,
      ...extra
    });

    assert.equal((await request(port, 'POST', '/api/accounts', base(`Acct Test Service ${stamp}`), service)).status, 403);

    const forged = await request(port, 'POST', '/api/accounts', base(`Acct Test Forged ${stamp}`, { ownerUserId: ids.get('ADMIN'), primaryPhone: '9820011122', primaryEmail: `forged.${stamp}@crmtest.local` }), executive);
    assert.equal(forged.status, 403);

    const created = await request(port, 'POST', '/api/accounts', base(`Acct Test Own ${stamp}`, { primaryPhone: '9820011133', primaryEmail: `own.${stamp}@crmtest.local`, gstNumber: `27ABCDE${String(stamp).slice(-4)}F1Z5` }), executive);
    assert.equal(created.status, 201, created.json.message);
    assert.match(created.json.data.accountCode, /^ACC-\d{6}$/);
    assert.equal(created.json.data.ownerUserId, ids.get('SALES_EXECUTIVE'));
    const ownId = created.json.data.id as string;

    const managerCreated = await request(port, 'POST', '/api/accounts', base(`Acct Test Team ${stamp}`, { ownerUserId: ids.get('SALES_EXECUTIVE'), primaryPhone: '9820011144', primaryEmail: `team.${stamp}@crmtest.local` }), manager);
    assert.equal(managerCreated.status, 201, managerCreated.json.message);
    assert.equal((await request(port, 'GET', `/api/accounts/${managerCreated.json.data.id}`, undefined, manager)).status, 200);

    const outside = await request(port, 'POST', '/api/accounts', base(`Acct Test Outside ${stamp}`, { ownerUserId: ids.get('SERVICE_EXECUTIVE'), primaryPhone: '9820011155', primaryEmail: `outside.${stamp}@crmtest.local` }), admin);
    assert.equal(outside.status, 201, outside.json.message);
    assert.equal((await request(port, 'GET', `/api/accounts/${outside.json.data.id}`, undefined, manager)).status, 404);
    assert.equal((await request(port, 'GET', `/api/accounts/${outside.json.data.id}`, undefined, admin)).status, 200);
    assert.equal((await request(port, 'GET', `/api/accounts/${ownId}`, undefined, otherToken)).status, 404);
    assert.equal((await request(port, 'PUT', `/api/accounts/${ownId}`, base(`Acct Test Own ${stamp}`, { primaryPhone: '9820011133', primaryEmail: `own.${stamp}@crmtest.local` }), service)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/accounts/${ownId}/deactivate`, {}, executive)).status, 403);

    const duplicateName = await request(port, 'POST', '/api/accounts', { legalName: `  acct   test own ${stamp} `, displayName: 'Different Display', primaryPhone: '9830011100', primaryEmail: `othername.${stamp}@crmtest.local` }, admin);
    assert.equal(duplicateName.status, 409);
    assert.ok(duplicateName.json.data.matches[0].matchedOn.includes('legal name'));
    const duplicatePhone = await request(port, 'POST', '/api/accounts', { legalName: `Acct Test Phone ${stamp}`, displayName: `Acct Test Phone ${stamp}`, primaryPhone: '98200 11133' }, admin);
    assert.equal(duplicatePhone.status, 409);
    assert.ok(duplicatePhone.json.data.matches.some((match: { matchedOn: string[] }) => match.matchedOn.includes('phone')));
    const duplicateEmail = await request(port, 'POST', '/api/accounts', { legalName: `Acct Test Mail ${stamp}`, displayName: `Acct Test Mail ${stamp}`, primaryEmail: `OWN.${stamp}@crmtest.local` }, admin);
    assert.equal(duplicateEmail.status, 409);
    assert.ok(duplicateEmail.json.data.matches.some((match: { matchedOn: string[] }) => match.matchedOn.includes('email')));
    const duplicateGst = await request(port, 'POST', '/api/accounts', { legalName: `Acct Test Gst ${stamp}`, displayName: `Acct Test Gst ${stamp}`, gstNumber: created.json.data.gstNumber.toLowerCase() }, admin);
    assert.equal(duplicateGst.status, 409);
    assert.ok(duplicateGst.json.data.matches.some((match: { matchedOn: string[] }) => match.matchedOn.includes('GST number')));

    const override = await request(port, 'POST', '/api/accounts', {
      legalName: `Acct Test Own ${stamp}`,
      displayName: `Acct Test Override ${stamp}`,
      primaryPhone: '9840011100',
      primaryEmail: `override.${stamp}@crmtest.local`,
      duplicateOverrideReason: 'Separate legal entity confirmed'
    }, admin);
    assert.equal(override.status, 201, override.json.message);
    assert.notEqual(override.json.data.accountCode, created.json.data.accountCode);

    const skipped = await request(port, 'PATCH', `/api/accounts/${ownId}/status`, { status: 'CUSTOMER' }, executive);
    assert.equal(skipped.status, 400);
    const qualified = await request(port, 'PATCH', `/api/accounts/${ownId}/status`, { status: 'QUALIFIED' }, executive);
    assert.equal(qualified.status, 200);
    assert.equal(qualified.json.data.lifecycleStatus, 'QUALIFIED');
    const customer = await request(port, 'PATCH', `/api/accounts/${ownId}/status`, { status: 'CUSTOMER' }, executive);
    assert.equal(customer.status, 200);
    assert.equal(customer.json.data.id, ownId);

    const deactivated = await request(port, 'PATCH', `/api/accounts/${ownId}/deactivate`, {}, manager);
    assert.equal(deactivated.status, 200);
    assert.equal(deactivated.json.data.isActive, false);
    assert.equal(deactivated.json.data.lifecycleStatus, 'INACTIVE');
    const stillThere = await request(port, 'GET', `/api/accounts/${ownId}`, undefined, executive);
    assert.equal(stillThere.status, 200);

    const people = await request(port, 'POST', '/api/accounts', {
      legalName: `Acct Test People ${stamp}`,
      displayName: `Acct Test People ${stamp}`,
      contacts: [
        { fullName: 'Rahul Sharma', designation: 'Director', email: `rahul.${stamp}@crmtest.local`, mobile: '9811111111', buyingRole: 'DECISION_MAKER', isPrimary: true },
        { fullName: 'Priya Patel', designation: 'Manager', email: `priya.${stamp}@crmtest.local`, mobile: '9822222222', buyingRole: 'INFLUENCER', isPrimary: false },
        { fullName: 'Amit Shah', designation: 'Engineer', email: `amit.${stamp}@crmtest.local`, mobile: '9833333333', buyingRole: 'END_USER', isPrimary: false },
        { fullName: 'Amit Shah', designation: 'Engineer', email: `amit.${stamp}@crmtest.local`, mobile: '9833333333', buyingRole: 'END_USER', isPrimary: false }
      ]
    }, admin);
    assert.equal(people.status, 201, people.json.message);
    const peopleId = people.json.data.id as string;
    const contactList = await request(port, 'GET', `/api/contacts?accountId=${peopleId}&pageSize=20`, undefined, admin);
    assert.equal(contactList.status, 200);
    assert.equal(contactList.json.data.length, 3);
    const names = (contactList.json.data as { id: string; fullName: string; accountName: string; isPrimary: boolean }[]).map((row) => row.fullName).sort();
    assert.deepEqual(names, ['Amit Shah', 'Priya Patel', 'Rahul Sharma']);
    assert.ok((contactList.json.data as { accountName: string }[]).every((row) => row.accountName === `Acct Test People ${stamp}`));
    const rahul = (contactList.json.data as { id: string; fullName: string; isPrimary: boolean }[]).find((row) => row.fullName === 'Rahul Sharma');
    assert.equal(rahul?.isPrimary, true);
    const edited = await request(port, 'PUT', `/api/contacts/${rahul!.id}`, {
      accountId: peopleId,
      fullName: 'Rahul S. Sharma',
      designation: 'Director',
      email: `rahul.${stamp}@crmtest.local`,
      mobile: '9811111111',
      buyingRole: 'DECISION_MAKER',
      isPrimary: true
    }, admin);
    assert.equal(edited.status, 200, edited.json.message);
    const reread = await request(port, 'GET', `/api/contacts?accountId=${peopleId}&q=${encodeURIComponent('Rahul S')}`, undefined, admin);
    assert.equal(reread.json.data.length, 1);
    assert.equal(reread.json.data[0].fullName, 'Rahul S. Sharma');
    assert.equal(reread.json.data[0].id, rahul!.id);
    const retry = await request(port, 'POST', '/api/accounts', {
      legalName: `Acct Test People ${stamp}`,
      displayName: `Acct Test People ${stamp}`,
      contacts: [{ fullName: 'Rahul Sharma', email: `rahul.${stamp}@crmtest.local`, isPrimary: true }]
    }, admin);
    assert.equal(retry.status, 409);
    const stillThree = await request(port, 'GET', `/api/contacts?accountId=${peopleId}&pageSize=20`, undefined, admin);
    assert.equal(stillThree.json.pagination?.total ?? stillThree.json.data.length, 3);
    const bad = await request(port, 'POST', '/api/accounts', {
      legalName: `Acct Test Bad Contact ${stamp}`,
      displayName: `Acct Test Bad Contact ${stamp}`,
      contacts: [{ fullName: 'A' }, { fullName: 'One Primary', isPrimary: true }, { fullName: 'Two Primary', isPrimary: true }]
    }, admin);
    assert.equal(bad.status, 400);
    const absent = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent(`Acct Test Bad Contact ${stamp}`)}`, undefined, admin);
    assert.equal(absent.json.data.some((row: { displayName: string }) => row.displayName === `Acct Test Bad Contact ${stamp}`), false);
    const noContactPermission = await request(port, 'POST', '/api/accounts', {
      legalName: `Acct Test Service People ${stamp}`,
      displayName: `Acct Test Service People ${stamp}`,
      contacts: [{ fullName: 'Service Contact' }]
    }, service);
    assert.equal(noContactPermission.status, 403);

    const injection = await request(port, 'POST', '/api/accounts', {
      legalName: `Acct Test '; DROP TABLE accounts; -- ${stamp}`,
      displayName: `Acct Test Safe ${stamp}`,
      primaryEmail: `safe.${stamp}@crmtest.local`
    }, admin);
    assert.equal(injection.status, 201, injection.json.message);
    const listed = await request(port, 'GET', `/api/accounts?q=${encodeURIComponent('DROP TABLE')}&pageSize=5&page=1&sort=displayName&direction=asc`, undefined, admin);
    assert.equal(listed.status, 200);
    assert.ok(listed.json.data.some((row: { id: string }) => row.id === injection.json.data.id));
    assert.equal(toPublicError({ code: '23505', message: 'duplicate key value violates unique constraint accounts_pkey' }).message, 'A database error occurred');

    const page = await request(port, 'GET', '/api/accounts?page=1&pageSize=1&lifecycleStatus=INACTIVE', undefined, executive);
    assert.equal(page.status, 200);
    assert.equal(page.json.data.length, 1);
    assert.ok(page.json.pagination && page.json.pagination.total >= 1);

    const audit = await request(port, 'GET', `/api/audit?entityId=${ownId}&pageSize=100`, undefined, admin);
    const actions = (audit.json.data as { action: string; entity_id: string }[]).filter((row) => row.entity_id === ownId).map((row) => row.action);
    assert.ok(actions.includes('account.created'));
    assert.ok(actions.includes('account.status_changed'));
    assert.ok(actions.includes('account.deactivated'));
    const overrideAuditLog = await request(port, 'GET', `/api/audit?entityId=${override.json.data.id}&pageSize=100`, undefined, admin);
    const overrideAudit = (overrideAuditLog.json.data as { action: string; entity_id: string }[]).some((row) => row.entity_id === override.json.data.id && row.action === 'account.duplicate_override');
    assert.equal(overrideAudit, true);
    assert.equal(JSON.stringify(audit.json.data).toLowerCase().includes('temppass123'), false);
  } finally {
    server.close();
  }
});
