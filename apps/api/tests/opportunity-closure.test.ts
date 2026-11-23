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

const ids = { accounts: [] as string[], projects: [] as string[], opportunities: [] as string[], quotations: [] as string[], products: [] as string[], tasks: [] as string[] };

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  const tasks = ids.opportunities.length ? await pool.query<{ id: string }>('SELECT id FROM tasks WHERE opportunity_id = ANY($1::uuid[])', [ids.opportunities]) : { rows: [] };
  const taskIds = [...ids.tasks, ...tasks.rows.map((row) => row.id)];
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', [...ids.opportunities, ...ids.projects, ...taskIds]);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', taskIds);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[])', taskIds);
  await clear('DELETE FROM quotation_lines WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotation_decisions WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotations WHERE id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM projects WHERE id = ANY($1::uuid[])', ids.projects);
  await clear('DELETE FROM products WHERE id = ANY($1::uuid[])', ids.products);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await pool.end();
});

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

test('opportunity won and lost closure', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    const userIds = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
      userIds.set(account.role, (await request(port, 'GET', '/api/auth/me', undefined, login.json.data.token)).json.data.id);
    }
    const admin = tokens.get('ADMIN')!;
    const manager = tokens.get('SALES_MANAGER')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const reasonId = lists.json.data.opportunity_loss_reasons[0].id as string;
    const opportunityBody = (accountId: string, title: string) => ({ accountId, title, nextActionWaivedReason: 'Closure test does not need a follow-up' });
    const account = await request(port, 'POST', '/api/accounts', { legalName: `Close Test ${stamp}`, displayName: `Close Test ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const outside = await request(port, 'POST', '/api/accounts', { legalName: `Close Outside ${stamp}`, displayName: `Close Outside ${stamp}` }, admin);
    assert.equal(outside.status, 201, outside.json.message);
    ids.accounts.push(outside.json.data.id);

    const createOpportunity = async (token: string, accountId: string, title: string) => {
      const created = await request(port, 'POST', '/api/opportunities', opportunityBody(accountId, title), token);
      assert.equal(created.status, 201, created.json.message);
      ids.opportunities.push(created.json.data.id);
      return created.json.data.id as string;
    };
    const advance = async (id: string, token: string) => {
      for (const stageCode of ['NEEDS_ANALYSIS', 'PROPOSAL', 'NEGOTIATION']) {
        const moved = await request(port, 'PATCH', `/api/opportunities/${id}/stage`, { stageCode }, token);
        assert.equal(moved.status, 200, moved.json.message);
      }
    };

    const wonId = await createOpportunity(executive, account.json.data.id, `Close Won ${stamp}`);
    await advance(wonId, executive);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${wonId}/stage`, { stageCode: 'WON' }, executive)).status, 400);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${wonId}/stage`, { stageCode: 'WON', wonExceptionReason: 'short' }, executive)).status, 400);
    const existingProject = await request(port, 'POST', '/api/projects', { name: `Close Existing ${stamp}`, accountId: account.json.data.id }, executive);
    assert.equal(existingProject.status, 201, existingProject.json.message);
    ids.projects.push(existingProject.json.data.id);
    const ownerBefore = existingProject.json.data.ownerUserId;
    const won = await request(port, 'PATCH', `/api/opportunities/${wonId}/stage`, {
      stageCode: 'WON', wonExceptionReason: 'Customer confirmed the order verbally.', projectId: existingProject.json.data.id
    }, executive);
    assert.equal(won.status, 200, won.json.message);
    assert.equal(won.json.data.status, 'WON');
    assert.equal(won.json.data.projectId, existingProject.json.data.id);
    assert.ok(won.json.data.closedAt);
    assert.equal(won.json.data.expectedValue, null);
    const linked = await request(port, 'GET', `/api/projects/${existingProject.json.data.id}`, undefined, executive);
    assert.equal(linked.json.data.ownerUserId, ownerBefore);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${wonId}/stage`, { stageCode: 'LOST', lossReasonId: reasonId, closureNote: 'This should stay closed.' }, executive)).status, 409);
    const duplicate = await request(port, 'PATCH', `/api/opportunities/${wonId}/stage`, { stageCode: 'WON', projectName: `Close Existing ${stamp}` }, executive);
    assert.equal(duplicate.status, 409);

    const quotedId = await createOpportunity(executive, account.json.data.id, `Close Quoted ${stamp}`);
    await advance(quotedId, executive);
    const category = lists.json.data.product_categories[0].id;
    const unit = lists.json.data.units[0].id;
    const tax = lists.json.data.tax_categories.find((row: { code: string }) => row.code === 'STANDARD').id;
    const product = await request(port, 'POST', '/api/products', { code: `CLOSE${stamp}`.slice(0, 20), name: `Close Product ${stamp}`, categoryId: category, unitId: unit, taxCategoryId: tax, defaultPrice: '50.00' }, admin);
    assert.equal(product.status, 201, product.json.message);
    ids.products.push(product.json.data.id);
    const quotation = await request(port, 'POST', '/api/quotations', { opportunityId: quotedId, accountId: account.json.data.id, quoteDate: '2026-11-18', lines: [{ productId: product.json.data.id, quantity: '1', rate: '50.00' }] }, executive);
    assert.equal(quotation.status, 201, quotation.json.message);
    ids.quotations.push(quotation.json.data.id);
    assert.equal((await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/submit`, {}, executive)).status, 200);
    assert.equal((await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/decision`, { action: 'APPROVED', remarks: 'Approved for closure' }, manager)).status, 200);
    assert.equal((await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/send`, {}, executive)).status, 200);
    assert.equal((await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/response`, { status: 'ACCEPTED' }, executive)).status, 200);
    const quotedWon = await request(port, 'PATCH', `/api/opportunities/${quotedId}/stage`, { stageCode: 'WON', projectName: `Close Delivery ${stamp}` }, executive);
    assert.equal(quotedWon.status, 200, quotedWon.json.message);
    assert.equal(quotedWon.json.data.acceptedQuotation.grandTotal, quotation.json.data.grandTotal);
    assert.equal(quotedWon.json.data.projectOwnerUserId, userIds.get('SALES_EXECUTIVE'));
    ids.projects.push(quotedWon.json.data.projectId);
    const sameName = await createOpportunity(executive, account.json.data.id, `Close Duplicate ${stamp}`);
    await advance(sameName, executive);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${sameName}/stage`, { stageCode: 'WON', wonExceptionReason: 'A second project must not be created.', projectName: `Close Delivery ${stamp}` }, executive)).status, 409);

    const lostId = await createOpportunity(executive, account.json.data.id, `Close Lost ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${lostId}/stage`, { stageCode: 'LOST', closureNote: 'The customer delayed the purchase.' }, executive)).status, 400);
    const lost = await request(port, 'PATCH', `/api/opportunities/${lostId}/stage`, { stageCode: 'LOST', lossReasonId: reasonId, closureNote: 'The customer delayed the purchase.', competitorName: `Rival ${stamp}` }, executive);
    assert.equal(lost.status, 200, lost.json.message);
    assert.equal(lost.json.data.status, 'LOST');
    assert.equal(lost.json.data.lossReasonId, reasonId);
    assert.equal(lost.json.data.competitorName, `Rival ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${lostId}/stage`, { stageCode: 'NEGOTIATION' }, executive)).status, 409);

    const managerLost = await createOpportunity(executive, account.json.data.id, `Close Manager ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${managerLost}/stage`, { stageCode: 'LOST', lossReasonId: reasonId, closureNote: 'Manager recorded the loss.' }, manager)).status, 200);
    const hidden = await createOpportunity(admin, outside.json.data.id, `Close Hidden ${stamp}`);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${hidden}/stage`, { stageCode: 'LOST', lossReasonId: reasonId, closureNote: 'Outside the sales team.' }, executive)).status, 404);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${lostId}/stage`, { stageCode: 'LOST', lossReasonId: reasonId, closureNote: 'Service cannot close this.' }, service)).status, 403);
    assert.equal((await request(port, 'GET', `/api/opportunities/${hidden}`, undefined, service)).status, 403);

    const handoffAccount = await request(port, 'POST', '/api/accounts', { legalName: `Close Handoff ${stamp}`, displayName: `Close Handoff ${stamp}` }, admin);
    assert.equal(handoffAccount.status, 201, handoffAccount.json.message);
    ids.accounts.push(handoffAccount.json.data.id);
    const handoffProject = await request(port, 'POST', '/api/projects', { name: `Close Notify ${stamp}`, accountId: handoffAccount.json.data.id, ownerUserId: userIds.get('SALES_EXECUTIVE') }, admin);
    assert.equal(handoffProject.status, 201, handoffProject.json.message);
    ids.projects.push(handoffProject.json.data.id);
    const handoffOpportunity = await createOpportunity(admin, handoffAccount.json.data.id, `Close Notify ${stamp}`);
    await advance(handoffOpportunity, admin);
    const handed = await request(port, 'PATCH', `/api/opportunities/${handoffOpportunity}/stage`, { stageCode: 'WON', wonExceptionReason: 'Delivery owner should be notified.', projectId: handoffProject.json.data.id }, admin);
    assert.equal(handed.status, 200, handed.json.message);
    assert.equal(handed.json.data.projectOwnerUserId, userIds.get('SALES_EXECUTIVE'));
    const notes = await request(port, 'GET', '/api/notifications', undefined, executive);
    assert.equal(notes.json.data.items.some((row: { kind: string; entity_id: string }) => row.kind === 'opportunity.handoff' && row.entity_id === handoffOpportunity), true);

    const report = await request(port, 'GET', '/api/reports/summary', undefined, executive);
    assert.equal(report.status, 200);
    assert.ok(report.json.data.sales.lostReasons.some((row: { count: number }) => row.count >= 1));
    assert.ok(report.json.data.sales.lostOwners.some((row: { count: number }) => row.count >= 1));
    assert.ok(report.json.data.sales.lostTeams.some((row: { count: number }) => row.count >= 1));
    assert.ok(report.json.data.sales.lostPeriods.some((row: { period: string }) => /^\d{4}-\d{2}$/.test(row.period)));
    assert.equal(report.json.data.sales.competitors.some((row: { competitor: string }) => row.competitor === `Rival ${stamp}`), true);
    const future = await request(port, 'GET', '/api/reports/summary?from=2099-01-01&to=2099-01-31', undefined, executive);
    assert.equal(future.json.data.sales.lostReasons.length, 0);
    const audit = await request(port, 'GET', `/api/audit?entityId=${wonId}&pageSize=100`, undefined, admin);
    const actions = (audit.json.data as Array<{ action: string; entity_id: string }>).map((row) => row.action);
    assert.ok(actions.includes('opportunity.stage_changed'));
    assert.ok(actions.includes('opportunity.handoff'));
    const lostLog = await request(port, 'GET', `/api/audit?entityId=${lostId}&action=opportunity.stage_changed&pageSize=25`, undefined, admin);
    const lostAudit = (lostLog.json.data as Array<{ action: string; entity_id: string; metadata: { competitorName?: string } }>).find((row) => row.action === 'opportunity.stage_changed');
    assert.equal(lostAudit?.metadata.competitorName, `Rival ${stamp}`);
  } finally {
    server.close();
  }
});
