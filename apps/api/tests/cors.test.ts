import assert from 'node:assert';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import app from '../src/app';
import { allowedHeaders, allowedMethods, isOriginAllowed } from '../src/config/cors';

const productionOrigin = 'https://crm-app-f28.pages.dev';

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function request(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string
): Promise<{ status: number; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path,
      method,
      headers: {
        ...headers,
        ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {})
      }
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('production origin is accepted and other origins are rejected', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousClientUrl = process.env.CLIENT_URL;
  process.env.NODE_ENV = 'production';
  process.env.CLIENT_URL = productionOrigin;
  try {
    assert.strictEqual(isOriginAllowed(productionOrigin), true);
    assert.strictEqual(isOriginAllowed('https://evil.example'), false);
    assert.strictEqual(isOriginAllowed('http://localhost:5173'), false);
    assert.strictEqual(isOriginAllowed(undefined), true);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    process.env.CLIENT_URL = previousClientUrl;
  }
});

test('wildcard client URL does not allow an arbitrary origin when credentials are enabled', () => {
  const previousClientUrl = process.env.CLIENT_URL;
  process.env.CLIENT_URL = '*';
  try {
    assert.strictEqual(isOriginAllowed('https://evil.example'), false);
  } finally {
    process.env.CLIENT_URL = previousClientUrl;
  }
});

test('preflight, login, and error responses carry CORS headers only for the configured origin', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousClientUrl = process.env.CLIENT_URL;
  process.env.NODE_ENV = 'production';
  process.env.CLIENT_URL = productionOrigin;
  const server = http.createServer(app);
  const port = await listen(server);
  try {
    const preflight = await request(port, 'OPTIONS', '/api/auth/login', {
      Origin: productionOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization'
    });
    assert.strictEqual(preflight.headers['access-control-allow-origin'], productionOrigin);
    assert.strictEqual(preflight.headers['access-control-allow-credentials'], 'true');
    const methods = String(preflight.headers['access-control-allow-methods'] || '');
    for (const method of allowedMethods) assert.ok(methods.includes(method), methods);
    const headers = String(preflight.headers['access-control-allow-headers'] || '').toLowerCase();
    for (const header of allowedHeaders) assert.ok(headers.includes(header.toLowerCase()), headers);

    const login = await request(
      port,
      'POST',
      '/api/auth/login',
      { Origin: productionOrigin },
      JSON.stringify({})
    );
    assert.strictEqual(login.status, 400);
    assert.strictEqual(login.headers['access-control-allow-origin'], productionOrigin);

    const missing = await request(port, 'GET', '/api/not-a-route', { Origin: productionOrigin });
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(missing.headers['access-control-allow-origin'], productionOrigin);

    const rejected = await request(port, 'OPTIONS', '/api/auth/login', {
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization'
    });
    assert.notStrictEqual(rejected.headers['access-control-allow-origin'], 'https://evil.example');
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    process.env.CLIENT_URL = previousClientUrl;
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
