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

const ids = { accounts: [] as string[], visits: [] as string[], interests: [] as string[], observations: [] as string[] };

test.after(async () => {
  const clear = async (sql: string, values: string[]) => { if (values.length) await pool.query(sql, [values]); };
  await clear('DELETE FROM competitor_observations WHERE id = ANY($1::uuid[])', ids.observations);
  await clear('DELETE FROM product_interests WHERE id = ANY($1::uuid[])', ids.interests);
  await clear('DELETE FROM visits WHERE id = ANY($1::uuid[])', ids.visits);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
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
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode || 0, json: text && text.startsWith('{') ? JSON.parse(text) : {} });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('visits, product interest, and competitor observations respect the four roles', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  const roles = (await pool.query<{ code: string }>('SELECT code FROM roles WHERE is_system = TRUE ORDER BY code')).rows.map((row) => row.code);
  assert.deepEqual(roles, ['ADMIN', 'SALES_EXECUTIVE', 'SALES_MANAGER', 'SERVICE_EXECUTIVE']);
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
    }
    const admin = tokens.get('ADMIN')!;
    const manager = tokens.get('SALES_MANAGER')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    const account = await request(port, 'POST', '/api/accounts', { legalName: `Field Acct ${stamp}`, displayName: `Field Acct ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const planned = new Date(Date.now() + 86400000).toISOString();
    const visit = await request(port, 'POST', '/api/visits', { mode: 'PLAN', accountId: account.json.data.id, visitType: 'SITE', plannedAt: planned }, executive);
    assert.equal(visit.status, 201, visit.json.message);
    ids.visits.push(visit.json.data.id);
    assert.equal(visit.json.data.status, 'PLANNED');
    assert.equal(visit.json.data.locationCaptured, false);
    assert.equal((await request(port, 'GET', `/api/visits/${visit.json.data.id}`, undefined, service)).status, 404);
    assert.equal((await request(port, 'GET', `/api/visits/${visit.json.data.id}`, undefined, manager)).status, 200);
    assert.equal((await request(port, 'GET', `/api/visits/${visit.json.data.id}`, undefined, admin)).status, 200);
    const checked = await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-in`, {}, executive);
    assert.equal(checked.status, 200, checked.json.message);
    assert.equal(checked.json.data.status, 'CHECKED_IN');
    assert.equal(checked.json.data.locationCaptured, false);
    const done = await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-out`, { outcome: 'Need a revised offer', nextAction: 'Send the revised offer' }, executive);
    assert.equal(done.status, 200, done.json.message);
    assert.equal(done.json.data.status, 'COMPLETED');
    const ownService = await request(port, 'POST', '/api/visits', { mode: 'LOG', accountId: account.json.data.id, visitType: 'COMPLAINT', outcome: 'Service visit logged' }, service);
    assert.equal(ownService.status, 201, ownService.json.message);
    ids.visits.push(ownService.json.data.id);
    assert.equal((await request(port, 'GET', `/api/visits/${ownService.json.data.id}`, undefined, executive)).status, 404);

    assert.equal((await request(port, 'GET', '/api/product-interests', undefined, service)).status, 403);
    assert.equal((await request(port, 'GET', '/api/competitor-observations', undefined, service)).status, 403);
    const categories = await request(port, 'GET', '/api/product-interests/categories', undefined, executive);
    assert.equal(categories.status, 200);
    assert.ok(categories.json.data.length >= 5);
    const piping = categories.json.data.find((row: { code: string }) => row.code === 'PIPING');
    const interest = await request(port, 'POST', '/api/product-interests', { accountId: account.json.data.id, categoryId: piping.id, subcategoryId: piping.subcategories[0].id, interestLevel: 'HIGH' }, executive);
    assert.equal(interest.status, 201, interest.json.message);
    ids.interests.push(interest.json.data.id);
    const duplicate = await request(port, 'POST', '/api/product-interests', { accountId: account.json.data.id, categoryId: piping.id, subcategoryId: piping.subcategories[0].id, interestLevel: 'LOW' }, executive);
    assert.equal(duplicate.status, 409);
    const summary = await request(port, 'GET', '/api/product-interests', undefined, executive);
    assert.equal(summary.status, 200);
    assert.equal(summary.json.data.accounts.length, 1);
    assert.ok(summary.json.data.crossSell[0].includes('Field Acct'));
    assert.equal((await request(port, 'GET', '/api/product-interests', undefined, service)).status, 403);

    const observation = await request(port, 'POST', '/api/competitor-observations', {
      competitorName: `Field Rival ${stamp}`, accountId: account.json.data.id, visitId: visit.json.data.id,
      pricingPosition: 'BELOW', pricingNote: 'about 3 percent', leadTime: '7 days', strengths: 'Local stock', weaknesses: 'Thin range', observedOn: '2026-11-18'
    }, executive);
    assert.equal(observation.status, 201, observation.json.message);
    ids.observations.push(observation.json.data.id);
    const list = await request(port, 'GET', `/api/competitor-observations?q=${encodeURIComponent(`Field Rival ${stamp}`)}`, undefined, manager);
    assert.equal(list.status, 200);
    assert.equal(list.json.data.observationCount, 1);
    assert.equal(list.json.data.accountCount, 1);
    assert.equal((await request(port, 'GET', `/api/competitor-observations/${observation.json.data.id}`, undefined, service)).status, 403);
    const edited = await request(port, 'PUT', `/api/competitor-observations/${observation.json.data.id}`, {
      competitorName: `Field Rival ${stamp}`, accountId: account.json.data.id, pricingPosition: 'AT_PAR', observedOn: '2026-11-18', strengths: 'Updated stock'
    }, executive);
    assert.equal(edited.status, 200, edited.json.message);
    assert.equal(edited.json.data.pricingPosition, 'AT_PAR');
  } finally {
    server.close();
  }
});
