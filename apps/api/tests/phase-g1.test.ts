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
import { convertEnquiry, dispatchDueReminders } from '../src/modules/pipeline/pipeline.service';

const ids = {
  accounts: [] as string[],
  projects: [] as string[],
  enquiries: [] as string[],
  opportunities: [] as string[],
  tasks: [] as string[],
  activities: [] as string[],
  visits: [] as string[],
  quotations: [] as string[],
  products: [] as string[],
  complaints: [] as string[]
};

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  const parents = [...ids.tasks, ...ids.visits, ...ids.activities, ...ids.enquiries, ...ids.opportunities, ...ids.complaints, ...ids.quotations, ...ids.accounts];
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', parents);
  await clear('DELETE FROM complaint_sla_notices WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaint_events WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM activities WHERE id = ANY($1::uuid[]) OR account_id = ANY($1::uuid[])', [...ids.activities, ...ids.accounts]);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[]) OR account_id = ANY($1::uuid[])', [...ids.tasks, ...ids.accounts]);
  await clear('DELETE FROM visits WHERE id = ANY($1::uuid[])', ids.visits);
  await clear('DELETE FROM quotation_lines WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotation_decisions WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotations WHERE id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM complaints WHERE id = ANY($1::uuid[])', ids.complaints);
  await clear('UPDATE enquiries SET opportunity_id = NULL WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM enquiries WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM projects WHERE id = ANY($1::uuid[])', ids.projects);
  await clear('DELETE FROM products WHERE id = ANY($1::uuid[])', ids.products);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await pool.end();
});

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

