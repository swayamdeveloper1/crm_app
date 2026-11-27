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
import { checkDocumentFile } from '../src/modules/documents/documents.files';

const ids = { products: [] as string[], documents: [] as string[] };

test.after(async () => {
  if (ids.documents.length) {
    await pool.query('DELETE FROM documents WHERE id = ANY($1::uuid[])', [ids.documents]);
  }
  if (ids.products.length) {
    await pool.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [ids.products]);
  }
  await pool.end();
});

type Login = { email: string; password: string; role: string };
type Json = { success?: boolean; message?: string; data?: any };

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

function request(port: number, method: string, urlPath: string, body?: unknown, token?: string, extra?: Record<string, string>) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer; json: Json }>((resolve, reject) => {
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
        const buf = Buffer.concat(chunks);
        const ct = String(res.headers['content-type'] || '');
        const json = ct.includes('application/json') && buf.length ? JSON.parse(buf.toString('utf8')) : {};
        resolve({ status: res.statusCode || 0, headers: res.headers, body: buf, json });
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
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);

test('checkDocumentFile validates WEBP, JPG, PNG, PDF magic bytes and rejects spoofs', () => {
  assert.equal(checkDocumentFile('hero.webp', 'image/webp', webp).extension, 'webp');
  assert.equal(checkDocumentFile('photo.jpg', 'image/jpg', jpeg).mimeType, 'image/jpeg');
  assert.equal(checkDocumentFile('spec.pdf', 'application/pdf', pdf).extension, 'pdf');
  assert.throws(() => checkDocumentFile('fake.webp', 'image/webp', png), /content does not match/);
  assert.throws(() => checkDocumentFile('bad.gif', 'image/gif', Buffer.from('GIF89a')), /PDF, JPG, JPEG, PNG, WEBP/);
});

test('product attachments upload, list on /products, download, edit, and remove safely', { skip: fs.existsSync(path.resolve(__dirname, '../.dev-credentials.json')) ? false : 'local development credentials are not present' }, async () => {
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
    const lists = await request(port, 'GET', '/api/masters/lists', undefined, admin);
    const categoryId = lists.json.data.product_categories[0].id as string;
    const unitId = lists.json.data.units[0].id as string;
    const taxCategoryId = lists.json.data.tax_categories[0].id as string;

    // 1. Product without attachments
    const emptyProd = await request(port, 'POST', '/api/products', {
      code: `ATT0-${stamp}`.slice(0, 20),
      name: `No Attachment ${stamp}`,
      categoryId,
      unitId,
      taxCategoryId,
      defaultPrice: '100.00',
      description: 'Plain product',
      isActive: true
    }, admin);
    assert.equal(emptyProd.status, 201, emptyProd.json.message);
    ids.products.push(emptyProd.json.data.id);

    // 2. Product with multiple images (JPG, PNG, WEBP) + PDF
    const prod = await request(port, 'POST', '/api/products', {
      code: `ATT1-${stamp}`.slice(0, 20),
      name: `Attached Product ${stamp}`,
      categoryId,
      unitId,
      taxCategoryId,
      defaultPrice: '250.00',
      description: 'With images and PDF',
      isActive: true
    }, admin);
    assert.equal(prod.status, 201, prod.json.message);
    const productId = prod.json.data.id as string;
    ids.products.push(productId);

    const uploadFile = (filename: string, mime: string, bytes: Buffer) => request(
      port, 'POST', '/api/documents', bytes, admin,
      { 'x-parent-type': 'PRODUCT', 'x-parent-id': productId, 'x-document-filename': encodeURIComponent(filename), 'x-document-mime': mime }
    );

    const jpgDoc = await uploadFile('front-view.jpg', 'image/jpeg', jpeg);
    const pngDoc = await uploadFile('diagram.png', 'image/png', png);
    const webpDoc = await uploadFile('gallery.webp', 'image/webp', webp);
    const pdfDoc = await uploadFile('datasheet.pdf', 'application/pdf', pdf);
    for (const res of [jpgDoc, pngDoc, webpDoc, pdfDoc]) {
      assert.equal(res.status, 201, res.json.message);
      assert.equal(res.json.data.storageStatus, 'STORED');
      assert.equal(res.json.data.downloadable, true);
      ids.documents.push(res.json.data.id);
    }

    // 3. List products includes attachments dynamically
    const listed = await request(port, 'GET', `/api/products?q=${encodeURIComponent(`Attached Product ${stamp}`)}`, undefined, admin);
    assert.equal(listed.status, 200);
    const row = listed.json.data.find((item: { id: string }) => item.id === productId);
    assert.ok(row);
    assert.equal(row.attachments.length, 4);
    assert.deepEqual(row.attachments.map((a: { originalFilename: string }) => a.originalFilename), [
      'front-view.jpg', 'diagram.png', 'gallery.webp', 'datasheet.pdf'
    ]);

    // 4. Download / preview inline returns actual bytes & requires auth
    assert.equal((await request(port, 'GET', `/api/documents/${webpDoc.json.data.id}/download`)).status, 401);
    const dlImg = await request(port, 'GET', `/api/documents/${webpDoc.json.data.id}/download?inline=1`, undefined, admin);
    assert.equal(dlImg.status, 200);
    assert.equal(dlImg.headers['content-type'], 'image/webp');
    assert.equal(Buffer.compare(dlImg.body, webp), 0);

    const dlPdf = await request(port, 'GET', `/api/documents/${pdfDoc.json.data.id}/download`, undefined, admin);
    assert.equal(dlPdf.status, 200);
    assert.equal(dlPdf.headers['content-type'], 'application/pdf');
    assert.match(String(dlPdf.headers['content-disposition']), /attachment/);
    assert.equal(Buffer.compare(dlPdf.body, pdf), 0);

    // 5. Edit product without touching attachments preserves all 4
    const updated = await request(port, 'PATCH', `/api/products/${productId}`, {
      code: `ATT1-${stamp}`.slice(0, 20),
      name: `Attached Product Edited ${stamp}`,
      categoryId,
      unitId,
      taxCategoryId,
      defaultPrice: '275.00',
      description: 'Updated description',
      isActive: true
    }, admin);
    assert.equal(updated.status, 200, updated.json.message);

    // 6. Remove one attachment while retaining the others
    const deleted = await request(port, 'DELETE', `/api/documents/${pngDoc.json.data.id}`, undefined, admin);
    assert.equal(deleted.status, 200);
    const afterDelete = await request(port, 'GET', `/api/products?q=${encodeURIComponent(`Attached Product Edited ${stamp}`)}`, undefined, admin);
    const editedRow = afterDelete.json.data.find((item: { id: string }) => item.id === productId);
    assert.equal(editedRow.attachments.length, 3);
    assert.equal((await request(port, 'GET', `/api/documents/${pngDoc.json.data.id}/download`, undefined, admin)).status, 404);

    // 7. Atomic multipart product creation rolls back product if an attachment fails validation
    const boundary = `----AtomBoundary${stamp}`;
    const badMultipart = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="code"\r\n\r\nFAIL-${stamp}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nBad Attachment Product\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="categoryId"\r\n\r\n${categoryId}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="unitId"\r\n\r\n${unitId}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="taxCategoryId"\r\n\r\n${taxCategoryId}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="defaultPrice"\r\n\r\n150.00\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="spoof.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`)
    ]);
    const failedAtom = await request(port, 'POST', '/api/products', badMultipart, admin, {
      'Content-Type': `multipart/form-data; boundary=${boundary}`
    });
    assert.equal(failedAtom.status, 400);
    const checkMissing = await pool.query(`SELECT id FROM products WHERE code = $1`, [`FAIL-${stamp}`.toUpperCase()]);
    assert.equal(checkMissing.rowCount, 0);

    // 8. Atomic multipart product creation succeeds with valid attachment
    const goodBoundary = `----GoodBoundary${stamp}`;
    const goodMultipart = Buffer.concat([
      Buffer.from(`--${goodBoundary}\r\nContent-Disposition: form-data; name="code"\r\n\r\nATOM-${stamp}\r\n`),
      Buffer.from(`--${goodBoundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nAtomic Product ${stamp}\r\n`),
      Buffer.from(`--${goodBoundary}\r\nContent-Disposition: form-data; name="categoryId"\r\n\r\n${categoryId}\r\n`),
      Buffer.from(`--${goodBoundary}\r\nContent-Disposition: form-data; name="unitId"\r\n\r\n${unitId}\r\n`),
      Buffer.from(`--${goodBoundary}\r\nContent-Disposition: form-data; name="taxCategoryId"\r\n\r\n${taxCategoryId}\r\n`),
      Buffer.from(`--${goodBoundary}\r\nContent-Disposition: form-data; name="defaultPrice"\r\n\r\n199.00\r\n`),
      Buffer.from(`--${goodBoundary}\r\nContent-Disposition: form-data; name="files"; filename="atomic.webp"\r\nContent-Type: image/webp\r\n\r\n`),
      webp,
      Buffer.from(`\r\n--${goodBoundary}--\r\n`)
    ]);
    const okAtom = await request(port, 'POST', '/api/products', goodMultipart, admin, {
      'Content-Type': `multipart/form-data; boundary=${goodBoundary}`
    });
    assert.equal(okAtom.status, 201, okAtom.json.message);
    ids.products.push(okAtom.json.data.id);
    const atomListed = await request(port, 'GET', `/api/products?q=${encodeURIComponent(`Atomic Product ${stamp}`)}`, undefined, admin);
    const atomRow = atomListed.json.data.find((item: { id: string }) => item.id === okAtom.json.data.id);
    assert.equal(atomRow.attachments.length, 1);
    ids.documents.push(atomRow.attachments[0].id);
  } finally {
    server.close();
  }
});
