import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';

process.env.RUNTIME = 'worker';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'sales-trend-test-jwt-secret-32chars!!';
process.env.DATABASE_URL = 'postgresql://mock:mock@127.0.0.1:5432/mock';
process.env.CLIENT_URL = 'http://localhost:5173';

let app: typeof import('../src/app').default;
let envConfig: typeof import('../src/config/environment').default;
let setWorkerDbConnector: typeof import('../src/config/database').setWorkerDbConnector;
let withRequestDb: typeof import('../src/config/database').withRequestDb;
let PostgresRateLimitStore: typeof import('../src/middleware/rateLimit').PostgresRateLimitStore;
let setRateLimitStore: typeof import('../src/middleware/rateLimit').setRateLimitStore;
let isIsoMonth: typeof import('../src/modules/dashboard/dashboard.executive').isIsoMonth;

const TEAM_A = '10000000-0000-4000-8000-0000000000a1';
const USERS = {
  admin: '30000000-0000-4000-8000-000000000001',
  sales1: '30000000-0000-4000-8000-000000000002',
  sales2: '30000000-0000-4000-8000-000000000003',
  service1: '30000000-0000-4000-8000-000000000004'
} as const;

const ROLE_GRANTS: Record<string, Array<{ code: string; scope: string }>> = {
  ADMIN: [
    { code: 'opportunities.read', scope: 'ALL' },
    { code: 'accounts.read', scope: 'ALL' },
    { code: 'enquiries.read', scope: 'ALL' },
    { code: 'reports.read', scope: 'ALL' }
  ],
  SALES_EXECUTIVE: [
    { code: 'opportunities.read', scope: 'OWN' },
    { code: 'accounts.read', scope: 'OWN' },
    { code: 'reports.read', scope: 'OWN' }
  ],
  SERVICE_EXECUTIVE: [
    { code: 'complaints.read', scope: 'ASSIGNED' },
    { code: 'reports.read', scope: 'ASSIGNED' }
  ]
};

const USER_DIR = [
  { id: USERS.admin, email: 'admin@test.local', name: 'Admin', teamId: null, roles: ['ADMIN'] },
  { id: USERS.sales1, email: 'sales1@test.local', name: 'Sales One', teamId: TEAM_A, roles: ['SALES_EXECUTIVE'] },
  { id: USERS.sales2, email: 'sales2@test.local', name: 'Sales Two', teamId: TEAM_A, roles: ['SALES_EXECUTIVE'] },
  { id: USERS.service1, email: 'svc1@test.local', name: 'Service One', teamId: null, roles: ['SERVICE_EXECUTIVE'] }
];

const WON_DEALS = [
  { period: '2026-10', ownerId: USERS.sales1, value: 100000 },
  { period: '2026-11', ownerId: USERS.sales1, value: 150000 },
  { period: '2026-11', ownerId: USERS.sales2, value: 50000 },
  { period: '2027-01', ownerId: USERS.sales1, value: 0 },
  { period: '2027-02', ownerId: USERS.sales1, value: 250000 }
];

