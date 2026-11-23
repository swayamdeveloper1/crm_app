import assert from 'node:assert';
import http from 'node:http';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import './dbGuard';
import config from '../src/config/environment';
import { AddressInfo } from 'node:net';
import express from 'express';
import app from '../src/app';
import { toPublicError } from '../src/utils/appError';
import { assertSeedEnvironment } from '../src/db/seedGuard';
import { listMigrationIds } from '../src/db/migrate';
import {
  AUTH_FAIL_LIMIT,
  authFailureLimiter,
  RateLimitStore,
  resetMemoryRateLimitStore,
  setRateLimitStore
} from '../src/middleware/rateLimit';

test('public errors hide database and stack details', () => {
  const pgError = Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
    code: '23505'
  });
  const sanitized = toPublicError(pgError);
  assert.strictEqual(sanitized.statusCode, 500);
  assert.strictEqual(sanitized.message, 'A database error occurred');
  assert.ok(!sanitized.message.includes('users_email_key'));

  const timeout = toPublicError(new Error('timeout exceeded when trying to connect'));
  assert.strictEqual(timeout.statusCode, 503);
  assert.strictEqual(timeout.message, 'The service is temporarily unavailable');
  assert.ok(!timeout.message.includes('timeout'));

  const refused = toPublicError(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5433'), { code: 'ECONNREFUSED' }));
  assert.strictEqual(refused.statusCode, 503);
  assert.ok(!refused.message.includes('5433'));

  const invalidLogin = toPublicError(Object.assign(new Error('Invalid email or password'), { statusCode: 401 }));
  assert.strictEqual(invalidLogin.statusCode, 401);
  assert.strictEqual(invalidLogin.message, 'Invalid email or password');
});

test('seed guard rejects non-development environments', () => {
  assert.throws(() => assertSeedEnvironment('production'), /Seed refused/);
  assert.throws(() => assertSeedEnvironment('staging'), /Seed refused/);
  assert.doesNotThrow(() => assertSeedEnvironment('development'));
});

test('migration files are ordered', () => {
  const ids = listMigrationIds();
  assert.ok(ids.includes('001_starter_identity.sql'));
  const sorted = [...ids].sort();
  assert.deepStrictEqual(ids, sorted);
});

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function request(port: number, method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; json: { message?: string; success?: boolean } }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : '';
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload)
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path,
      method,
      headers
    }, (res) => {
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

test('expired tokens are rejected', async () => {
  const token = jwt.sign(
    { id: '11111111-1111-4111-8111-111111111111', email: 'expired@example.com', roles: ['ADMIN'], tv: 0 },
    config.jwt.secret,
    { expiresIn: -10 }
  );
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    const response = await request(port, 'GET', '/api/auth/me', undefined, token);
    assert.strictEqual(response.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('public registration is removed', async () => {
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    const response = await request(port, 'POST', '/api/auth/register', {
      email: 'new@example.com',
      password: 'secret12',
      name: 'New User'
    });
    assert.strictEqual(response.status, 404);
    assert.strictEqual(response.json.success, false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('unauthenticated profile and quotation requests are rejected before data access', async () => {
  resetMemoryRateLimitStore();
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    for (const path of ['/api/auth/me', '/api/quotations?page=1&pageSize=100', '/api/quotations/27129368-e811-4e56-868c-f728b2b61b8c']) {
      const response = await request(port, 'GET', path);
      assert.strictEqual(response.status, 401, path);
      assert.strictEqual(response.json.message, 'Authentication token required');
    }
  } finally {
    resetMemoryRateLimitStore();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('a database connection timeout does not become an authentication failure', async () => {
  const failingStore: RateLimitStore = {
    async getCount() { return 0; },
    async increment() { throw new Error('timeout exceeded when trying to connect'); },
    async decrement() { return undefined; }
  };
  setRateLimitStore(failingStore);
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    const missing = await request(port, 'GET', '/api/auth/me');
    assert.strictEqual(missing.status, 503);
    assert.strictEqual(missing.json.message, 'The service is temporarily unavailable');
    const presented = await request(port, 'GET', '/api/quotations', undefined, 'not-a-session-token');
    assert.strictEqual(presented.status, 503);
    assert.notStrictEqual(presented.json.message, 'Invalid or expired authentication token');
  } finally {
    resetMemoryRateLimitStore();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('authentication limiter blocks further attempts after the failure budget', async () => {
  resetMemoryRateLimitStore();
  const limiterApp = express();
  limiterApp.set('trust proxy', 1);
  limiterApp.use(express.json());
  limiterApp.post('/api/auth/login', authFailureLimiter, (_req, res) => {
    res.status(401).json({ success: false, message: 'Invalid email or password' });
  });

  const server = http.createServer(limiterApp);
  const port = await listen(server);
  try {
    for (let attempt = 0; attempt < AUTH_FAIL_LIMIT; attempt += 1) {
      const response = await request(port, 'POST', '/api/auth/login', { email: 'a@b.com', password: 'wrong12' });
      assert.strictEqual(response.status, 401);
    }
    const blocked = await request(port, 'POST', '/api/auth/login', { email: 'a@b.com', password: 'wrong12' });
    assert.strictEqual(blocked.status, 429);
    assert.match(blocked.json.message || '', /Too many requests/);

    resetMemoryRateLimitStore();
    const concurrent = await Promise.all(
      Array.from({ length: 8 }, () => request(port, 'POST', '/api/auth/login', { email: 'a@b.com', password: 'wrong12' }))
    );
    const blockedCount = concurrent.filter((response) => response.status === 429).length;
    const failedCount = concurrent.filter((response) => response.status === 401).length;
    assert.ok(blockedCount >= 1);
    assert.ok(failedCount <= AUTH_FAIL_LIMIT);
  } finally {
    resetMemoryRateLimitStore();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
