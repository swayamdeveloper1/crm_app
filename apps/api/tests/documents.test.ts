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

const ids = { accounts: [] as string[], complaints: [] as string[], documents: [] as string[] };

async function clear(sql: string, values: string[]) {
  if (values.length) await pool.query(sql, [values]);
}

test.after(async () => {
  await clear('DELETE FROM documents WHERE id = ANY($1::uuid[])', ids.documents);
  await clear('DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaint_sla_notices WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaint_events WHERE complaint_id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM complaints WHERE id = ANY($1::uuid[])', ids.complaints);
  await clear('DELETE FROM accounts WHERE id = ANY($1::uuid[])', ids.accounts);
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any };

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

function request(port: number, method: string, urlPath: string, body?: unknown, token?: string, extra?: Record<string, string>) {
  return new Promise<{ status: number; json: Json }>((resolve, reject) => {
    const payload = body === undefined ? '' : Buffer.isBuffer(body) ? body : JSON.stringify(body);
    const headers: Record<string, string | number> = { 'Content-Length': Buffer.byteLength(payload) };
    if (Buffer.isBuffer(body)) headers['Content-Type'] = 'application/octet-stream';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    Object.assign(headers, extra);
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

const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('word/document.xml')]);
const xlsx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('xl/workbook.xml')]);