function createMockDb() {
  const rateLimits = new Map<string, number>();

  return async () => ({
    async query<T extends Record<string, unknown>>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, ' ').trim();

      if (sql.startsWith('INSERT INTO rate_limit_counters')) {
        const k = String(params[0]);
        const n = (rateLimits.get(k) ?? 0) + 1;
        rateLimits.set(k, n);
        return { rows: [{ request_count: n }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.startsWith('SELECT request_count FROM rate_limit_counters')) {
        return { rows: [{ request_count: rateLimits.get(String(params[0])) ?? 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.startsWith('UPDATE rate_limit_counters')) return { rows: [] as T[], rowCount: 1 } as never;

      if (sql.includes('FROM users u') && sql.includes('login_name') && sql.includes('WHERE u.id = $1')) {
        const u = USER_DIR.find((item) => item.id === params[0]);
        if (!u) return { rows: [] as T[], rowCount: 0 } as never;
        return {
          rows: [{
            id: u.id, email: u.email, name: u.name, login_name: u.email, is_active: true,
            team_id: u.teamId, manager_user_id: null, token_version: 1, password_hash: 'h', roles: u.roles
          }] as unknown as T[],
          rowCount: 1
        } as never;
      }

      if (sql.includes('SELECT p.code, rp.scope') && sql.includes('FROM user_roles ur')) {
        const u = USER_DIR.find((item) => item.id === params[0]);
        const grants = (u?.roles ?? []).flatMap((role) => ROLE_GRANTS[role] ?? []);
        return { rows: grants as unknown as T[], rowCount: grants.length } as never;
      }

      if (sql.includes('FROM roles r') && sql.includes('json_agg')) {
        return {
          rows: [{ id: '40000000-0000-4000-8000-000000000001', code: 'SALES_EXECUTIVE', name: 'Sales Executive', is_system: true, grants: [] }] as unknown as T[],
          rowCount: 1
        } as never;
      }

      if (sql.startsWith('SELECT timezone, to_char')) {
        return { rows: [{ timezone: 'Asia/Kolkata', today: '2026-11-27', currency_code: 'INR' }] as unknown as T[], rowCount: 1 } as never;
      }

      if (sql.includes('SELECT DISTINCT to_char(o.closed_at')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const periods = [...new Set(WON_DEALS.filter((d) => d.value > 0 && (!ownerParam || d.ownerId === ownerParam)).map((d) => d.period))];
        return { rows: periods.map((period) => ({ period })) as unknown as T[], rowCount: periods.length } as never;
      }

      if (sql.includes('FROM opportunities o') && sql.includes("WHERE o.status = 'WON'") && sql.includes('GROUP BY 1')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const dateStrings = params.filter((p): p is string => typeof p === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p));
        const from = dateStrings[0];
        const to = dateStrings[1];
        const byPeriod = new Map<string, { value: number; deals: number }>();
        for (const d of WON_DEALS) {
          if (ownerParam && d.ownerId !== ownerParam) continue;
          const date = `${d.period}-15`;
          if (from && date < from) continue;
          if (to && date > to) continue;
          if (d.value === 0) continue;
          const cur = byPeriod.get(d.period) ?? { value: 0, deals: 0 };
          cur.value += d.value;
          cur.deals += 1;
          byPeriod.set(d.period, cur);
        }
        const rows = Array.from(byPeriod.entries()).map(([period, stats]) => ({
          period,
          value: stats.value.toFixed(2),
          deals: stats.deals,
          unpriced: 0
        }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.includes('GROUP BY o.currency_code')) {
        return { rows: [] as T[], rowCount: 0 } as never;
      }

      return { rows: [] as T[], rowCount: 0 } as never;
    },
    release: () => undefined,
    end: async () => undefined
  });
}

test.before(async () => {
  const [appMod, envMod, dbMod, rlMod, execMod] = await Promise.all([
    import('../src/app'),
    import('../src/config/environment'),
    import('../src/config/database'),
    import('../src/middleware/rateLimit'),
    import('../src/modules/dashboard/dashboard.executive')
  ]);
  app = appMod.default;
  envConfig = envMod.default;
  setWorkerDbConnector = dbMod.setWorkerDbConnector;
  withRequestDb = dbMod.withRequestDb;
  PostgresRateLimitStore = rlMod.PostgresRateLimitStore;
  setRateLimitStore = rlMod.setRateLimitStore;
  isIsoMonth = execMod.isIsoMonth;
});

function tokenFor(userId: string) {
  const u = USER_DIR.find((item) => item.id === userId)!;
  return jwt.sign({ id: u.id, email: u.email, roles: u.roles, tv: 1 }, envConfig.jwt.secret, { expiresIn: '1h' });
}

test('isIsoMonth validates YYYY-MM format accurately', () => {
  assert.equal(isIsoMonth('2027-02'), true);
  assert.equal(isIsoMonth('2026-12'), true);
  assert.equal(isIsoMonth('2027-13'), false);
  assert.equal(isIsoMonth('2027-00'), false);
  assert.equal(isIsoMonth('2027-02-01'), false);
});

test('GET /api/dashboard/sales-trend returns selected month sales, handles zero baseline safely, and enforces RBAC', async () => {
  setWorkerDbConnector(createMockDb());
  setRateLimitStore(new PostgresRateLimitStore());
  const server = http.createServer((req, res) => {
    void withRequestDb(async () => {
      await new Promise<void>((resolve) => {
        res.on('finish', resolve);
        res.on('close', resolve);
        app(req, res);
      });
    });
  });
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Month with valid prior-month baseline (2026-11 = 200k vs 2026-10 = 100k -> +100%)
    const novRes = await fetch(`${baseUrl}/api/dashboard/sales-trend?month=2026-11`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(novRes.status, 200);
    const nov = (await novRes.json()).data;
    assert.equal(nov.label, 'November 2026');
    assert.equal(nov.selected.value, '200000.00');
    assert.equal(nov.selected.deals, 2);
    assert.equal(nov.previous.value, '100000.00');
    assert.equal(nov.comparison.changePercent, 100);
    assert.equal(nov.comparison.direction, 'up');

    // 2. Month whose preceding month had zero sales (2027-02 = 250k vs 2027-01 = 0 -> changePercent null, no division by zero)
    const febRes = await fetch(`${baseUrl}/api/dashboard/sales-trend?month=2027-02`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(febRes.status, 200);
    const feb = (await febRes.json()).data;
    assert.equal(feb.label, 'February 2027');
    assert.equal(feb.selected.value, '250000.00');
    assert.equal(feb.previous.value, '0.00');
    assert.equal(feb.comparison.changePercent, null);
    assert.match(feb.comparison.message, /no prior-month baseline/i);

    // 3. Zero-sales month (2026-12 = 0.00 vs 2026-11 = 200k -> -100%)
    const decRes = await fetch(`${baseUrl}/api/dashboard/sales-trend?month=2026-12`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(decRes.status, 200);
    const dec = (await decRes.json()).data;
    assert.equal(dec.selected.value, '0.00');
    assert.equal(dec.selected.deals, 0);
    assert.equal(dec.comparison.changePercent, -100);
    assert.equal(dec.comparison.direction, 'down');

    // 4. Sales executive sees only own sales (2026-11 for sales1 = 150k, not 200k)
    const ownRes = await fetch(`${baseUrl}/api/dashboard/sales-trend?month=2026-11`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.sales1)}` }
    });
    assert.equal(ownRes.status, 200);
    const own = (await ownRes.json()).data;
    assert.equal(own.selected.value, '150000.00');

    // 5. Invalid month returns 400
    const badRes = await fetch(`${baseUrl}/api/dashboard/sales-trend?month=2027-99`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(badRes.status, 400);

    // 6. Service executive without opportunities.read gets 403
    const svcRes = await fetch(`${baseUrl}/api/dashboard/sales-trend?month=2027-02`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.service1)}` }
    });
    assert.equal(svcRes.status, 403);

    // 7. Sales executive tampering employeeId gets 403
    const tamperRes = await fetch(`${baseUrl}/api/dashboard/sales-trend?month=2026-11&employeeId=${USERS.sales2}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.sales1)}` }
    });
    assert.equal(tamperRes.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    setWorkerDbConnector(null);
  }
});
