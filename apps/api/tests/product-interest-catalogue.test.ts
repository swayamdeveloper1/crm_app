import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { validateInterestPayload, validateMasterUpdate } from '@packages/validation';

process.env.RUNTIME = 'worker';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'product-interest-catalogue-test-secret!!';
process.env.DATABASE_URL = 'postgresql://mock:mock@127.0.0.1:5432/mock';
process.env.CLIENT_URL = 'http://localhost:5173';

let app: typeof import('../src/app').default;
let envConfig: typeof import('../src/config/environment').default;
let setWorkerDbConnector: typeof import('../src/config/database').setWorkerDbConnector;
let withRequestDb: typeof import('../src/config/database').withRequestDb;
let PostgresRateLimitStore: typeof import('../src/middleware/rateLimit').PostgresRateLimitStore;
let setRateLimitStore: typeof import('../src/middleware/rateLimit').setRateLimitStore;

const ADMIN_ID = '30000000-0000-4000-8000-000000000001';
const ACCOUNT_ID = '20000000-0000-4000-8000-000000000001';
const INACTIVE_ACCOUNT_ID = '20000000-0000-4000-8000-000000000002';
const CAT_ID = '40000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '50000000-0000-4000-8000-000000000001';
const INTEREST_ID = '60000000-0000-4000-8000-000000000001';
const CREATED_CAT_ID = '40000000-0000-4000-8000-000000000099';
const CREATED_SUB_ID = '41000000-0000-4000-8000-000000000099';

const ROLE_GRANTS = [
  { code: 'product_interest.read', scope: 'ALL' },
  { code: 'product_interest.write', scope: 'ALL' },
  { code: 'products.read', scope: 'ALL' },
  { code: 'masters.read', scope: 'ALL' },
  { code: 'masters.write', scope: 'ALL' }
];