test('document metadata uses mock storage and parent scope', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
  assert.equal((await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0].name, 'crm_accept_phase1');
  resetMemoryRateLimitStore();
  const accounts = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.dev-credentials.json'), 'utf8')) as { accounts: Login[] }).accounts;
  const server = http.createServer(app);
  const port = await listen(server);
  const stamp = Date.now();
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
    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const categoryId = lists.json.data.complaint_categories[0].id as string;
    const priority = await pool.query<{ id: string }>("SELECT id FROM complaint_priorities WHERE code = 'NORMAL'");
    const account = await request(port, 'POST', '/api/accounts', { legalName: `Doc Test ${stamp}`, displayName: `Doc Test ${stamp}` }, executive);
    assert.equal(account.status, 201, account.json.message);
    ids.accounts.push(account.json.data.id);
    const outside = await request(port, 'POST', '/api/accounts', { legalName: `Doc Outside ${stamp}`, displayName: `Doc Outside ${stamp}` }, admin);
    assert.equal(outside.status, 201, outside.json.message);
    ids.accounts.push(outside.json.data.id);

    const upload = (token: string, parentType: string, parentId: string, filename: string, mime: string, bytes: Buffer) => request(
      port, 'POST', '/api/documents', bytes, token,
      { 'x-parent-type': parentType, 'x-parent-id': parentId, 'x-document-filename': encodeURIComponent(filename), 'x-document-mime': mime }
    );

    const created = await upload(executive, 'ACCOUNT', account.json.data.id, `note ${stamp}.pdf`, 'application/pdf', pdf);
    assert.equal(created.status, 201, created.json.message);
    ids.documents.push(created.json.data.id);
    assert.equal(created.json.data.storageProvider, 'MOCK');
    assert.equal(created.json.data.storageStatus, 'MOCK_NOT_PERSISTED');
    assert.equal(created.json.data.storageKey, null);
    assert.equal(created.json.data.downloadable, false);
    assert.match(created.json.data.documentNo, /^DOC-/);

    for (const sample of [
      ['photo.jpg', 'image/jpeg', jpeg],
      ['photo.jpeg', 'image/jpeg', jpeg],
      ['image.png', 'image/png', png],
      ['letter.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx],
      ['sheet.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsx]
    ] as const) {
      const saved = await upload(executive, 'ACCOUNT', account.json.data.id, sample[0], sample[1], sample[2]);
      assert.equal(saved.status, 201, saved.json.message);
      ids.documents.push(saved.json.data.id);
    }

    const listed = await request(port, 'GET', `/api/documents?parentType=ACCOUNT&parentId=${account.json.data.id}&page=1&pageSize=20`, undefined, executive);
    assert.equal(listed.status, 200);
    assert.equal(listed.json.data.length, 6);
    const detail = await request(port, 'GET', `/api/documents/${created.json.data.id}`, undefined, executive);
    assert.equal(detail.status, 200);
    assert.equal(detail.json.data.originalFilename, `note ${stamp}.pdf`);
    const download = await request(port, 'GET', `/api/documents/${created.json.data.id}/download`, undefined, executive);
    assert.equal(download.status, 409);
    assert.match(download.json.message ?? '', /cannot be downloaded/);

    assert.equal((await upload(executive, 'ACCOUNT', outside.json.data.id, 'hidden.pdf', 'application/pdf', pdf)).status, 404);
    assert.equal((await request(port, 'GET', `/api/documents/${crypto.randomUUID()}`, undefined, executive)).status, 404);
    assert.equal((await upload(service, 'ACCOUNT', account.json.data.id, 'service.pdf', 'application/pdf', pdf)).status, 403);
    assert.equal((await upload(executive, 'ACCOUNT', account.json.data.id, '../secret.pdf', 'application/pdf', pdf)).status, 400);
    assert.equal((await upload(executive, 'ACCOUNT', account.json.data.id, 'empty.pdf', 'application/pdf', Buffer.alloc(0))).status, 400);
    assert.equal((await upload(executive, 'ACCOUNT', account.json.data.id, 'wrong.pdf', 'image/jpeg', pdf)).status, 400);
    assert.equal((await upload(executive, 'ACCOUNT', account.json.data.id, 'program.exe', 'application/octet-stream', pdf)).status, 400);
    assert.equal((await upload(executive, 'ACCOUNT', account.json.data.id, 'renamed.pdf', 'application/pdf', png)).status, 400);
    const oversized = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc((20 * 1024 * 1024) - 4)]);
    assert.equal((await upload(executive, 'ACCOUNT', account.json.data.id, 'big.pdf', 'application/pdf', oversized)).status, 413);

    const managerList = await request(port, 'GET', `/api/documents?parentType=ACCOUNT&parentId=${account.json.data.id}`, undefined, manager);
    assert.equal(managerList.status, 200);
    assert.equal((await request(port, 'GET', `/api/documents?parentType=ACCOUNT&parentId=${outside.json.data.id}`, undefined, manager)).status, 404);

    const complaint = await request(port, 'POST', '/api/complaints', {
      accountId: account.json.data.id, categoryId, priorityId: priority.rows[0].id, subject: `Doc ${stamp}`, description: 'A complaint used to check linked document access.', receivedDate: '2026-11-18'
    }, service);
    assert.equal(complaint.status, 201, complaint.json.message);
    ids.complaints.push(complaint.json.data.id);
    const linked = await request(port, 'GET', `/api/documents?parentType=ACCOUNT&parentId=${account.json.data.id}`, undefined, service);
    assert.equal(linked.status, 200);
    const complaintFile = await upload(service, 'COMPLAINT', complaint.json.data.id, 'visit.png', 'image/png', png);
    assert.equal(complaintFile.status, 201, complaintFile.json.message);
    ids.documents.push(complaintFile.json.data.id);
    assert.equal((await request(port, 'GET', `/api/documents/${complaintFile.json.data.id}/download`, undefined, executive)).status, 409);
    assert.equal((await request(port, 'DELETE', `/api/documents/${complaintFile.json.data.id}`, undefined, executive)).status, 403);

    assert.equal((await request(port, 'PATCH', `/api/accounts/${account.json.data.id}/deactivate`, {}, admin)).status, 200);
    assert.equal((await upload(executive, 'ACCOUNT', account.json.data.id, 'later.pdf', 'application/pdf', pdf)).status, 409);

    const removed = await request(port, 'DELETE', `/api/documents/${created.json.data.id}`, undefined, executive);
    assert.equal(removed.status, 200, removed.json.message);
    assert.equal((await request(port, 'GET', `/api/documents/${created.json.data.id}`, undefined, executive)).status, 404);
    const audit = await pool.query(`SELECT action FROM audit_logs WHERE entity_id = $1 AND action IN ('document.uploaded', 'document.deleted') ORDER BY action`, [created.json.data.id]);
    assert.deepEqual(audit.rows.map((row) => row.action), ['document.deleted', 'document.uploaded']);
    const metadata = await pool.query<{ metadata: { fileSize?: number } }>(`SELECT metadata FROM audit_logs WHERE entity_id = $1 AND action = 'document.uploaded'`, [created.json.data.id]);
    assert.equal(metadata.rows[0].metadata.fileSize, pdf.length);
    assert.equal(JSON.stringify(metadata.rows[0].metadata).includes('%PDF'), false);
  } finally {
    server.close();
  }
});
