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

const ids = { accounts: [] as string[], contacts: [] as string[], projects: [] as string[], enquiries: [] as string[], opportunities: [] as string[], quotations: [] as string[], products: [] as string[], complaints: [] as string[], tasks: [] as string[] };

test.after(async () => {
  const clear = async (sql: string, values: string[]) => { if (values.length) await pool.query(sql, [values]); };
  await clear('DELETE FROM task_events WHERE task_id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM tasks WHERE id = ANY($1::uuid[])', ids.tasks);
  await clear('DELETE FROM activities WHERE account_id = ANY($1::uuid[])', ids.accounts);
  await clear('DELETE FROM quotation_lines WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotation_decisions WHERE quotation_id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM quotations WHERE id = ANY($1::uuid[])', ids.quotations);
  await clear('DELETE FROM complaint_events WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaints WHERE id = ANY($1::uuid[])', ids.complaints);
  await clear('UPDATE enquiries SET opportunity_id = NULL WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM opportunity_stage_events WHERE opportunity_id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM opportunities WHERE id = ANY($1::uuid[])', ids.opportunities);
  await clear('DELETE FROM enquiries WHERE id = ANY($1::uuid[])', ids.enquiries);
  await clear('DELETE FROM products WHERE id = ANY($1::uuid[])', ids.products);
  await clear('DELETE FROM projects WHERE id = ANY($1::uuid[])', ids.projects);
  await clear('DELETE FROM contacts WHERE id = ANY($1::uuid[])', ids.contacts);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { message?: string; data?: any; errors?: Record<string, string> };

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}
function request(port: number, method: string, urlPath: string, body?: unknown, token?: string) {
  return new Promise<{ status: number; json: Json; raw: Buffer }>((resolve, reject) => {
    const payload = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string | number> = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        resolve({ status: res.statusCode || 0, raw, json: text && text.startsWith('{') ? JSON.parse(text) : {} });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('pipeline conversion, quotation approval, complaints, and reports', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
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
    assert.equal((await request(port, 'GET', '/api/opportunities', undefined, service)).status, 403);
    assert.equal((await request(port, 'GET', '/api/quotations', undefined, service)).status, 403);

    const sources = await request(port, 'GET', '/api/enquiries/sources', undefined, admin);
    const categories = await request(port, 'GET', '/api/enquiries/categories', undefined, admin);
    const account = await request(port, 'POST', '/api/accounts', { legalName: `Pipe Acct ${stamp}`, displayName: `Pipe Acct ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const enquiry = await request(port, 'POST', '/api/enquiries', {
      title: `Pipe Enquiry ${stamp}`, accountId: account.json.data.id, sourceId: sources.json.data[0].id, categoryId: categories.json.data[0].id,
      requirement: `pipe-requirement-${stamp}`, receivedDate: '2026-11-18', nextFollowUpAt: '2026-11-20T09:00:00.000Z'
    }, executive);
    assert.equal(enquiry.status, 201, enquiry.json.message);
    ids.enquiries.push(enquiry.json.data.id);
    const followUps = await pool.query('SELECT id FROM tasks WHERE enquiry_id = $1', [enquiry.json.data.id]);
    followUps.rows.forEach((row) => ids.tasks.push(row.id));
    assert.equal(followUps.rowCount, 1);
    assert.equal((await request(port, 'POST', `/api/opportunities/from-enquiry/${enquiry.json.data.id}`, {}, executive)).status, 400);
    for (const status of ['CONTACTED', 'QUALIFIED']) assert.equal((await request(port, 'PATCH', `/api/enquiries/${enquiry.json.data.id}/status`, { status }, executive)).status, 200);
    const converted = await request(port, 'POST', `/api/opportunities/from-enquiry/${enquiry.json.data.id}`, {}, executive);
    assert.equal(converted.status, 201, converted.json.message);
    assert.match(converted.json.data.opportunityNo, /^OPP-\d{6}$/);
    ids.opportunities.push(converted.json.data.id);
    assert.equal((await request(port, 'POST', `/api/opportunities/from-enquiry/${enquiry.json.data.id}`, {}, executive)).status, 409);
    assert.equal((await request(port, 'GET', `/api/opportunities/${converted.json.data.id}`, undefined, service)).status, 403);
    assert.equal((await request(port, 'GET', `/api/enquiries/${enquiry.json.data.id}`, undefined, executive)).json.data.status, 'CONVERTED');

    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const category = lists.json.data.product_categories[0].id;
    const unit = lists.json.data.units[0].id;
    const tax = lists.json.data.tax_categories.find((row: { code: string }) => row.code === 'STANDARD').id;
    const product = await request(port, 'POST', '/api/products', { code: `PIPE${stamp}`.slice(0, 20), name: `Pipe Product ${stamp}`, categoryId: category, unitId: unit, taxCategoryId: tax, defaultPrice: '100.00' }, admin);
    assert.equal(product.status, 201, product.json.message);
    ids.products.push(product.json.data.id);
    assert.equal((await request(port, 'POST', '/api/products', { code: 'X', name: 'No', categoryId: category, unitId: unit, taxCategoryId: tax, defaultPrice: '1' }, executive)).status, 403);
    const quotation = await request(port, 'POST', '/api/quotations', { opportunityId: converted.json.data.id, accountId: account.json.data.id, quoteDate: '2026-11-18', lines: [{ productId: product.json.data.id, quantity: '2', rate: '100.00', discountPct: '10' }] }, executive);
    assert.equal(quotation.status, 201, quotation.json.message);
    ids.quotations.push(quotation.json.data.id);
    assert.equal(quotation.json.data.grandTotal, '189.00');
    const submitted = await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/submit`, {}, executive);
    assert.equal(submitted.status, 200);
    assert.equal((await request(port, 'PUT', `/api/quotations/${quotation.json.data.id}`, { opportunityId: converted.json.data.id, accountId: account.json.data.id, quoteDate: '2026-11-18', lines: [{ productId: product.json.data.id, quantity: '1', rate: '100.00' }] }, executive)).status, 409);
    assert.equal((await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/decision`, { action: 'APPROVED' }, executive)).status, 403);
    const approved = await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/decision`, { action: 'APPROVED', remarks: 'Commercial terms are acceptable' }, manager);
    assert.equal(approved.status, 200, approved.json.message);
    assert.equal(approved.json.data.status, 'APPROVED');
    const revision = await request(port, 'POST', `/api/quotations/${quotation.json.data.id}/revise`, {}, executive);
    assert.equal(revision.status, 201, revision.json.message);
    ids.quotations.push(revision.json.data.id);
    assert.equal(revision.json.data.revision, 2);
    assert.equal(revision.json.data.status, 'DRAFT');
    assert.equal((await request(port, 'GET', `/api/quotations/${quotation.json.data.id}`, undefined, executive)).json.data.status, 'APPROVED');
    const pdf = await request(port, 'GET', `/api/quotations/${quotation.json.data.id}/pdf`, undefined, executive);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.raw.subarray(0, 4).toString(), '%PDF');

    const complaintLists = lists.json.data;
    const complaint = await request(port, 'POST', '/api/complaints', {
      accountId: account.json.data.id, categoryId: complaintLists.complaint_categories[0].id, priorityId: complaintLists.complaint_priorities[0].id,
      subject: `Pipe Complaint ${stamp}`, description: 'The delivered item needs inspection.', receivedDate: '2026-11-18', assigneeUserId: userIds.get('SERVICE_EXECUTIVE')
    }, service);
    assert.equal(complaint.status, 201, complaint.json.message);
    ids.complaints.push(complaint.json.data.id);
    assert.match(complaint.json.data.complaintNo, /^TCK-\d{6}$/);
    const salesComplaints = await request(port, 'GET', '/api/complaints', undefined, executive);
    assert.equal(salesComplaints.status, 200);
    assert.equal(salesComplaints.json.data.some((row: { id: string }) => row.id === complaint.json.data.id), true);
    assert.equal((await request(port, 'GET', `/api/complaints/${complaint.json.data.id}`, undefined, executive)).status, 200);
    for (const status of ['IN_PROGRESS', 'RESOLVED']) assert.equal((await request(port, 'PATCH', `/api/complaints/${complaint.json.data.id}/status`, { status, note: 'Inspection completed and the fault was corrected.' }, service)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${complaint.json.data.id}/status`, { status: 'CLOSURE_REQUESTED', note: 'The customer confirmed the repair is complete.' }, service)).status, 200);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${complaint.json.data.id}/status`, { status: 'CLOSED', note: 'Confirmed by administration.' }, service)).status, 403);
    assert.equal((await request(port, 'PATCH', `/api/complaints/${complaint.json.data.id}/status`, { status: 'CLOSED', note: 'Confirmed by administration.' }, admin)).status, 200);
    const report = await request(port, 'GET', '/api/reports/summary', undefined, executive);
    assert.equal(report.status, 200);
    assert.ok(report.json.data.sales);
    const activity = await request(port, 'POST', '/api/activities', { activityTypeId: lists.json.data.activity_types[0].id, accountId: account.json.data.id, subject: `Pipe call ${stamp}`, occurredAt: '2026-11-18T10:00:00.000Z', opportunityId: converted.json.data.id }, executive);
    assert.equal(activity.status, 201, activity.json.message);
    assert.equal((await request(port, 'PATCH', `/api/opportunities/${converted.json.data.id}/stage`, { stageCode: 'WON' }, executive)).status, 400);
    const edited = await request(port, 'PUT', `/api/opportunities/${converted.json.data.id}`, { accountId: account.json.data.id, title: `Updated pipe ${stamp}`, probability: 10, nextActionWaivedReason: 'The current follow-up is already planned' }, executive);
    assert.equal(edited.status, 200, edited.json.message);
    assert.ok(lists.json.data.account_types.length >= 2);
    const lookup = await request(port, 'GET', `/api/complaints/lookups/accounts?q=${encodeURIComponent(account.json.data.accountCode)}`, undefined, service);
    assert.equal(lookup.status, 200);
    assert.equal(lookup.json.data[0].id, account.json.data.id);
    assert.equal((await request(port, 'GET', `/api/complaints/lookups/accounts?q=${encodeURIComponent(account.json.data.accountCode)}`, undefined, executive)).status, 403);
    const task = await request(port, 'POST', '/api/tasks', { accountId: account.json.data.id, title: `Pipe task ${stamp}`, priorityId: lists.json.data.task_priorities[0].id, dueAt: '2026-12-01T10:00:00.000Z' }, executive);
    assert.equal(task.status, 201, task.json.message);
    ids.tasks.push(task.json.data.id);
  } finally {
    server.close();
  }
});
