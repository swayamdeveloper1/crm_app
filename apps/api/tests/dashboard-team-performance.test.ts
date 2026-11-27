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

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any };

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

test('team performance returns ranked executives for managers and stays scoped', {
  skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present'
}, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    const tokens = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
    }

    assert.equal((await request(port, 'GET', '/api/dashboard/team-performance')).status, 401);

    const manager = await request(port, 'GET', '/api/dashboard/team-performance?preset=this_month', undefined, tokens.get('SALES_MANAGER'));
    assert.equal(manager.status, 200, manager.json.message);
    assert.ok(Array.isArray(manager.json.data.executives));
    assert.ok(manager.json.data.totals);
    assert.ok(manager.json.data.leaderboard);
    assert.ok(manager.json.data.insights);
    assert.ok(Array.isArray(manager.json.data.salesTrend));
    assert.ok(manager.json.data.totals.deltas);
    assert.ok(manager.json.data.range.previousFrom);
    assert.equal(manager.json.data.range.preset, 'this_month');
    for (const row of manager.json.data.executives) {
      assert.ok(row.userId);
      assert.ok(typeof row.performanceScore === 'number');
      assert.ok(typeof row.rank === 'number');
      assert.ok(row.scoreBreakdown);
      assert.ok(row.deltas);
      assert.ok(typeof row.contributionShare === 'number');
    }

    const admin = await request(port, 'GET', '/api/dashboard/team-performance?preset=financial_year', undefined, tokens.get('ADMIN'));
    assert.equal(admin.status, 200, admin.json.message);
    assert.ok(admin.json.data.team.memberCount >= manager.json.data.team.memberCount);

    const executive = await request(port, 'GET', '/api/dashboard/team-performance?preset=30d', undefined, tokens.get('SALES_EXECUTIVE'));
    assert.equal(executive.status, 200, executive.json.message);
    assert.ok(executive.json.data.executives.length >= 1);
    assert.ok(executive.json.data.executives.every((row: { userId: string }) => typeof row.userId === 'string'));

    const bad = await request(port, 'GET', '/api/dashboard/team-performance?preset=custom&from=2026-05-02&to=2026-05-01', undefined, tokens.get('SALES_MANAGER'));
    assert.equal(bad.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
