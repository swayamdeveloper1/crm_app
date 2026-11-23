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

const baselinePath = path.resolve(__dirname, 'fixtures/builtin-role-grants.json');
const created = {
  users: [] as string[],
  roles: [] as string[],
  teams: [] as string[],
  accounts: [] as string[],
  visits: [] as string[],
  interests: [] as string[],
  observations: [] as string[],
  products: [] as string[]
};

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any; pagination?: { page: number; pageSize: number; total: number; totalPages: number } };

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
    if (payload.length) req.write(payload);
    req.end();
  });
}

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  await clear('DELETE FROM competitor_observations WHERE id = ANY($1::uuid[])', created.observations);
  await clear('DELETE FROM product_interests WHERE id = ANY($1::uuid[])', created.interests);
  await clear('DELETE FROM visits WHERE id = ANY($1::uuid[])', created.visits);
  await clear('DELETE FROM products WHERE id = ANY($1::uuid[])', created.products);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', created.accounts);
  await clear(`UPDATE teams SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::uuid[])`, created.teams);
  await pool.query(`DELETE FROM role_permissions rp USING roles r WHERE rp.role_id = r.id AND r.is_system = FALSE AND r.code LIKE 'P0\\_%'`);
  await pool.query(`UPDATE roles SET is_active = FALSE, name_key = name_key || ' ' || id::text, updated_at = CURRENT_TIMESTAMP WHERE is_system = FALSE AND is_active = TRUE AND code LIKE 'P0\\_%'`);
  await clear('UPDATE users SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::uuid[])', created.users);
  await pool.end();
});