function createMockDb(options?: { hasProductColumn?: boolean }) {
  const hasProductColumn = options?.hasProductColumn !== false;
  const insertedParams: unknown[][] = [];
  const categories = [{ id: CAT_ID, code: 'PIPING', label: 'Piping', is_active: true }];
  const subcategories: Array<{ id: string; category_id: string; category_label: string; label: string; is_active: boolean }> = [];
  const interestRow = {
    id: INTEREST_ID,
    account_id: ACCOUNT_ID,
    account_name: 'Apex Builders',
    account_type: 'Contractor',
    industry: 'Construction',
    account_is_active: true,
    project_id: null,
    project_name: null,
    opportunity_id: null,
    category_id: CAT_ID,
    category_label: 'Piping',
    category_code: 'PIPING',
    subcategory_id: null,
    subcategory_label: null,
    product_id: PRODUCT_ID,
    product_code: 'SYNTH-001',
    product_name: 'MS Pipe 50mm',
    product_default_price: '450.00',
    interest_level: 'HIGH',
    activity_id: null,
    visit_id: null,
    updated_at: '2026-11-30T09:00:00.000Z',
    recorded_by: 'Admin User'
  };

  async function runQuery(text: string, params: unknown[] = []) {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.includes('information_schema.columns') && sql.includes("column_name = 'product_id'")) {
      return hasProductColumn ? { rows: [{ '?column?': 1 }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (!hasProductColumn && sql.includes('i.product_id')) {
      throw Object.assign(new Error('column i.product_id does not exist'), { code: '42703' });
    }
    if (sql.startsWith('SELECT request_count FROM rate_limit_counters') || sql.includes('INTO rate_limit_counters')) {
      return { rows: [{ request_count: 1 }], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE rate_limit_counters')) return { rows: [], rowCount: 1 };
    if (sql.includes('FROM users u') && sql.includes('login_name') && sql.includes('WHERE u.id = $1')) {
      return {
        rows: [{
          id: ADMIN_ID, email: 'admin@test.local', name: 'Admin User', login_name: 'admin@test.local', is_active: true,
          team_id: null, manager_user_id: null, token_version: 1, password_hash: 'h', roles: ['ADMIN']
        }],
        rowCount: 1
      };
    }
    if (sql.includes('SELECT p.code, rp.scope') && sql.includes('FROM user_roles ur')) {
      return { rows: ROLE_GRANTS, rowCount: ROLE_GRANTS.length };
    }
    if (sql.includes('FROM roles r') && sql.includes('json_agg')) {
      return { rows: [{ id: CAT_ID, code: 'ADMIN', name: 'Admin', is_system: true, grants: [] }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO audit_logs')) return { rows: [{ id: 'audit-1' }], rowCount: 1 };

    if (sql.includes('FROM users WHERE id = $1') || sql.includes('FROM users u LEFT JOIN teams')) {
      return { rows: [{ id: ADMIN_ID, name: 'Admin User', full_name: 'Admin User', team_id: null, team_name: null }], rowCount: 1 };
    }
    if (sql.startsWith('SELECT id, is_active FROM accounts WHERE id = $1')) {
      if (params[0] === ACCOUNT_ID) return { rows: [{ id: ACCOUNT_ID, is_active: true }], rowCount: 1 };
      if (params[0] === INACTIVE_ACCOUNT_ID) return { rows: [{ id: INACTIVE_ACCOUNT_ID, is_active: false }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('SELECT id FROM interest_categories WHERE id = $1 AND is_active = TRUE')) {
      return params[0] === CAT_ID ? { rows: [{ id: CAT_ID }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('SELECT id FROM interest_categories WHERE id = $1')) {
      return categories.some((c) => c.id === params[0]) ? { rows: [{ id: params[0] }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('SELECT id FROM products WHERE id = $1')) {
      return params[0] === PRODUCT_ID ? { rows: [{ id: PRODUCT_ID }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (sql.includes('FOR UPDATE')) {
      return params[0] === INTEREST_ID ? { rows: [{ id: INTEREST_ID, product_id: PRODUCT_ID }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('UPDATE product_interests SET')) return { rows: [{ id: params[0] }], rowCount: 1 };
    if (sql.startsWith('INSERT INTO product_interests')) {
      insertedParams.push(params);
      return { rows: [{ id: INTEREST_ID }], rowCount: 1 };
    }
    if (sql.includes('FROM product_interests i') && sql.includes('WHERE i.id = $1')) {
      return { rows: [interestRow], rowCount: 1 };
    }
    if (sql.includes('SELECT COUNT(*)::int AS total FROM product_interests')) {
      return { rows: [{ total: 1 }], rowCount: 1 };
    }
    if (sql.includes('FROM product_interests i') && sql.includes('LIMIT $')) {
      const q = String(params.find((p) => typeof p === 'string' && String(p).startsWith('%')) ?? '').toLowerCase();
      if (q && !interestRow.product_name.toLowerCase().includes(q.replace(/%/g, ''))) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [interestRow], rowCount: 1 };
    }
    if (sql.startsWith('SELECT id, code, label FROM interest_categories')) {
      return { rows: categories, rowCount: categories.length };
    }
    if (sql.startsWith('SELECT id, category_id, label FROM interest_subcategories')) {
      return { rows: subcategories, rowCount: subcategories.length };
    }
    if (sql.includes('MAX(CASE i.interest_level')) {
      return {
        rows: [
          { account_id: ACCOUNT_ID, account_name: 'Apex Builders', account_type: 'Contractor', industry: 'Construction', account_is_active: true, code: 'PIPING', rank: 3 },
          { account_id: INACTIVE_ACCOUNT_ID, account_name: 'Alaknanda Inactive', account_type: 'Customer', industry: 'Real estate', account_is_active: false, code: 'PIPING', rank: 1 }
        ],
        rowCount: 2
      };
    }
    if (sql.startsWith('SELECT id, code, label, is_active FROM ')) {
      if (sql.includes('FROM interest_categories')) return { rows: categories, rowCount: categories.length };
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('SELECT s.id, s.category_id, c.label AS category_label')) {
      return { rows: subcategories, rowCount: subcategories.length };
    }
    if (sql.startsWith('INSERT INTO interest_categories')) {
      const row = { id: CREATED_CAT_ID, code: String(params[0]), label: String(params[1]), is_active: true };
      categories.push(row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO interest_subcategories')) {
      const row = { id: CREATED_SUB_ID, category_id: String(params[0]), category_label: 'Piping', label: String(params[1]), is_active: true };
      subcategories.push(row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE interest_subcategories SET label = $2')) {
      const existing = subcategories.find((s) => s.id === params[0]);
      if (!existing) return { rows: [], rowCount: 0 };
      existing.label = String(params[1]);
      existing.is_active = Boolean(params[2]);
      return { rows: [{ id: existing.id }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }

  return {
    insertedParams,
    connector: () => ({
      query: runQuery,
      release: () => undefined,
      end: async () => undefined
    })
  };
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

function request(port: number, method: string, urlPath: string, token: string, body?: unknown) {
  return new Promise<{ status: number; json: any }>((resolve, reject) => {
    const payload = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
      Authorization: `Bearer ${token}`
    };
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

test('validateInterestPayload and validateMasterUpdate validate optional productId and categoryId', () => {
  const ok = validateInterestPayload({
    accountId: ACCOUNT_ID,
    categoryId: CAT_ID,
    productId: PRODUCT_ID,
    interestLevel: 'HIGH'
  });
  assert.equal(ok.isValid, true);
  assert.equal(ok.value?.productId, PRODUCT_ID);

  const badProduct = validateInterestPayload({
    accountId: ACCOUNT_ID,
    categoryId: CAT_ID,
    productId: 'not-a-uuid',
    interestLevel: 'HIGH'
  });
  assert.equal(badProduct.isValid, false);

  const okMaster = validateMasterUpdate({ label: 'Valves', categoryId: CAT_ID, isActive: true });
  assert.equal(okMaster.isValid, true);
  assert.equal(okMaster.value?.categoryId, CAT_ID);

  const badMaster = validateMasterUpdate({ label: 'Valves', categoryId: 'bad-uuid' });
  assert.equal(badMaster.isValid, false);
});

test('Product Interest connects optionally to Catalogue products and Interest Masters support creation/editing', async () => {
  ({ default: app } = await import('../src/app'));
  ({ default: envConfig } = await import('../src/config/environment'));
  ({ setWorkerDbConnector, withRequestDb } = await import('../src/config/database'));
  ({ PostgresRateLimitStore, setRateLimitStore } = await import('../src/middleware/rateLimit'));
  setRateLimitStore(new PostgresRateLimitStore());

  const mock = createMockDb();
  setWorkerDbConnector(mock.connector as unknown as Parameters<typeof setWorkerDbConnector>[0]);

  const token = jwt.sign({ id: ADMIN_ID, email: 'admin@test.local', roles: ['ADMIN'], tv: 1 }, envConfig.jwt.secret, { expiresIn: '1h' });
  const server = http.createServer(async (req, res) => withRequestDb(() => Promise.resolve(app(req, res))));
  const port = await listen(server);

  try {
    const created = await request(port, 'POST', '/api/product-interests', token, {
      accountId: ACCOUNT_ID,
      categoryId: CAT_ID,
      productId: PRODUCT_ID,
      interestLevel: 'HIGH'
    });
    assert.equal(created.status, 201, created.json.message);
    assert.equal(created.json.data.productId, PRODUCT_ID);
    assert.equal(created.json.data.productCode, 'SYNTH-001');
    assert.equal(created.json.data.productName, 'MS Pipe 50mm');
    assert.equal(mock.insertedParams[0][5], PRODUCT_ID);
    assert.equal(mock.insertedParams[0][6], `product:${PRODUCT_ID}`);

    const badProduct = await request(port, 'POST', '/api/product-interests', token, {
      accountId: ACCOUNT_ID,
      categoryId: CAT_ID,
      productId: '50000000-0000-4000-8000-000000000999',
      interestLevel: 'HIGH'
    });
    assert.equal(badProduct.status, 400);

    const searchByProd = await request(port, 'GET', '/api/product-interests?q=MS+Pipe', token);
    assert.equal(searchByProd.status, 200);
    assert.equal(searchByProd.json.data.records.length, 1);

    const missByProd = await request(port, 'GET', '/api/product-interests?q=NonexistentItem', token);
    assert.equal(missByProd.status, 200);
    assert.equal(missByProd.json.data.records.length, 0);

    const catCreate = await request(port, 'POST', '/api/masters/interest_categories', token, { label: 'Pumps', isActive: true });
    assert.equal(catCreate.status, 201, catCreate.json.message);
    assert.equal(catCreate.json.data.code, 'PUMPS');

    const subNoCat = await request(port, 'POST', '/api/masters/interest_subcategories', token, { label: 'Monoblock', isActive: true });
    assert.equal(subNoCat.status, 400);

    const subCreate = await request(port, 'POST', '/api/masters/interest_subcategories', token, { label: 'Submersible', categoryId: CAT_ID, isActive: true });
    assert.equal(subCreate.status, 201, subCreate.json.message);

    const subUpdate = await request(port, 'PUT', `/api/masters/interest_subcategories/${CREATED_SUB_ID}`, token, { label: 'Submersible Pro', isActive: true });
    assert.equal(subUpdate.status, 200, subUpdate.json.message);

    const lists = await request(port, 'GET', '/api/masters/lists', token);
    assert.equal(lists.status, 200);
    assert.ok(Array.isArray(lists.json.data.interest_categories));
    assert.ok(Array.isArray(lists.json.data.interest_subcategories));
    assert.equal(lists.json.data.interest_subcategories[0].label, 'Submersible Pro');

    // Simulate unmigrated DB (migration 031 not yet run): GET & non-product POST still succeed, linking a product gives clean 409
    const unmigratedMock = createMockDb({ hasProductColumn: false });
    setWorkerDbConnector(unmigratedMock.connector as unknown as Parameters<typeof setWorkerDbConnector>[0]);

    const legacyGet = await request(port, 'GET', '/api/product-interests', token);
    assert.equal(legacyGet.status, 200);
    assert.equal(legacyGet.json.data.records.length, 1);

    const legacyPost = await request(port, 'POST', '/api/product-interests', token, {
      accountId: ACCOUNT_ID,
      categoryId: CAT_ID,
      interestLevel: 'MEDIUM'
    });
    assert.equal(legacyPost.status, 201, legacyPost.json.message);

    const blockedProductPost = await request(port, 'POST', '/api/product-interests', token, {
      accountId: ACCOUNT_ID,
      categoryId: CAT_ID,
      productId: PRODUCT_ID,
      interestLevel: 'HIGH'
    });
    assert.equal(blockedProductPost.status, 409);

    // Inactive accounts: excluded from crossSell, blocked for new inserts (400), allowed when updating an existing row (200), and specific 400 validation errors surface cleanly
    setWorkerDbConnector(mock.connector as unknown as Parameters<typeof setWorkerDbConnector>[0]);
    const summaryRes = await request(port, 'GET', '/api/product-interests', token);
    assert.equal(summaryRes.status, 200);
    const inactiveAcct = summaryRes.json.data.accounts.find((a: { accountId: string }) => a.accountId === INACTIVE_ACCOUNT_ID);
    assert.equal(inactiveAcct?.accountIsActive, false);

    const inactiveCreate = await request(port, 'POST', '/api/product-interests', token, {
      accountId: INACTIVE_ACCOUNT_ID,
      categoryId: CAT_ID,
      interestLevel: 'HIGH'
    });
    assert.equal(inactiveCreate.status, 400);
    assert.equal(inactiveCreate.json.message, 'Choose an active account');

    const inactiveUpdate = await request(port, 'PUT', `/api/product-interests/${INTEREST_ID}`, token, {
      accountId: INACTIVE_ACCOUNT_ID,
      categoryId: CAT_ID,
      productId: PRODUCT_ID,
      interestLevel: 'MEDIUM'
    });
    assert.equal(inactiveUpdate.status, 200, inactiveUpdate.json.message);

    const badValidation = await request(port, 'POST', '/api/product-interests', token, {
      accountId: 'bad-id',
      categoryId: CAT_ID,
      interestLevel: 'HIGH'
    });
    assert.equal(badValidation.status, 400);
    assert.equal(badValidation.json.message, 'Choose an account');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
