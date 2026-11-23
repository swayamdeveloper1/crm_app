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
import { dispatchDueReminders } from '../src/modules/pipeline/pipeline.service';
const ids = {
  accounts: [] as string[],
  enquiries: [] as string[],
  opportunities: [] as string[],
  tasks: [] as string[],
  quotations: [] as string[],
  products: [] as string[],
  complaints: [] as string[],
  users: [] as string[],
  roles: [] as string[]
};

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  const parents = [...ids.tasks, ...ids.enquiries, ...ids.opportunities, ...ids.complaints, ...ids.quotations, ...ids.accounts];
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', parents);
  await clear('DELETE FROM quotation_lines WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotation_decisions WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotations WHERE id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[]) OR account_id = ANY($1::uuid[])', [...ids.tasks, ...ids.accounts]);
  await clear('DELETE FROM complaint_events WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaints WHERE id = ANY($1::uuid[])', ids.complaints);
  await clear('UPDATE enquiries SET opportunity_id = NULL WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM enquiries WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM products WHERE id = ANY($1::uuid[])', ids.products);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await clear('DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])', ids.users);
  await clear('UPDATE users SET is_active = FALSE WHERE id = ANY($1::uuid[])', ids.users);
  await clear('UPDATE roles SET is_active = FALSE WHERE id = ANY($1::uuid[]) AND is_system = FALSE', ids.roles);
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

async function copyFollowUp(taskId: string, column: 'enquiry_id' | 'opportunity_id') {
  const copied = await pool.query<{ id: string }>(
    `INSERT INTO tasks (title, priority_id, assignee_user_id, owner_user_id, team_id, due_at, reminder_at, account_id, ${column}, source, created_by, updated_by)
     SELECT left(title || ' later', 200), priority_id, assignee_user_id, owner_user_id, team_id, due_at + interval '2 days', due_at + interval '2 days', account_id, ${column}, source, created_by, updated_by
     FROM tasks WHERE id = $1 RETURNING id`,
    [taskId]
  );
  ids.tasks.push(copied.rows[0].id);
  return copied.rows[0].id;
}