test('conversion follow-up transfer, unchanged customer status, and paged lists', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
  try {
    const tokens = new Map<string, string>();
    const users = new Map<string, string>();
    for (const account of accounts) {
      const login = await request(port, 'POST', '/api/auth/login', account);
      assert.equal(login.status, 200, login.json.message);
      tokens.set(account.role, login.json.data.token);
      users.set(account.role, login.json.data.user.id);
    }
    const admin = tokens.get('ADMIN')!;
    const manager = tokens.get('SALES_MANAGER')!;
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    const sources = await request(port, 'GET', '/api/enquiries/sources', undefined, executive);
    const categories = await request(port, 'GET', '/api/enquiries/categories', undefined, executive);
    const sourceId = sources.json.data[0].id;
    const categoryId = categories.json.data[0].id;
    const account = await request(port, 'POST', '/api/accounts', { legalName: `G1 Account ${stamp}`, displayName: `G1 Account ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const past = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

    const waived = await request(port, 'POST', '/api/enquiries', {
      title: `G1 waived ${stamp}`, accountId: account.json.data.id, sourceId, categoryId,
      requirement: `waived-requirement-${stamp}`, receivedDate: '2026-11-18', nextActionWaivedReason: 'The buyer asked us not to call again yet'
    }, executive);
    assert.equal(waived.status, 201, waived.json.message);
    ids.enquiries.push(waived.json.data.id);
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE enquiry_id = $1`, [waived.json.data.id])).rowCount, 0);
    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${waived.json.data.id}/status`, { status }, executive)).status, 200);
    const waivedOpportunity = await request(port, 'POST', `/api/opportunities/from-enquiry/${waived.json.data.id}`, {}, executive);
    assert.equal(waivedOpportunity.status, 201, waivedOpportunity.json.message);
    ids.opportunities.push(waivedOpportunity.json.data.id);
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE opportunity_id = $1 AND status IN ('OPEN','IN_PROGRESS')`, [waivedOpportunity.json.data.id])).rowCount, 0);

    const openEnquiry = await request(port, 'POST', '/api/enquiries', {
      title: `G1 open ${stamp}`, accountId: account.json.data.id, sourceId, categoryId,
      requirement: `open-requirement-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: past
    }, executive);
    assert.equal(openEnquiry.status, 201, openEnquiry.json.message);
    ids.enquiries.push(openEnquiry.json.data.id);
    const openTask = await pool.query<{ id: string; assignee_user_id: string; due_at: Date; description: string | null }>(`SELECT id, assignee_user_id, due_at, description FROM tasks WHERE enquiry_id = $1 AND source = 'ENQUIRY_FOLLOW_UP' AND status = 'OPEN'`, [openEnquiry.json.data.id]);
    assert.equal(openTask.rowCount, 1);
    ids.tasks.push(openTask.rows[0].id);
    await dispatchDueReminders();
    const taskReminder = await pool.query<{ id: string }>(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue' AND reminder_status = 'PENDING'`, [openTask.rows[0].id]);
    assert.equal(taskReminder.rowCount, 1);
    assert.equal((await request(port, 'POST', `/api/notifications/${taskReminder.rows[0].id}/snooze`, { until: '1h' }, executive)).status, 200);
    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${openEnquiry.json.data.id}/status`, { status }, executive)).status, 200);
    const transferred = await request(port, 'POST', `/api/opportunities/from-enquiry/${openEnquiry.json.data.id}`, {}, executive);
    assert.equal(transferred.status, 201, transferred.json.message);
    ids.opportunities.push(transferred.json.data.id);
    const moved = await pool.query<{ id: string; source: string; enquiry_id: string; opportunity_id: string; assignee_user_id: string; due_at: Date; status: string }>(`SELECT id, source, enquiry_id, opportunity_id, assignee_user_id, due_at, status FROM tasks WHERE id = $1`, [openTask.rows[0].id]);
    assert.equal(moved.rows[0].source, 'OPPORTUNITY_FOLLOW_UP');
    assert.equal(moved.rows[0].enquiry_id, openEnquiry.json.data.id);
    assert.equal(moved.rows[0].opportunity_id, transferred.json.data.id);
    assert.equal(moved.rows[0].assignee_user_id, openTask.rows[0].assignee_user_id);
    assert.equal(new Date(moved.rows[0].due_at).toISOString(), new Date(openTask.rows[0].due_at).toISOString());
    assert.equal(moved.rows[0].status, 'OPEN');
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE opportunity_id = $1 AND status IN ('OPEN','IN_PROGRESS')`, [transferred.json.data.id])).rowCount, 1);
    const snoozed = await pool.query<{ reminder_status: string }>(`SELECT reminder_status FROM notifications WHERE id = $1`, [taskReminder.rows[0].id]);
    assert.equal(snoozed.rows[0].reminder_status, 'SNOOZED');
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_type = 'enquiry' AND entity_id = $1 AND reminder_status IN ('PENDING','SNOOZED')`, [openEnquiry.json.data.id])).rowCount, 0);
    await dispatchDueReminders();
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND reminder_status IN ('PENDING','SNOOZED')`, [openTask.rows[0].id])).rowCount, 1);
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_type = 'enquiry' AND entity_id = $1 AND kind LIKE 'enquiry.%' AND reminder_status IN ('PENDING','SNOOZED')`, [openEnquiry.json.data.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT id FROM audit_logs WHERE action = 'follow-up.transferred' AND entity_id = $1`, [transferred.json.data.id])).rowCount, 1);
    assert.equal((await request(port, 'POST', `/api/opportunities/from-enquiry/${openEnquiry.json.data.id}`, {}, executive)).status, 409);
    const keptFollowUp = (await pool.query<{ next_follow_up_at: Date }>(`SELECT next_follow_up_at FROM enquiries WHERE id = $1`, [openEnquiry.json.data.id])).rows[0].next_follow_up_at;
    const edited = await request(port, 'PUT', `/api/enquiries/${openEnquiry.json.data.id}`, {
      title: `G1 open ${stamp}`, accountId: account.json.data.id, sourceId, categoryId,
      requirement: `open-requirement-${stamp}-edited`, receivedDate: '2026-11-18', nextFollowUpAt: new Date().toISOString()
    }, executive);
    assert.equal(edited.status, 200, edited.json.message);
    assert.equal(new Date(edited.json.data.nextFollowUpAt).toISOString(), new Date(keptFollowUp).toISOString());
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE enquiry_id = $1 AND source = 'ENQUIRY_FOLLOW_UP' AND status IN ('OPEN','IN_PROGRESS')`, [openEnquiry.json.data.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE opportunity_id = $1 AND source = 'OPPORTUNITY_FOLLOW_UP' AND status IN ('OPEN','IN_PROGRESS')`, [transferred.json.data.id])).rowCount, 1);

    const historyEnquiry = await request(port, 'POST', '/api/enquiries', {
      title: `G1 history ${stamp}`, accountId: account.json.data.id, sourceId, categoryId,
      requirement: `history-requirement-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: past
    }, executive);
    assert.equal(historyEnquiry.status, 201, historyEnquiry.json.message);
    ids.enquiries.push(historyEnquiry.json.data.id);
    const historyTask = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE enquiry_id = $1`, [historyEnquiry.json.data.id]);
    ids.tasks.push(historyTask.rows[0].id);
    assert.equal((await request(port, 'PATCH', `/api/tasks/${historyTask.rows[0].id}/status`, { status: 'COMPLETED', outcome: 'The buyer asked for a later date' }, executive)).status, 200);
    await dispatchDueReminders();
    const enquiryReminder = await pool.query<{ id: string }>(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'enquiry.overdue' AND reminder_status = 'PENDING'`, [historyEnquiry.json.data.id]);
    assert.equal(enquiryReminder.rowCount, 1);
    assert.equal((await request(port, 'POST', `/api/notifications/${enquiryReminder.rows[0].id}/snooze`, { until: '1h' }, executive)).status, 200);
    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${historyEnquiry.json.data.id}/status`, { status }, executive)).status, 200);
    const replaced = await request(port, 'POST', `/api/opportunities/from-enquiry/${historyEnquiry.json.data.id}`, {}, executive);
    assert.equal(replaced.status, 201, replaced.json.message);
    ids.opportunities.push(replaced.json.data.id);
    const createdTask = await pool.query<{ id: string; assignee_user_id: string }>(`SELECT id, assignee_user_id FROM tasks WHERE opportunity_id = $1 AND source = 'OPPORTUNITY_FOLLOW_UP' AND status = 'OPEN'`, [replaced.json.data.id]);
    assert.equal(createdTask.rowCount, 1);
    ids.tasks.push(createdTask.rows[0].id);
    assert.notEqual(createdTask.rows[0].id, historyTask.rows[0].id);
    assert.equal(createdTask.rows[0].assignee_user_id, users.get('SALES_EXECUTIVE'));
    const kept = await pool.query<{ status: string; source: string; opportunity_id: string | null }>(`SELECT status, source, opportunity_id FROM tasks WHERE id = $1`, [historyTask.rows[0].id]);
    assert.equal(kept.rows[0].status, 'COMPLETED');
    assert.equal(kept.rows[0].source, 'ENQUIRY_FOLLOW_UP');
    assert.equal(kept.rows[0].opportunity_id, null);
    const stoppedEnquiry = await pool.query<{ reminder_status: string; stop_reason: string }>(`SELECT reminder_status, stop_reason FROM notifications WHERE id = $1`, [enquiryReminder.rows[0].id]);
    assert.equal(stoppedEnquiry.rows[0].reminder_status, 'STOPPED');
    assert.equal(stoppedEnquiry.rows[0].stop_reason, 'CLOSED');
    await dispatchDueReminders();
    await dispatchDueReminders();
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind LIKE 'enquiry.%' AND reminder_status IN ('PENDING','SNOOZED')`, [historyEnquiry.json.data.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND kind = 'task.overdue' AND reminder_status = 'PENDING'`, [createdTask.rows[0].id])).rowCount, 1);

    const rollbackEnquiry = await request(port, 'POST', '/api/enquiries', {
      title: `G1 rollback ${stamp}`, accountId: account.json.data.id, sourceId, categoryId,
      requirement: `rollback-requirement-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: past
    }, executive);
    assert.equal(rollbackEnquiry.status, 201, rollbackEnquiry.json.message);
    ids.enquiries.push(rollbackEnquiry.json.data.id);
    const rollbackTask = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE enquiry_id = $1`, [rollbackEnquiry.json.data.id]);
    ids.tasks.push(rollbackTask.rows[0].id);
    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${rollbackEnquiry.json.data.id}/status`, { status }, executive)).status, 200);
    await assert.rejects(() => convertEnquiry(rollbackEnquiry.json.data.id, 'ALL', { id: users.get('ADMIN')!, teamId: null }, { user: { permissions: [{ code: 'enquiries.write', scope: 'ALL' }] }, ip: null } as never));
    const rolled = await pool.query<{ status: string; opportunity_id: string | null }>(`SELECT status, opportunity_id FROM enquiries WHERE id = $1`, [rollbackEnquiry.json.data.id]);
    assert.equal(rolled.rows[0].status, 'QUALIFIED');
    assert.equal(rolled.rows[0].opportunity_id, null);
    assert.equal((await pool.query(`SELECT source FROM tasks WHERE id = $1`, [rollbackTask.rows[0].id])).rows[0].source, 'ENQUIRY_FOLLOW_UP');
    assert.equal((await pool.query(`SELECT id FROM opportunities WHERE enquiry_id = $1`, [rollbackEnquiry.json.data.id])).rowCount, 0);

    for (const stageCode of ['NEEDS_ANALYSIS', 'PROPOSAL', 'NEGOTIATION']) {
      assert.equal((await request(port, 'PATCH', `/api/opportunities/${waivedOpportunity.json.data.id}/stage`, { stageCode }, executive)).status, 200);
    }
    const won = await request(port, 'PATCH', `/api/opportunities/${waivedOpportunity.json.data.id}/stage`, { stageCode: 'WON', wonExceptionReason: 'The buyer confirmed the order verbally' }, executive);
    assert.equal(won.status, 200, won.json.message);
    assert.equal((await pool.query<{ lifecycle_status: string }>(`SELECT lifecycle_status FROM accounts WHERE id = $1`, [account.json.data.id])).rows[0].lifecycle_status, 'PROSPECT');

    const hidden = await request(port, 'POST', '/api/accounts', { legalName: `G1 Hidden ${stamp}`, displayName: `G1 Hidden ${stamp}` }, admin);
    assert.equal(hidden.status, 201, hidden.json.message);
    ids.accounts.push(hidden.json.data.id);
    const hiddenOpportunity = await request(port, 'POST', '/api/opportunities', {
      accountId: hidden.json.data.id, title: `Hidden G1 ${stamp}`, probability: 10, expectedCloseDate: '2026-12-15', nextActionWaivedReason: 'No follow-up is required for this hidden record'
    }, admin);
    assert.equal(hiddenOpportunity.status, 201, hiddenOpportunity.json.message);
    ids.opportunities.push(hiddenOpportunity.json.data.id);
    const pageTitles = [`Page G1 ${stamp} A`, `Page G1 ${stamp} B`, `Page G1 ${stamp} C`];
    for (const title of pageTitles) {
      const created = await request(port, 'POST', '/api/opportunities', {
        accountId: account.json.data.id, title, probability: 20, expectedCloseDate: '2026-12-01', nextActionWaivedReason: 'No follow-up is required for this page record'
      }, executive);
      assert.equal(created.status, 201, created.json.message);
      ids.opportunities.push(created.json.data.id);
    }
    const search = encodeURIComponent(`Page G1 ${stamp}`);
    const firstPage = await request(port, 'GET', `/api/opportunities?q=${search}&pageSize=1&page=1`, undefined, executive);
    assert.equal(firstPage.json.pagination?.pageSize, 1);
    assert.equal(firstPage.json.pagination?.total, 3);
    assert.equal(firstPage.json.pagination?.totalPages, 3);
    assert.equal(firstPage.json.data.length, 1);
    const secondPage = await request(port, 'GET', `/api/opportunities?q=${search}&pageSize=1&page=2&status=OPEN`, undefined, executive);
    assert.equal(secondPage.json.data.length, 1);
    assert.notEqual(secondPage.json.data[0].id, firstPage.json.data[0].id);
    const emptyPage = await request(port, 'GET', `/api/opportunities?q=${search}&pageSize=1&page=9`, undefined, executive);
    assert.equal(emptyPage.json.data.length, 0);
    assert.equal(emptyPage.json.pagination?.total, 3);
    assert.equal(emptyPage.json.pagination?.page, 9);
    const clamped = await request(port, 'GET', `/api/opportunities?q=${search}&pageSize=500&page=0`, undefined, executive);
    assert.equal(clamped.json.pagination?.page, 1);
    assert.equal(clamped.json.pagination?.pageSize, 100);
    assert.equal(clamped.json.data.length, 3);
    const defaults = await request(port, 'GET', `/api/opportunities?q=${search}`, undefined, executive);
    assert.equal(defaults.json.pagination?.pageSize, 25);
    const dated = await request(port, 'GET', `/api/opportunities?q=${search}&closeFrom=2026-12-01&closeTo=2026-12-01&stage=QUALIFICATION`, undefined, executive);
    assert.equal(dated.json.pagination?.total, 3);
    assert.equal((await request(port, 'GET', `/api/opportunities?q=${encodeURIComponent(`Hidden G1 ${stamp}`)}`, undefined, executive)).json.pagination?.total, 0);
    assert.equal((await request(port, 'GET', `/api/opportunities?q=${encodeURIComponent(`Hidden G1 ${stamp}`)}`, undefined, admin)).json.pagination?.total, 1);
    const sameTeam = (await pool.query<{ same: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM users executive
         JOIN users manager ON manager.id = $2
         WHERE executive.id = $1 AND manager.team_id IS NOT NULL AND (
           executive.team_id = manager.team_id
           OR executive.id IN (SELECT user_id FROM team_members WHERE team_id = manager.team_id)
         )
       ) AS same`,
      [users.get('SALES_EXECUTIVE'), users.get('SALES_MANAGER')]
    )).rows[0].same;
    const managerOpportunities = await request(port, 'GET', `/api/opportunities?q=${search}&pageSize=25&page=1`, undefined, manager);
    assert.equal(managerOpportunities.status, 200);
    assert.equal(managerOpportunities.json.pagination?.total, sameTeam ? 3 : 0);
    assert.equal((await request(port, 'GET', '/api/opportunities', undefined, service)).status, 403);
    assert.equal((await request(port, 'GET', '/api/opportunities')).status, 401);

    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const product = await request(port, 'POST', '/api/products', {
      code: `G1${stamp}`.slice(0, 20), name: `G1 Product ${stamp}`, categoryId: lists.json.data.product_categories[0].id,
      unitId: lists.json.data.units[0].id, taxCategoryId: lists.json.data.tax_categories[0].id, defaultPrice: '50.00'
    }, admin);
    assert.equal(product.status, 201, product.json.message);
    ids.products.push(product.json.data.id);
    const quotation = await request(port, 'POST', '/api/quotations', {
      opportunityId: transferred.json.data.id, accountId: account.json.data.id, quoteDate: '2026-11-18',
      lines: [{ productId: product.json.data.id, quantity: '1', rate: '50.00', discountPct: '0' }]
    }, executive);
    assert.equal(quotation.status, 201, quotation.json.message);
    ids.quotations.push(quotation.json.data.id);
    const quotes = await request(port, 'GET', `/api/quotations?opportunityId=${transferred.json.data.id}&status=DRAFT&from=2026-11-01&to=2026-11-30`, undefined, executive);
    assert.equal(quotes.json.pagination?.total, 1);
    assert.equal(quotes.json.data[0].grandTotal, quotation.json.data.grandTotal);
    assert.equal((await request(port, 'GET', `/api/quotations?opportunityId=${transferred.json.data.id}&status=ACCEPTED`, undefined, executive)).json.pagination?.total, 0);
    const quotationTwo = await request(port, 'POST', '/api/quotations', {
      opportunityId: transferred.json.data.id, accountId: account.json.data.id, quoteDate: '2026-11-19',
      lines: [{ productId: product.json.data.id, quantity: '2', rate: '50.00', discountPct: '0' }]
    }, executive);
    assert.equal(quotationTwo.status, 201, quotationTwo.json.message);
    ids.quotations.push(quotationTwo.json.data.id);
    const quotePage = await request(port, 'GET', `/api/quotations?opportunityId=${transferred.json.data.id}&pageSize=1&page=1`, undefined, executive);
    assert.equal(quotePage.json.pagination?.total, 2);
    assert.equal(quotePage.json.pagination?.totalPages, 2);
    assert.equal(quotePage.json.data.length, 1);
    const quoteNext = await request(port, 'GET', `/api/quotations?opportunityId=${transferred.json.data.id}&pageSize=1&page=2`, undefined, executive);
    assert.equal(quoteNext.json.data.length, 1);
    assert.notEqual(quoteNext.json.data[0].id, quotePage.json.data[0].id);
    const quoteEmpty = await request(port, 'GET', `/api/quotations?opportunityId=${transferred.json.data.id}&pageSize=1&page=6`, undefined, executive);
    assert.equal(quoteEmpty.json.data.length, 0);
    assert.equal(quoteEmpty.json.pagination?.total, 2);
    const quoteCapped = await request(port, 'GET', `/api/quotations?opportunityId=${transferred.json.data.id}&pageSize=500&page=0`, undefined, executive);
    assert.equal(quoteCapped.json.pagination?.page, 1);
    assert.equal(quoteCapped.json.pagination?.pageSize, 100);
    const managerQuotes = await request(port, 'GET', `/api/quotations?opportunityId=${transferred.json.data.id}`, undefined, manager);
    assert.equal(managerQuotes.json.pagination?.total, sameTeam ? 2 : 0);
    assert.equal((await request(port, 'GET', '/api/quotations', undefined, service)).status, 403);

    const complaint = await request(port, 'POST', '/api/complaints', {
      accountId: account.json.data.id, categoryId: lists.json.data.complaint_categories[0].id, priorityId: lists.json.data.complaint_priorities[0].id,
      subject: `G1 complaint ${stamp}`, description: 'The installed unit needs a service visit.', receivedDate: '2026-11-18', assigneeUserId: users.get('SERVICE_EXECUTIVE')
    }, service);
    assert.equal(complaint.status, 201, complaint.json.message);
    ids.complaints.push(complaint.json.data.id);
    const hiddenComplaint = await request(port, 'POST', '/api/complaints', {
      accountId: hidden.json.data.id, categoryId: lists.json.data.complaint_categories[0].id, priorityId: lists.json.data.complaint_priorities[0].id,
      subject: `G1 hidden complaint ${stamp}`, description: 'This complaint belongs to another account.', receivedDate: '2026-11-18', assigneeUserId: users.get('SERVICE_EXECUTIVE')
    }, service);
    assert.equal(hiddenComplaint.status, 201, hiddenComplaint.json.message);
    ids.complaints.push(hiddenComplaint.json.data.id);
    const visibleComplaints = await request(port, 'GET', `/api/complaints?q=${encodeURIComponent(`G1 complaint ${stamp}`)}&status=ASSIGNED&accountId=${account.json.data.id}&assigneeId=${users.get('SERVICE_EXECUTIVE')}&priorityId=${lists.json.data.complaint_priorities[0].id}`, undefined, executive);
    assert.equal(visibleComplaints.json.pagination?.total, 1);
    assert.equal((await request(port, 'GET', `/api/complaints?q=${encodeURIComponent(`G1 hidden complaint ${stamp}`)}`, undefined, executive)).json.pagination?.total, 0);
    assert.equal((await request(port, 'GET', `/api/complaints?q=${encodeURIComponent(`G1 hidden complaint ${stamp}`)}`, undefined, service)).json.pagination?.total, 1);
    const extraComplaint = await request(port, 'POST', '/api/complaints', {
      accountId: account.json.data.id, categoryId: lists.json.data.complaint_categories[0].id, priorityId: lists.json.data.complaint_priorities[0].id,
      subject: `G1 complaint ${stamp} extra`, description: 'A second service request for paging.', receivedDate: '2026-11-18', assigneeUserId: users.get('SERVICE_EXECUTIVE')
    }, service);
    assert.equal(extraComplaint.status, 201, extraComplaint.json.message);
    ids.complaints.push(extraComplaint.json.data.id);
    const complaintSearch = encodeURIComponent(`G1 complaint ${stamp}`);
    const complaintPage = await request(port, 'GET', `/api/complaints?q=${complaintSearch}&pageSize=1&page=1`, undefined, service);
    assert.equal(complaintPage.json.pagination?.total, 2);
    assert.equal(complaintPage.json.pagination?.totalPages, 2);
    assert.equal(complaintPage.json.data[0].id, extraComplaint.json.data.id);
    const complaintNext = await request(port, 'GET', `/api/complaints?q=${complaintSearch}&pageSize=1&page=2`, undefined, service);
    assert.equal(complaintNext.json.data[0].id, complaint.json.data.id);
    const complaintEmpty = await request(port, 'GET', `/api/complaints?q=${complaintSearch}&pageSize=1&page=7`, undefined, service);
    assert.equal(complaintEmpty.json.data.length, 0);
    assert.equal(complaintEmpty.json.pagination?.total, 2);
    const complaintCapped = await request(port, 'GET', `/api/complaints?q=${complaintSearch}&pageSize=500&page=-3`, undefined, service);
    assert.equal(complaintCapped.json.pagination?.page, 1);
    assert.equal(complaintCapped.json.pagination?.pageSize, 100);
    const serviceTeam = (await pool.query<{ same: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM users service
         JOIN users manager ON manager.id = $2
         WHERE service.id = $1 AND manager.team_id IS NOT NULL AND (
           service.team_id = manager.team_id
           OR service.id IN (SELECT user_id FROM team_members WHERE team_id = manager.team_id)
         )
       ) AS same`,
      [users.get('SERVICE_EXECUTIVE'), users.get('SALES_MANAGER')]
    )).rows[0].same;
    assert.equal((await request(port, 'GET', `/api/complaints?q=${complaintSearch}`, undefined, manager)).json.pagination?.total, serviceTeam ? 2 : 0);
    assert.equal((await request(port, 'GET', `/api/complaints?q=${complaintSearch}`, undefined, admin)).json.pagination?.total, 2);
    assert.equal((await request(port, 'GET', '/api/complaints')).status, 401);

    const noteType = (await pool.query<{ id: string }>(`SELECT id FROM activity_types WHERE code = 'NOTE'`)).rows[0].id;
    const times = [new Date(Date.now() - 30 * 60 * 1000).toISOString(), new Date(Date.now() - 20 * 60 * 1000).toISOString(), new Date(Date.now() - 10 * 60 * 1000).toISOString()];
    const activityIds: string[] = [];
    for (const occurredAt of times) {
      const created = await request(port, 'POST', '/api/activities', {
        activityTypeId: noteType, accountId: account.json.data.id, subject: `G1 note ${stamp}`, occurredAt
      }, executive);
      assert.equal(created.status, 201, created.json.message);
      activityIds.push(created.json.data.id);
      ids.activities.push(created.json.data.id);
    }
    const activityPage = await request(port, 'GET', `/api/activities?accountId=${account.json.data.id}&activityTypeId=${noteType}&pageSize=2&page=1`, undefined, executive);
    assert.equal(activityPage.json.pagination?.total, 3);
    assert.equal(activityPage.json.pagination?.totalPages, 2);
    assert.deepEqual(activityPage.json.data.map((row: { id: string }) => row.id), [activityIds[2], activityIds[1]]);
    const activityNext = await request(port, 'GET', `/api/activities?accountId=${account.json.data.id}&activityTypeId=${noteType}&pageSize=2&page=2`, undefined, executive);
    assert.deepEqual(activityNext.json.data.map((row: { id: string }) => row.id), [activityIds[0]]);
    const activityEmpty = await request(port, 'GET', `/api/activities?accountId=${account.json.data.id}&pageSize=2&page=8`, undefined, executive);
    assert.equal(activityEmpty.json.data.length, 0);
    assert.ok((activityEmpty.json.pagination?.total ?? 0) >= 3);
    assert.equal((await request(port, 'GET', `/api/activities?accountId=${account.json.data.id}&occurredFrom=${encodeURIComponent(times[1])}`, undefined, executive)).json.pagination?.total, 2);
    assert.equal((await request(port, 'GET', `/api/activities?accountId=${account.json.data.id}`, undefined, service)).json.pagination?.total, 0);
    const managerActivities = await request(port, 'GET', `/api/activities?accountId=${account.json.data.id}&activityTypeId=${noteType}&pageSize=100`, undefined, manager);
    assert.equal(managerActivities.json.pagination?.total, sameTeam ? 3 : 0);
    assert.equal((await request(port, 'GET', `/api/activities?accountId=${account.json.data.id}&activityTypeId=${noteType}&pageSize=500`, undefined, admin)).json.pagination?.pageSize, 100);
    const project = await request(port, 'POST', '/api/projects', { name: `G1 Project ${stamp}`, accountId: account.json.data.id }, executive);
    assert.equal(project.status, 201, project.json.message);
    ids.projects.push(project.json.data.id);
    const visit = await request(port, 'POST', '/api/visits', {
      mode: 'PLAN', accountId: account.json.data.id, projectId: project.json.data.id, visitType: 'SITE', plannedAt: new Date(Date.now() - 60000).toISOString()
    }, executive);
    assert.equal(visit.status, 201, visit.json.message);
    ids.visits.push(visit.json.data.id);
    assert.equal((await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-in`, {}, executive)).status, 200);
    assert.equal((await request(port, 'POST', `/api/visits/${visit.json.data.id}/check-out`, { outcome: 'Site notes filed', nextAction: 'Share the notes' }, executive)).status, 200);
    const withVisit = await request(port, 'GET', `/api/activities?projectId=${project.json.data.id}&pageSize=100`, undefined, executive);
    assert.equal(withVisit.json.data.filter((row: { id: string; recordKind: string }) => row.id === visit.json.data.id && row.recordKind === 'visit').length, 1);
    assert.equal((await pool.query(`SELECT id FROM activities WHERE id = $1`, [visit.json.data.id])).rowCount, 0);
    assert.equal((await request(port, 'GET', '/api/activities')).status, 401);
  } finally {
    server.close();
  }
});
