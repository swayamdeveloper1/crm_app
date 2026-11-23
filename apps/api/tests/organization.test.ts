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

function request(port: number, method: string, urlPath: string, body?: unknown, token?: string) {
  return new Promise<{ status: number; json: { success?: boolean; message?: string; data?: any; errors?: Record<string, string> } }>((resolve, reject) => {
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

const profile = {
  legalName: 'Local CRM Profile',
  displayName: 'Local CRM',
  addressLine1: '1 Test Street',
  addressLine2: '',
  city: 'Dubai',
  region: 'Dubai',
  postalCode: '00000',
  countryCode: 'AE',
  taxIdLabel: 'VAT',
  taxIdValue: 'VAT100200',
  secondaryTaxIdLabel: '',
  secondaryTaxIdValue: '',
  currencyCode: 'AED',
  timezone: 'Asia/Dubai',
  contactEmail: 'office@swayam.com',
  contactPhone: '+971 4 000 0000',
  website: 'https://example.com'
};

test('organization profile access and validation', { skip: enabled ? false : 'local development credentials are not present' }, async () => {
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(credentialsPath, 'utf8')) as { accounts: Account[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    const tokens = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/v1/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
    }
    const admin = tokens.get('ADMIN')!;
    const readers = ['SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE'].map((role) => tokens.get(role)!);

    assert.equal((await request(port, 'GET', '/api/v1/masters/organization')).status, 401);
    assert.equal((await request(port, 'POST', '/api/v1/masters/organization', profile)).status, 401);
    assert.equal((await request(port, 'PUT', '/api/v1/masters/organization', profile)).status, 401);

    for (const token of readers) {
      assert.equal((await request(port, 'GET', '/api/v1/masters/organization', undefined, token)).status, 200);
      assert.equal((await request(port, 'POST', '/api/v1/masters/organization', profile, token)).status, 403);
      assert.equal((await request(port, 'PUT', '/api/v1/masters/organization', profile, token)).status, 403);
    }

    const before = await request(port, 'GET', '/api/v1/masters/organization', undefined, admin);
    assert.equal(before.status, 200);
    const createdNow = !before.json.data;
    if (createdNow) {
      const created = await request(port, 'POST', '/api/v1/masters/organization', profile, admin);
      assert.equal(created.status, 201, created.json.message);
      assert.equal(created.json.data.legalName, profile.legalName);
      assert.notEqual(created.json.data.id, undefined);
    }
    const duplicate = await request(port, 'POST', '/api/v1/masters/organization', profile, admin);
    assert.equal(duplicate.status, 409);

    const invalidEmail = await request(port, 'PUT', '/api/v1/masters/organization', { ...profile, contactEmail: 'not-an-email' }, admin);
    assert.equal(invalidEmail.status, 400);
    assert.equal(invalidEmail.json.errors?.contactEmail !== undefined, true);
    const invalidCurrency = await request(port, 'PUT', '/api/v1/masters/organization', { ...profile, currencyCode: 'US' }, admin);
    assert.equal(invalidCurrency.status, 400);
    const invalidZone = await request(port, 'PUT', '/api/v1/masters/organization', { ...profile, timezone: 'Not/AZone' }, admin);
    assert.equal(invalidZone.status, 400);

    const current = await request(port, 'GET', '/api/v1/masters/organization', undefined, admin);
    const injectedName = "Robert'); DROP TABLE organization_profile;--";
    const injected = await request(port, 'PUT', '/api/v1/masters/organization', { ...current.json.data, legalName: injectedName }, admin);
    assert.equal(injected.status, 200, injected.json.message);
    assert.equal(injected.json.data.legalName, injectedName);
    const stillThere = await request(port, 'GET', '/api/v1/masters/organization', undefined, admin);
    assert.equal(stillThere.status, 200);
    assert.equal(stillThere.json.data.legalName, injectedName);

    const restored = await request(port, 'PUT', '/api/v1/masters/organization', current.json.data, admin);
    assert.equal(restored.status, 200, restored.json.message);
    assert.equal(restored.json.data.legalName, current.json.data.legalName);

    const audit = await request(port, 'GET', '/api/v1/audit', undefined, admin);
    const organizationEntries = (audit.json.data as { action: string; metadata?: unknown }[]).filter((entry) => entry.action.startsWith('organization.'));
    const actions = organizationEntries.map((entry) => entry.action);
    assert.equal(actions.includes('organization.updated'), true);
    if (createdNow) assert.equal(actions.includes('organization.created'), true);
    const auditText = JSON.stringify(organizationEntries);
    assert.equal(auditText.toLowerCase().includes('password'), false);
    assert.equal(auditText.toLowerCase().includes('token'), false);
    for (const account of accounts) assert.equal(auditText.includes(account.password), false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