test('phase 1 account 360, follow-up cleanup, quotation acceptance, and catalogue edit', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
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
    const executive = tokens.get('SALES_EXECUTIVE')!;
    const service = tokens.get('SERVICE_EXECUTIVE')!;
    assert.equal((await request(port, 'GET', '/api/accounts/00000000-0000-4000-8000-000000000000/timeline')).status, 401);

    const account = await request(port, 'POST', '/api/accounts', { legalName: `P1 Account ${stamp}`, displayName: `P1 Account ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const emptySummary = await request(port, 'GET', `/api/accounts/${account.json.data.id}/summary`, undefined, executive);
    assert.equal(emptySummary.status, 200, emptySummary.json.message);
    assert.equal(emptySummary.json.data.counts.openEnquiries, 0);
    assert.equal(emptySummary.json.data.counts.openOpportunities, 0);
    const emptyTimeline = await request(port, 'GET', `/api/accounts/${account.json.data.id}/timeline?pageSize=500&page=abc`, undefined, executive);
    assert.equal(emptyTimeline.json.pagination?.page, 1);
    assert.equal(emptyTimeline.json.pagination?.pageSize, 100);
    const beforeRows = await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM notifications');

    const sources = await request(port, 'GET', '/api/enquiries/sources', undefined, executive);
    const categories = await request(port, 'GET', '/api/enquiries/categories', undefined, executive);
    const past = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const enquiry = await request(port, 'POST', '/api/enquiries', {
      title: `P1 convert ${stamp}`, accountId: account.json.data.id, sourceId: sources.json.data[0].id, categoryId: categories.json.data[0].id,
      requirement: `p1-requirement-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: past
    }, executive);
    assert.equal(enquiry.status, 201, enquiry.json.message);
    ids.enquiries.push(enquiry.json.data.id);
    const firstTask = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE enquiry_id = $1 AND source = 'ENQUIRY_FOLLOW_UP' AND status = 'OPEN'`, [enquiry.json.data.id]);
    assert.equal(firstTask.rowCount, 1);
    ids.tasks.push(firstTask.rows[0].id);
    await assert.rejects(() => copyFollowUp(firstTask.rows[0].id, 'enquiry_id'), (error: { code?: string }) => error.code === '23505');
    await dispatchDueReminders();
    const reminder = await pool.query<{ id: string }>(`SELECT id FROM notifications WHERE entity_id = $1 AND reminder_status = 'PENDING' LIMIT 1`, [firstTask.rows[0].id]);
    assert.equal(reminder.rowCount, 1);
    assert.equal((await request(port, 'POST', `/api/notifications/${reminder.rows[0].id}/snooze`, { until: '1h' }, executive)).status, 200);
    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${enquiry.json.data.id}/status`, { status }, executive)).status, 200);
    const converted = await request(port, 'POST', `/api/opportunities/from-enquiry/${enquiry.json.data.id}`, {}, executive);
    assert.equal(converted.status, 201, converted.json.message);
    ids.opportunities.push(converted.json.data.id);
    const moved = await pool.query<{ id: string; source: string; status: string }>(`SELECT id, source, status FROM tasks WHERE id = $1`, [firstTask.rows[0].id]);
    assert.equal(moved.rows[0].source, 'OPPORTUNITY_FOLLOW_UP');
    assert.equal(moved.rows[0].status, 'OPEN');
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE enquiry_id = $1 AND source = 'ENQUIRY_FOLLOW_UP' AND status IN ('OPEN','IN_PROGRESS')`, [enquiry.json.data.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT id FROM audit_logs WHERE action = 'follow-up.transferred' AND entity_id = $1`, [converted.json.data.id])).rowCount, 1);
    assert.equal((await request(port, 'POST', `/api/opportunities/from-enquiry/${enquiry.json.data.id}`, {}, executive)).status, 409);
    assert.equal((await request(port, 'POST', '/api/opportunities', {
      accountId: account.json.data.id, enquiryId: enquiry.json.data.id, title: `P1 repeat ${stamp}`, probability: 10, expectedCloseDate: '2026-12-20', nextActionWaivedReason: 'Already converted and should stay that way'
    }, executive)).status, 409);
    assert.equal((await pool.query<{ reminder_status: string }>(`SELECT reminder_status FROM notifications WHERE id = $1`, [reminder.rows[0].id])).rows[0].reminder_status, 'SNOOZED');

    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const priority = lists.json.data.task_priorities[0].id as string;
    const reassigned = await request(port, 'POST', '/api/tasks', {
      accountId: account.json.data.id, title: `P1 reassign ${stamp}`, priorityId: priority, dueAt: past, assigneeUserId: users.get('SALES_EXECUTIVE')
    }, admin);
    assert.equal(reassigned.status, 201, reassigned.json.message);
    ids.tasks.push(reassigned.json.data.id);
    await dispatchDueReminders();
    const oldReminder = await pool.query<{ id: string }>(`SELECT id FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND user_id = $2 AND reminder_status IN ('PENDING','SNOOZED')`, [reassigned.json.data.id, users.get('SALES_EXECUTIVE')]);
    assert.equal(oldReminder.rowCount, 1);
    const movedAssignee = await request(port, 'PUT', `/api/tasks/${reassigned.json.data.id}`, {
      accountId: account.json.data.id, title: `P1 reassign ${stamp}`, priorityId: priority, dueAt: past, assigneeUserId: users.get('ADMIN')
    }, admin);
    assert.equal(movedAssignee.status, 200, movedAssignee.json.message);
    assert.equal((await pool.query<{ reminder_status: string; stop_reason: string }>(`SELECT reminder_status, stop_reason FROM notifications WHERE id = $1`, [oldReminder.rows[0].id])).rows[0].stop_reason, 'REASSIGNED');
    await Promise.all([dispatchDueReminders(), dispatchDueReminders()]);
    const activeAfterMove = await pool.query(`SELECT id FROM notifications WHERE entity_type = 'task' AND entity_id = $1 AND reminder_status = 'PENDING'`, [reassigned.json.data.id]);
    assert.equal(activeAfterMove.rowCount, 1);

    for (const stageCode of ['NEEDS_ANALYSIS', 'PROPOSAL', 'NEGOTIATION']) {
      assert.equal((await request(port, 'PATCH', `/api/opportunities/${converted.json.data.id}/stage`, { stageCode }, executive)).status, 200);
    }
    await assert.rejects(() => copyFollowUp(firstTask.rows[0].id, 'opportunity_id'), (error: { code?: string }) => error.code === '23505');
    const productCode = `P1${String(stamp).slice(-8)}`;
    const product = await request(port, 'POST', '/api/products', {
      code: productCode, name: `P1 Product ${stamp}`, categoryId: lists.json.data.product_categories[0].id,
      unitId: lists.json.data.units[0].id, taxCategoryId: lists.json.data.tax_categories[0].id, defaultPrice: '25.00'
    }, admin);
    assert.equal(product.status, 201, product.json.message);
    ids.products.push(product.json.data.id);
    const quoteBody = { opportunityId: converted.json.data.id, accountId: account.json.data.id, quoteDate: '2026-11-18', lines: [{ productId: product.json.data.id, quantity: '2', rate: '25.00', discountPct: '0' }] };
    const firstQuote = await request(port, 'POST', '/api/quotations', quoteBody, executive);
    const secondQuote = await request(port, 'POST', '/api/quotations', { ...quoteBody, quoteDate: '2026-11-19', lines: [{ productId: product.json.data.id, quantity: '3', rate: '25.00', discountPct: '0' }] }, executive);
    assert.equal(firstQuote.status, 201, firstQuote.json.message);
    assert.equal(secondQuote.status, 201, secondQuote.json.message);
    ids.quotations.push(firstQuote.json.data.id, secondQuote.json.data.id);
    for (const quote of [firstQuote, secondQuote]) {
      assert.equal((await request(port, 'POST', `/api/quotations/${quote.json.data.id}/submit`, {}, executive)).status, 200);
      assert.equal((await request(port, 'POST', `/api/quotations/${quote.json.data.id}/decision`, { action: 'APPROVED', remarks: 'Approved for the phase one check' }, admin)).status, 200);
      assert.equal((await request(port, 'POST', `/api/quotations/${quote.json.data.id}/send`, {}, executive)).status, 200);
    }
    const sentAudit = await request(port, 'GET', `/api/audit?entityId=${firstQuote.json.data.id}&action=quotation.sent&pageSize=5`, undefined, admin);
    assert.equal(sentAudit.json.data.some((row: { action: string }) => row.action === 'quotation.sent'), true);
    const responses = await Promise.all([
      request(port, 'POST', `/api/quotations/${firstQuote.json.data.id}/response`, { status: 'ACCEPTED' }, executive),
      request(port, 'POST', `/api/quotations/${secondQuote.json.data.id}/response`, { status: 'ACCEPTED' }, executive)
    ]);
    const accepted = responses.filter((row) => row.status === 200);
    const rejected = responses.filter((row) => row.status === 409);
    assert.equal(accepted.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal((await pool.query(`SELECT id FROM quotations WHERE opportunity_id = $1 AND status = 'ACCEPTED'`, [converted.json.data.id])).rowCount, 1);
    const lineBefore = await pool.query<{ description: string; quantity: string; rate: string; line_total: string }>(`SELECT description, quantity::text, rate::text, line_total::text FROM quotation_lines WHERE quotation_id = $1`, [firstQuote.json.data.id]);
    const editedProduct = await request(port, 'PATCH', `/api/products/${product.json.data.id}`, {
      code: `CHANGED${stamp}`, name: `P1 Product edited ${stamp}`, categoryId: lists.json.data.product_categories[0].id,
      unitId: lists.json.data.units[0].id, taxCategoryId: lists.json.data.tax_categories[0].id, defaultPrice: '99.00', isActive: false
    }, admin);
    assert.equal(editedProduct.status, 409);
    const renamed = await request(port, 'PATCH', `/api/products/${product.json.data.id}`, {
      code: productCode, name: `P1 Product edited ${stamp}`, categoryId: lists.json.data.product_categories[0].id,
      unitId: lists.json.data.units[0].id, taxCategoryId: lists.json.data.tax_categories[0].id, defaultPrice: '99.00', isActive: false
    }, admin);
    assert.equal(renamed.status, 200, renamed.json.message);
    const lineAfter = await pool.query<{ description: string; quantity: string; rate: string; line_total: string }>(`SELECT description, quantity::text, rate::text, line_total::text FROM quotation_lines WHERE quotation_id = $1`, [firstQuote.json.data.id]);
    assert.deepEqual(lineAfter.rows, lineBefore.rows);
    assert.equal((await request(port, 'GET', `/api/products?q=${encodeURIComponent(`P1 Product edited ${stamp}`)}&active=true`, undefined, admin)).json.pagination?.total, 0);
    assert.equal((await request(port, 'GET', `/api/products?q=${encodeURIComponent(`P1 Product edited ${stamp}`)}&active=false`, undefined, admin)).json.pagination?.total, 1);
    assert.equal((await request(port, 'PATCH', `/api/products/${product.json.data.id}`, {
      code: productCode, name: `P1 Product edited ${stamp}`, categoryId: lists.json.data.product_categories[0].id,
      unitId: lists.json.data.units[0].id, taxCategoryId: lists.json.data.tax_categories[0].id, defaultPrice: '99.00', isActive: true
    }, service)).status, 403);
    const inactiveQuote = await request(port, 'POST', '/api/quotations', {
      opportunityId: converted.json.data.id, accountId: account.json.data.id, quoteDate: '2026-11-20',
      lines: [{ productId: product.json.data.id, quantity: '1', rate: '99.00', discountPct: '0' }]
    }, executive);
    assert.equal(inactiveQuote.status, 400);

    const won = await request(port, 'PATCH', `/api/opportunities/${converted.json.data.id}/stage`, { stageCode: 'WON', closureNote: 'The buyer accepted the quotation.' }, executive);
    assert.equal(won.status, 200, won.json.message);
    assert.equal((await pool.query<{ lifecycle_status: string }>(`SELECT lifecycle_status FROM accounts WHERE id = $1`, [account.json.data.id])).rows[0].lifecycle_status, 'PROSPECT');
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE opportunity_id = $1 AND source = 'OPPORTUNITY_FOLLOW_UP' AND status = 'CANCELLED'`, [converted.json.data.id])).rowCount, 1);
    assert.equal((await pool.query<{ next_follow_up_at: Date | null }>(`SELECT next_follow_up_at FROM opportunities WHERE id = $1`, [converted.json.data.id])).rows[0].next_follow_up_at, null);
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_id = $1 AND reminder_status IN ('PENDING','SNOOZED')`, [firstTask.rows[0].id])).rowCount, 0);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${converted.json.data.id}/stage`, { stageCode: 'LOST', lossReasonId: lists.json.data.opportunity_loss_reasons[0].id, closureNote: 'This opportunity is already closed.' }, executive)).status, 409);
    await dispatchDueReminders();
    assert.equal((await pool.query(`SELECT id FROM notifications WHERE entity_type = 'opportunity' AND entity_id = $1 AND reminder_status IN ('PENDING','SNOOZED')`, [converted.json.data.id])).rowCount, 0);

    const lostEnquiry = await request(port, 'POST', '/api/enquiries', {
      title: `P1 lost ${stamp}`, accountId: account.json.data.id, sourceId: sources.json.data[0].id, categoryId: categories.json.data[0].id,
      requirement: `p1-lost-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: past
    }, executive);
    assert.equal(lostEnquiry.status, 201, lostEnquiry.json.message);
    ids.enquiries.push(lostEnquiry.json.data.id);
    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${lostEnquiry.json.data.id}/status`, { status }, executive)).status, 200);
    const lostOpportunity = await request(port, 'POST', `/api/opportunities/from-enquiry/${lostEnquiry.json.data.id}`, {}, executive);
    assert.equal(lostOpportunity.status, 201, lostOpportunity.json.message);
    ids.opportunities.push(lostOpportunity.json.data.id);
    const lostTask = await pool.query<{ id: string }>(`SELECT id FROM tasks WHERE opportunity_id = $1 AND source = 'OPPORTUNITY_FOLLOW_UP'`, [lostOpportunity.json.data.id]);
    ids.tasks.push(lostTask.rows[0].id);
    await assert.rejects(() => copyFollowUp(lostTask.rows[0].id, 'opportunity_id'), (error: { code?: string }) => error.code === '23505');
    const lost = await request(port, 'PATCH', `/api/opportunities/${lostOpportunity.json.data.id}/stage`, {
      stageCode: 'LOST', lossReasonId: lists.json.data.opportunity_loss_reasons[0].id, closureNote: 'The buyer chose another supplier.', competitorName: `Rival ${stamp}`
    }, executive);
    assert.equal(lost.status, 200, lost.json.message);
    assert.equal((await pool.query(`SELECT id FROM tasks WHERE opportunity_id = $1 AND source = 'OPPORTUNITY_FOLLOW_UP' AND status <> 'CANCELLED'`, [lostOpportunity.json.data.id])).rowCount, 0);
    assert.equal((await pool.query<{ next_follow_up_at: Date | null }>(`SELECT next_follow_up_at FROM opportunities WHERE id = $1`, [lostOpportunity.json.data.id])).rows[0].next_follow_up_at, null);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${lostOpportunity.json.data.id}/stage`, { stageCode: 'QUALIFICATION' }, executive)).status, 409);

    const complaint = await request(port, 'POST', '/api/complaints', {
      accountId: account.json.data.id, categoryId: lists.json.data.complaint_categories[0].id, priorityId: lists.json.data.complaint_priorities[0].id,
      subject: `P1 complaint ${stamp}`, description: 'The account needs a service check.', receivedDate: '2026-11-18', assigneeUserId: users.get('SERVICE_EXECUTIVE')
    }, service);
    assert.equal(complaint.status, 201, complaint.json.message);
    ids.complaints.push(complaint.json.data.id);
    const serviceSummary = await request(port, 'GET', `/api/accounts/${account.json.data.id}/summary`, undefined, service);
    assert.equal(serviceSummary.status, 200);
    assert.equal(serviceSummary.json.data.counts.openEnquiries, undefined);
    assert.equal(serviceSummary.json.data.counts.openComplaints >= 1, true);
    const serviceTimeline = await request(port, 'GET', `/api/accounts/${account.json.data.id}/timeline?pageSize=100`, undefined, service);
    assert.equal(serviceTimeline.json.data.some((row: { kind: string }) => row.kind === 'enquiry'), false);
    assert.equal((await request(port, 'GET', `/api/enquiries?accountId=${account.json.data.id}`, undefined, service)).status, 403);
    const limitedRole = await request(port, 'POST', '/api/roles', {
      name: `P1 Account Reader ${stamp}`,
      permissions: [
        { code: 'accounts.read', scope: 'ALL' }, { code: 'enquiries.read', scope: 'ALL' },
        { code: 'profile.read', scope: 'OWN' }, { code: 'password.change', scope: 'OWN' }
      ]
    }, admin);
    assert.equal(limitedRole.status, 201, limitedRole.json.message);
    ids.roles.push(limitedRole.json.data.id);
    const limitedUser = await request(port, 'POST', '/api/users', {
      name: `P1 Reader ${stamp}`, email: `p1.reader.${stamp}@crmtest.local`, password: 'TempPass123', roleCodes: [limitedRole.json.data.code]
    }, admin);
    assert.equal(limitedUser.status, 201, limitedUser.json.message);
    ids.users.push(limitedUser.json.data.id);
    const limitedLogin = await request(port, 'POST', '/api/auth/login', { email: limitedUser.json.data.email, password: 'TempPass123' });
    assert.equal(limitedLogin.status, 200, limitedLogin.json.message);
    const limitedSummary = await request(port, 'GET', `/api/accounts/${account.json.data.id}/summary`, undefined, limitedLogin.json.data.token);
    assert.equal(limitedSummary.json.data.counts.openOpportunities, undefined);
    assert.equal(typeof limitedSummary.json.data.counts.openEnquiries, 'number');
    const limitedTimeline = await request(port, 'GET', `/api/accounts/${account.json.data.id}/timeline?pageSize=100`, undefined, limitedLogin.json.data.token);
    assert.equal(limitedTimeline.json.data.some((row: { kind: string }) => row.kind === 'opportunity'), false);
    const adminSummary = await request(port, 'GET', `/api/accounts/${account.json.data.id}/summary`, undefined, admin);
    assert.equal(adminSummary.json.data.counts.openEnquiries, 0);
    assert.equal(adminSummary.json.data.counts.quotations >= 2, true);
    const timeline = await request(port, 'GET', `/api/accounts/${account.json.data.id}/timeline?page=1&pageSize=25`, undefined, admin);
    assert.equal(timeline.json.pagination?.total > 0, true);
    const pastEnd = await request(port, 'GET', `/api/accounts/${account.json.data.id}/timeline?page=50&pageSize=25`, undefined, admin);
    assert.equal(pastEnd.json.data.length, 0);
    assert.equal(pastEnd.json.pagination?.total, timeline.json.pagination?.total);

    const usersPage = await request(port, 'GET', '/api/users?page=1&pageSize=1', undefined, admin);
    assert.equal(usersPage.json.pagination?.pageSize, 1);
    assert.equal(usersPage.json.pagination?.total >= 1, true);
    assert.equal(usersPage.json.data.length, 1);
    const usersBeyond = await request(port, 'GET', `/api/users?page=${(usersPage.json.pagination?.totalPages ?? 1) + 5}&pageSize=1`, undefined, admin);
    assert.equal(usersBeyond.json.data.length, 0);
    assert.equal(usersBeyond.json.pagination?.total, usersPage.json.pagination?.total);
    const teamsPage = await request(port, 'GET', '/api/teams?pageSize=1&page=1', undefined, admin);
    assert.equal(teamsPage.json.pagination?.pageSize, 1);
    assert.equal(typeof teamsPage.json.pagination?.total, 'number');
    const auditPage = await request(port, 'GET', '/api/audit?pageSize=1&page=1', undefined, admin);
    assert.equal(auditPage.json.data.length, 1);
    assert.equal(auditPage.json.pagination?.total >= 1, true);
    const auditBeyond = await request(port, 'GET', '/api/audit?pageSize=1&page=999999', undefined, admin);
    assert.equal(auditBeyond.json.data.length, 0);
    assert.equal(auditBeyond.json.pagination?.total, auditPage.json.pagination?.total);
    await Promise.all([dispatchDueReminders(), dispatchDueReminders()]);
    const afterRows = await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM notifications');
    assert.equal(afterRows.rows[0].n >= beforeRows.rows[0].n, true);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