test('phase 0 team scopes, custom role grants, and paged lists', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) && fs.existsSync(baselinePath) ? false : 'local baseline or credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')) as Array<{ role: string; code: string; scope: string }>;
  const grantKey = (row: { role: string; code: string; scope: string }) => `${row.role}|${row.code}|${row.scope}`;
  const grantsNow = async () => (await pool.query<{ role: string; code: string; scope: string }>(
    `SELECT r.code AS role, p.code, rp.scope
     FROM roles r
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE r.is_system = TRUE
     ORDER BY r.code, p.code, rp.scope`
  )).rows;
  const before = await grantsNow();
  const beforeKeys = new Set(before.map(grantKey));
  for (const row of baseline) assert.equal(beforeKeys.has(grantKey(row)), true, `${row.role} ${row.code} ${row.scope}`);

  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  const password = 'TempPass123';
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
    assert.equal((await request(port, 'GET', '/api/teams')).status, 401);

    const registry = await request(port, 'GET', '/api/roles/registry', undefined, admin);
    const teamView = (registry.json.data.modules as Array<{ permissions: Array<{ code: string; scopes: string[] }> }>)
      .flatMap((group) => group.permissions)
      .find((item) => item.code === 'teams.view');
    assert.deepEqual(teamView?.scopes, ['ALL', 'TEAM', 'OWN', 'NONE']);

    const builtIn = (await request(port, 'GET', '/api/roles', undefined, admin)).json.data as Array<{ id: string; code: string }>;
    const salesManagerRole = builtIn.find((role) => role.code === 'SALES_MANAGER')!;
    const copied = await request(port, 'POST', '/api/roles', { name: `P0 Copied Sales ${stamp}`, baseRoleId: salesManagerRole.id }, admin);
    assert.equal(copied.status, 201, copied.json.message);
    created.roles.push(copied.json.data.id);
    assert.equal(copied.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'teams.view' && grant.scope === 'TEAM'), true);

    const rejected = await request(port, 'POST', '/api/roles', {
      name: `P0 Bad Team Scope ${stamp}`,
      permissions: [{ code: 'teams.view', scope: 'LINKED' }, { code: 'profile.read', scope: 'OWN' }]
    }, admin);
    assert.equal(rejected.status, 400);

    const teamRole = await request(port, 'POST', '/api/roles', {
      name: `P0 Team Viewer ${stamp}`,
      permissions: [{ code: 'teams.view', scope: 'TEAM' }, { code: 'profile.read', scope: 'OWN' }, { code: 'password.change', scope: 'OWN' }]
    }, admin);
    assert.equal(teamRole.status, 201, teamRole.json.message);
    created.roles.push(teamRole.json.data.id);
    const allRole = await request(port, 'POST', '/api/roles', {
      name: `P0 All Teams ${stamp}`,
      permissions: [{ code: 'teams.view', scope: 'ALL' }, { code: 'profile.read', scope: 'OWN' }, { code: 'password.change', scope: 'OWN' }]
    }, admin);
    assert.equal(allRole.status, 201, allRole.json.message);
    created.roles.push(allRole.json.data.id);
    const ownRole = await request(port, 'POST', '/api/roles', {
      name: `P0 Own Teams ${stamp}`,
      permissions: [{ code: 'teams.view', scope: 'OWN' }, { code: 'profile.read', scope: 'OWN' }]
    }, admin);
    assert.equal(ownRole.status, 201, ownRole.json.message);
    created.roles.push(ownRole.json.data.id);
    const editedOwn = await request(port, 'PUT', `/api/roles/${ownRole.json.data.id}`, {
      name: `P0 Own Teams ${stamp}`,
      permissions: [{ code: 'teams.view', scope: 'TEAM' }, { code: 'profile.read', scope: 'OWN' }]
    }, admin);
    assert.equal(editedOwn.status, 200, editedOwn.json.message);
    assert.equal(editedOwn.json.data.permissions.some((grant: { code: string; scope: string }) => grant.code === 'teams.view' && grant.scope === 'TEAM'), true);

    const makeManager = async (label: string) => {
      const user = await request(port, 'POST', '/api/users', {
        name: `P0 ${label} ${stamp}`,
        email: `p0.${label}.${stamp}@crmtest.local`,
        password,
        roleCodes: ['SALES_MANAGER']
      }, admin);
      assert.equal(user.status, 201, user.json.message);
      created.users.push(user.json.data.id);
      return user.json.data.id as string;
    };
    const homeManager = await makeManager('home-manager');
    const otherManager = await makeManager('other-manager');
    const home = await request(port, 'POST', '/api/teams', { name: `P0 Home ${stamp}`, managerUserId: homeManager }, admin);
    assert.equal(home.status, 201, home.json.message);
    created.teams.push(home.json.data.id);
    const other = await request(port, 'POST', '/api/teams', { name: `P0 Other ${stamp}`, managerUserId: otherManager }, admin);
    assert.equal(other.status, 201, other.json.message);
    created.teams.push(other.json.data.id);

    const scopedUser = await request(port, 'POST', '/api/users', {
      name: `P0 Scoped ${stamp}`,
      email: `p0.scoped.${stamp}@crmtest.local`,
      password,
      roleCodes: [teamRole.json.data.code],
      teamId: home.json.data.id
    }, admin);
    assert.equal(scopedUser.status, 201, scopedUser.json.message);
    created.users.push(scopedUser.json.data.id);
    await pool.query('UPDATE teams SET manager_user_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [other.json.data.id, scopedUser.json.data.id]);
    const scopedLogin = await request(port, 'POST', '/api/auth/login', { email: scopedUser.json.data.email, password });
    assert.equal(scopedLogin.status, 200, scopedLogin.json.message);
    const scopedToken = scopedLogin.json.data.token as string;
    const scopedTeams = (await request(port, 'GET', '/api/teams', undefined, scopedToken)).json.data as Array<{ id: string; name: string }>;
    assert.equal(scopedTeams.some((team) => team.id === home.json.data.id), true);
    assert.equal(scopedTeams.some((team) => team.id === other.json.data.id), true);

    const narrowed = await request(port, 'PUT', `/api/roles/${teamRole.json.data.id}`, {
      name: `P0 Team Viewer ${stamp}`,
      permissions: [{ code: 'teams.view', scope: 'OWN' }, { code: 'profile.read', scope: 'OWN' }, { code: 'password.change', scope: 'OWN' }]
    }, admin);
    assert.equal(narrowed.status, 200, narrowed.json.message);
    const ownTeams = (await request(port, 'GET', '/api/teams', undefined, scopedToken)).json.data as Array<{ id: string }>;
    assert.equal(ownTeams.some((team) => team.id === home.json.data.id), true);
    assert.equal(ownTeams.some((team) => team.id === other.json.data.id), false);

    const allUser = await request(port, 'POST', '/api/users', {
      name: `P0 All ${stamp}`,
      email: `p0.all.${stamp}@crmtest.local`,
      password,
      roleCodes: [allRole.json.data.code]
    }, admin);
    assert.equal(allUser.status, 201, allUser.json.message);
    created.users.push(allUser.json.data.id);
    const allLogin = await request(port, 'POST', '/api/auth/login', { email: allUser.json.data.email, password });
    const teamQuery = encodeURIComponent(`P0 Other ${stamp}`);
    const homeQuery = encodeURIComponent(`P0 Home ${stamp}`);
    const allTeams = (await request(port, 'GET', `/api/teams?q=${homeQuery}&pageSize=100`, undefined, allLogin.json.data.token)).json.data as Array<{ id: string }>;
    assert.equal(allTeams.some((team) => team.id === home.json.data.id), true);
    const allOther = (await request(port, 'GET', `/api/teams?q=${teamQuery}&pageSize=100`, undefined, allLogin.json.data.token)).json.data as Array<{ id: string }>;
    assert.equal(allOther.some((team) => team.id === other.json.data.id), true);
    const adminTeams = (await request(port, 'GET', `/api/teams?q=${teamQuery}&pageSize=100`, undefined, admin)).json.data as Array<{ id: string }>;
    assert.equal(adminTeams.some((team) => team.id === other.json.data.id), true);
    const managerTeams = (await request(port, 'GET', `/api/teams?q=${teamQuery}&pageSize=100`, undefined, manager)).json.data as Array<{ id: string }>;
    assert.equal(managerTeams.some((team) => team.id === other.json.data.id), false);
    const salesTeams = (await request(port, 'GET', `/api/teams?q=${teamQuery}&pageSize=100`, undefined, executive)).json.data as Array<{ id: string }>;
    assert.equal(salesTeams.some((team) => team.id === other.json.data.id), false);
    const serviceTeams = (await request(port, 'GET', `/api/teams?q=${teamQuery}&pageSize=100`, undefined, service)).json.data as Array<{ id: string }>;
    assert.equal(serviceTeams.some((team) => team.id === other.json.data.id), false);

    const closed = await request(port, 'PUT', `/api/roles/${allRole.json.data.id}`, {
      name: `P0 All Teams ${stamp}`,
      permissions: [{ code: 'teams.view', scope: 'NONE' }, { code: 'profile.read', scope: 'OWN' }]
    }, admin);
    assert.equal(closed.status, 200, closed.json.message);
    assert.equal((await request(port, 'GET', '/api/teams', undefined, allLogin.json.data.token)).status, 403);

    const account = await request(port, 'POST', '/api/accounts', { legalName: `P0 Visit ${stamp}`, displayName: `P0 Visit ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    created.accounts.push(account.json.data.id);
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const sooner = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const firstVisit = await request(port, 'POST', '/api/visits', { mode: 'PLAN', accountId: account.json.data.id, visitType: 'SITE', plannedAt: sooner, notes: `p0-sooner-${stamp}` }, executive);
    const secondVisit = await request(port, 'POST', '/api/visits', { mode: 'PLAN', accountId: account.json.data.id, visitType: 'OFFICE', plannedAt: later, notes: `p0-later-${stamp}` }, executive);
    assert.equal(firstVisit.status, 201, firstVisit.json.message);
    assert.equal(secondVisit.status, 201, secondVisit.json.message);
    created.visits.push(firstVisit.json.data.id, secondVisit.json.data.id);
    const visitPage = await request(port, 'GET', `/api/visits?q=${encodeURIComponent(`P0 Visit ${stamp}`)}&page=1&pageSize=1`, undefined, executive);
    assert.equal(visitPage.status, 200);
    assert.equal(visitPage.json.pagination?.total, 2);
    assert.equal(visitPage.json.pagination?.totalPages, 2);
    assert.equal(visitPage.json.data.length, 1);
    assert.equal(visitPage.json.data[0].id, secondVisit.json.data.id);
    const visitLast = await request(port, 'GET', `/api/visits?q=${encodeURIComponent(`P0 Visit ${stamp}`)}&page=2&pageSize=1`, undefined, executive);
    assert.equal(visitLast.json.data[0].id, firstVisit.json.data.id);
    const visitBeyond = await request(port, 'GET', `/api/visits?q=${encodeURIComponent(`P0 Visit ${stamp}`)}&page=9&pageSize=1`, undefined, executive);
    assert.equal(visitBeyond.json.data.length, 0);
    assert.equal(visitBeyond.json.pagination?.total, 2);
    const visitClamp = await request(port, 'GET', '/api/visits?page=0&pageSize=500', undefined, executive);
    assert.equal(visitClamp.json.pagination?.page, 1);
    assert.equal(visitClamp.json.pagination?.pageSize, 100);
    const visitDefault = await request(port, 'GET', '/api/visits?page=abc&pageSize=abc', undefined, executive);
    assert.equal(visitDefault.json.pagination?.page, 1);
    assert.equal(visitDefault.json.pagination?.pageSize, 25);
    const typed = await request(port, 'GET', `/api/visits?q=${encodeURIComponent(`P0 Visit ${stamp}`)}&visitType=SITE&pageSize=25`, undefined, executive);
    assert.equal(typed.json.pagination?.total, 1);
    const serviceVisits = await request(port, 'GET', `/api/visits?q=${encodeURIComponent(`P0 Visit ${stamp}`)}`, undefined, service);
    assert.equal(serviceVisits.json.pagination?.total, 0);
    const emptyVisits = await request(port, 'GET', `/api/visits?q=${encodeURIComponent(`missing-${stamp}`)}`, undefined, executive);
    assert.equal(emptyVisits.json.pagination?.total, 0);
    assert.equal(emptyVisits.json.pagination?.totalPages, 0);

    const categories = await request(port, 'GET', '/api/product-interests/categories', undefined, executive);
    const piping = categories.json.data.find((row: { code: string; id: string }) => row.code === 'PIPING');
    const valves = categories.json.data.find((row: { code: string; id: string }) => row.code === 'VALVES');
    const interestA = await request(port, 'POST', '/api/product-interests', { accountId: account.json.data.id, categoryId: piping.id, interestLevel: 'HIGH' }, executive);
    const interestB = await request(port, 'POST', '/api/product-interests', { accountId: account.json.data.id, categoryId: valves.id, interestLevel: 'LOW' }, executive);
    assert.equal(interestA.status, 201, interestA.json.message);
    assert.equal(interestB.status, 201, interestB.json.message);
    created.interests.push(interestA.json.data.id, interestB.json.data.id);
    const interestPage = await request(port, 'GET', `/api/product-interests?q=${encodeURIComponent(`P0 Visit ${stamp}`)}&page=1&pageSize=1`, undefined, executive);
    assert.equal(interestPage.json.pagination?.total, 2);
    assert.equal(interestPage.json.data.records.length, 1);
    assert.equal(interestPage.json.data.accounts.length, 1);
    const interestNext = await request(port, 'GET', `/api/product-interests?q=${encodeURIComponent(`P0 Visit ${stamp}`)}&page=2&pageSize=1`, undefined, executive);
    assert.equal(interestNext.json.data.records.length, 1);
    assert.notEqual(interestNext.json.data.records[0].id, interestPage.json.data.records[0].id);
    const interestBeyond = await request(port, 'GET', `/api/product-interests?q=${encodeURIComponent(`P0 Visit ${stamp}`)}&page=4&pageSize=1`, undefined, executive);
    assert.equal(interestBeyond.json.data.records.length, 0);
    assert.equal(interestBeyond.json.pagination?.total, 2);
    assert.equal((await request(port, 'GET', '/api/product-interests', undefined, service)).status, 403);
    const filteredInterest = await request(port, 'GET', `/api/product-interests?accountId=${account.json.data.id}&categoryId=${piping.id}`, undefined, executive);
    assert.equal(filteredInterest.json.pagination?.total, 1);

    const observationA = await request(port, 'POST', '/api/competitor-observations', {
      competitorName: `P0 Rival A ${stamp}`, accountId: account.json.data.id, pricingPosition: 'BELOW', observedOn: '2026-11-18'
    }, executive);
    const observationB = await request(port, 'POST', '/api/competitor-observations', {
      competitorName: `P0 Rival B ${stamp}`, accountId: account.json.data.id, pricingPosition: 'ABOVE', observedOn: '2026-11-19'
    }, executive);
    assert.equal(observationA.status, 201, observationA.json.message);
    assert.equal(observationB.status, 201, observationB.json.message);
    created.observations.push(observationA.json.data.id, observationB.json.data.id);
    const rivalPage = await request(port, 'GET', `/api/competitor-observations?q=${encodeURIComponent(String(stamp))}&page=1&pageSize=1`, undefined, executive);
    assert.equal(rivalPage.json.data.observations.length, 1);
    assert.equal(rivalPage.json.data.observationCount, 2);
    assert.equal(rivalPage.json.data.accountCount, 1);
    assert.equal(rivalPage.json.data.competitorCount, 2);
    assert.equal(rivalPage.json.pagination?.total, 2);
    assert.equal(rivalPage.json.data.observations[0].id, observationB.json.data.id);
    const rivalBeyond = await request(port, 'GET', `/api/competitor-observations?q=${encodeURIComponent(String(stamp))}&page=3&pageSize=1`, undefined, manager);
    assert.equal(rivalBeyond.json.data.observations.length, 0);
    assert.equal(rivalBeyond.json.pagination?.total, 2);
    assert.equal((await request(port, 'GET', '/api/competitor-observations', undefined, service)).status, 403);

    const reference = await request(port, 'GET', '/api/masters/reference', undefined, admin);
    const category = reference.json.data.product_categories[0].id as string;
    const otherCategory = reference.json.data.product_categories[1].id as string;
    const unit = reference.json.data.units[0].id as string;
    const tax = reference.json.data.tax_categories[0].id as string;
    const names = [`P0 Alpha ${stamp}`, `P0 Beta ${stamp}`, `P0 Gamma ${stamp}`];
    for (const [index, name] of names.entries()) {
      const product = await request(port, 'POST', '/api/products', {
        code: `P0${stamp}${index}`.slice(0, 20),
        name,
        categoryId: index === 2 ? otherCategory : category,
        unitId: unit,
        taxCategoryId: tax,
        defaultPrice: '10.00'
      }, admin);
      assert.equal(product.status, 201, product.json.message);
      created.products.push(product.json.data.id);
    }
    const productPage = await request(port, 'GET', `/api/products?q=${encodeURIComponent(String(stamp))}&page=1&pageSize=1&active=true`, undefined, admin);
    assert.equal(productPage.json.pagination?.total, 3);
    assert.equal(productPage.json.data.length, 1);
    assert.equal(productPage.json.data[0].name, names[0]);
    const productLast = await request(port, 'GET', `/api/products?q=${encodeURIComponent(String(stamp))}&page=3&pageSize=1&active=true`, undefined, admin);
    assert.equal(productLast.json.data[0].name, names[2]);
    const productBeyond = await request(port, 'GET', `/api/products?q=${encodeURIComponent(String(stamp))}&page=8&pageSize=1`, undefined, admin);
    assert.equal(productBeyond.json.data.length, 0);
    assert.equal(productBeyond.json.pagination?.total, 3);
    const productCategory = await request(port, 'GET', `/api/products?q=${encodeURIComponent(String(stamp))}&categoryId=${category}&pageSize=25`, undefined, admin);
    assert.equal(productCategory.json.pagination?.total, 2);
    const productSize = await request(port, 'GET', '/api/products?pageSize=500&active=false', undefined, admin);
    assert.equal(productSize.json.pagination?.pageSize, 100);
    assert.equal((await request(port, 'GET', '/api/products', undefined, service)).status, 200);

    const after = await grantsNow();
    assert.deepEqual(after.map(grantKey), before.map(grantKey));
  } finally {
    server.close();
  }
});
