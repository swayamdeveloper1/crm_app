import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import type { R2BucketLike } from '../src/modules/documents/documentStorage';
import type { WorkerEnv } from '../../worker/src/index';

const TEST_JWT_SECRET = 'worker-documents-test-jwt-secret-32chars!';
process.env.RUNTIME = 'worker';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.DATABASE_URL = 'postgresql://mock:mock@127.0.0.1:5432/mock';
process.env.CLIENT_URL = 'https://crm-app-f28.pages.dev';

let app: typeof import('../src/app').default;
let envConfig: typeof import('../src/config/environment').default;
let setWorkerDbConnector: typeof import('../src/config/database').setWorkerDbConnector;
let withRequestDb: typeof import('../src/config/database').withRequestDb;
let PostgresRateLimitStore: typeof import('../src/middleware/rateLimit').PostgresRateLimitStore;
let setRateLimitStore: typeof import('../src/middleware/rateLimit').setRateLimitStore;
let withDocumentBucket: typeof import('../src/modules/documents/documentStorage').withDocumentBucket;
let applyWorkerEnv: typeof import('../../worker/src/index').applyWorkerEnv;
let ensureWorkerDocumentMigrations: typeof import('../../worker/src/index').ensureWorkerDocumentMigrations;

test.before(async () => {
  const [appMod, envMod, dbMod, rlMod, storageMod, workerMod] = await Promise.all([
    import('../src/app'),
    import('../src/config/environment'),
    import('../src/config/database'),
    import('../src/middleware/rateLimit'),
    import('../src/modules/documents/documentStorage'),
    import('../../worker/src/index')
  ]);
  app = appMod.default;
  envConfig = envMod.default;
  setWorkerDbConnector = dbMod.setWorkerDbConnector;
  withRequestDb = dbMod.withRequestDb;
  PostgresRateLimitStore = rlMod.PostgresRateLimitStore;
  setRateLimitStore = rlMod.setRateLimitStore;
  withDocumentBucket = storageMod.withDocumentBucket;
  applyWorkerEnv = workerMod.applyWorkerEnv;
  ensureWorkerDocumentMigrations = workerMod.ensureWorkerDocumentMigrations;
});

type StoredDoc = {
  id: string;
  document_no: string;
  parent_type: string;
  parent_id: string;
  original_filename: string;
  normalized_filename: string;
  file_extension: string;
  mime_type: string;
  file_size: number;
  storage_provider: string;
  storage_status: string;
  storage_key: string | null;
  uploaded_by: string;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
};

type StoredProduct = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category_id: string;
  unit_id: string;
  tax_category_id: string;
  default_price: string;
  is_active: boolean;
  created_by: string;
  updated_by: string;
};

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const CATEGORY_ID = '22222222-2222-4222-8222-222222222222';
const UNIT_ID = '33333333-3333-4333-8333-333333333333';
const TAX_ID = '44444444-4444-4444-8444-444444444444';

function createMockDb() {
  const migrations = new Set<string>(['001_init.sql']);
  const rateLimits = new Map<string, number>();
  let committedProducts = new Map<string, StoredProduct>();
  let committedDocs = new Map<string, StoredDoc>();
  let committedContents = new Map<string, Buffer>();
  let docSeq = 0;

  let txSnapshot: {
    products: Map<string, StoredProduct>;
    docs: Map<string, StoredDoc>;
    contents: Map<string, Buffer>;
    migrations: Set<string>;
  } | null = null;

  const state = () => (txSnapshot ? txSnapshot : { products: committedProducts, docs: committedDocs, contents: committedContents, migrations });

  const sqlLog: string[] = [];

  const connector = async () => ({
    async query<T extends Record<string, unknown>>(text: string, params: unknown[] = []) {
      const normalized = text.replace(/\s+/g, ' ').trim();
      sqlLog.push(normalized);

      if (normalized === 'BEGIN') {
        txSnapshot = {
          products: new Map(committedProducts),
          docs: new Map(committedDocs),
          contents: new Map(committedContents),
          migrations: new Set(migrations)
        };
        return { rows: [] as T[], rowCount: 0 } as never;
      }
      if (normalized === 'COMMIT') {
        if (txSnapshot) {
          committedProducts = txSnapshot.products;
          committedDocs = txSnapshot.docs;
          committedContents = txSnapshot.contents;
          migrations.clear();
          txSnapshot.migrations.forEach((m) => migrations.add(m));
          txSnapshot = null;
        }
        return { rows: [] as T[], rowCount: 0 } as never;
      }
      if (normalized === 'ROLLBACK') {
        txSnapshot = null;
        return { rows: [] as T[], rowCount: 0 } as never;
      }

      if (normalized.startsWith('SELECT id FROM schema_migrations')) {
        const rows = ['029_documents_product_parent.sql', '030_documents_storage.sql']
          .filter((id) => state().migrations.has(id))
          .map((id) => ({ id }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }
      if (normalized.startsWith('ALTER TABLE documents') || normalized.startsWith('CREATE TABLE IF NOT EXISTS document_contents')) {
        return { rows: [] as T[], rowCount: 0 } as never;
      }
      if (normalized.includes("INSERT INTO schema_migrations (id) VALUES ('029_documents_product_parent.sql')")) {
        state().migrations.add('029_documents_product_parent.sql');
        return { rows: [] as T[], rowCount: 1 } as never;
      }
      if (normalized.includes("INSERT INTO schema_migrations (id) VALUES ('030_documents_storage.sql')")) {
        state().migrations.add('030_documents_storage.sql');
        return { rows: [] as T[], rowCount: 1 } as never;
      }

      if (normalized.startsWith('INSERT INTO rate_limit_counters')) {
        const key = String(params[0]);
        const next = (rateLimits.get(key) ?? 0) + 1;
        rateLimits.set(key, next);
        return { rows: [{ request_count: next }] as unknown as T[], rowCount: 1 } as never;
      }
      if (normalized.startsWith('SELECT request_count FROM rate_limit_counters')) {
        return { rows: [{ request_count: rateLimits.get(String(params[0])) ?? 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (normalized.startsWith('UPDATE rate_limit_counters')) {
        return { rows: [] as T[], rowCount: 1 } as never;
      }

      if (normalized.includes('FROM users u') && normalized.includes('WHERE u.id = $1')) {
        if (params[0] !== ACTOR_ID) return { rows: [] as T[], rowCount: 0 } as never;
        return {
          rows: [{
            id: ACTOR_ID,
            email: 'admin@swayam.test',
            name: 'Test Admin',
            login_name: 'admin',
            is_active: true,
            team_id: null,
            manager_user_id: null,
            token_version: 1,
            password_hash: 'hash',
            roles: ['SYSTEM_ADMIN']
          }] as unknown as T[],
          rowCount: 1
        } as never;
      }

      if (normalized.includes('SELECT p.code, rp.scope') && normalized.includes('FROM user_roles ur')) {
        return {
          rows: [
            { code: 'products.read', scope: 'ALL' },
            { code: 'products.write', scope: 'ALL' }
          ] as unknown as T[],
          rowCount: 2
        } as never;
      }

      if (normalized.startsWith('INSERT INTO audit_logs')) {
        return { rows: [] as T[], rowCount: 1 } as never;
      }

      if (normalized.startsWith('INSERT INTO products')) {
        const code = String(params[0]);
        for (const p of state().products.values()) {
          if (p.code === code) {
            const dup = new Error('duplicate key value violates unique constraint') as Error & { code?: string };
            dup.code = '23505';
            throw dup;
          }
        }
        const id = crypto.randomUUID();
        state().products.set(id, {
          id,
          code,
          name: String(params[1]),
          description: params[2] == null ? null : String(params[2]),
          category_id: String(params[3]),
          unit_id: String(params[4]),
          tax_category_id: String(params[5]),
          default_price: String(params[6]),
          is_active: Boolean(params[7]),
          created_by: String(params[8]),
          updated_by: String(params[8])
        });
        return { rows: [{ id }] as unknown as T[], rowCount: 1 } as never;
      }

      if (normalized.startsWith('SELECT id, is_active FROM products WHERE id = $1')) {
        const p = state().products.get(String(params[0]));
        return { rows: (p ? [{ id: p.id, is_active: p.is_active }] : []) as unknown as T[], rowCount: p ? 1 : 0 } as never;
      }

      if (normalized.startsWith('SELECT COUNT(*)::int AS total FROM products')) {
        return { rows: [{ total: state().products.size }] as unknown as T[], rowCount: 1 } as never;
      }

      if (normalized.includes('FROM products p JOIN units u')) {
        const rows = Array.from(state().products.values()).map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          description: p.description,
          default_price: p.default_price,
          is_active: p.is_active,
          category_id: p.category_id,
          unit_id: p.unit_id,
          tax_category_id: p.tax_category_id,
          unit_label: 'Nos',
          tax_rate: '18.00'
        }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (normalized.startsWith('SELECT currency_code FROM organization_profile')) {
        return { rows: [{ currency_code: 'INR' }] as unknown as T[], rowCount: 1 } as never;
      }

      if (normalized.startsWith('INSERT INTO documents')) {
        const id = String(params[0]);
        docSeq += 1;
        const now = new Date();
        state().docs.set(id, {
          id,
          document_no: `DOC-${String(docSeq).padStart(6, '0')}`,
          parent_type: String(params[1]),
          parent_id: String(params[2]),
          original_filename: String(params[3]),
          normalized_filename: String(params[4]),
          file_extension: String(params[5]),
          mime_type: String(params[6]),
          file_size: Number(params[7]),
          storage_provider: String(params[8]),
          storage_status: String(params[9]),
          storage_key: params[10] == null ? null : String(params[10]),
          uploaded_by: String(params[11]),
          created_at: now,
          updated_at: now,
          deleted_at: null
        });
        return { rows: [] as T[], rowCount: 1 } as never;
      }

      if (normalized.startsWith('INSERT INTO document_contents')) {
        state().contents.set(String(params[0]), Buffer.from(params[1] as Buffer));
        return { rows: [] as T[], rowCount: 1 } as never;
      }

      if (normalized.startsWith('SELECT content FROM document_contents WHERE document_id = $1')) {
        const bytes = state().contents.get(String(params[0]));
        return { rows: (bytes ? [{ content: bytes }] : []) as unknown as T[], rowCount: bytes ? 1 : 0 } as never;
      }

      if (normalized.startsWith('DELETE FROM document_contents WHERE document_id = $1')) {
        state().contents.delete(String(params[0]));
        return { rows: [] as T[], rowCount: 1 } as never;
      }

      if (normalized.includes('FROM documents') && normalized.includes("parent_type = 'PRODUCT'")) {
        const productIds = new Set((params[0] as string[]) ?? []);
        const rows = Array.from(state().docs.values()).filter(
          (d) => d.parent_type === 'PRODUCT' && productIds.has(d.parent_id) && d.deleted_at === null
        );
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (normalized.includes('FROM documents d JOIN users u') && normalized.includes('WHERE d.id = $1 AND d.deleted_at IS NULL')) {
        const d = state().docs.get(String(params[0]));
        if (!d || d.deleted_at !== null) return { rows: [] as T[], rowCount: 0 } as never;
        return { rows: [{ ...d, uploader_name: 'Test Admin' }] as unknown as T[], rowCount: 1 } as never;
      }

      if (normalized.includes('FROM documents d JOIN users u') && normalized.includes('WHERE d.id = $1')) {
        const d = state().docs.get(String(params[0]));
        if (!d) return { rows: [] as T[], rowCount: 0 } as never;
        return { rows: [{ ...d, uploader_name: 'Test Admin' }] as unknown as T[], rowCount: 1 } as never;
      }

      if (normalized.startsWith('UPDATE documents SET deleted_at = CURRENT_TIMESTAMP')) {
        const d = state().docs.get(String(params[0]));
        if (d && d.deleted_at === null) d.deleted_at = new Date();
        return { rows: [] as T[], rowCount: d ? 1 : 0 } as never;
      }

      throw new Error(`Unhandled SQL in mock Worker DB: ${normalized}`);
    },
    release: () => undefined,
    end: async () => undefined
  });

  return {
    connector,
    sqlLog,
    getProducts: () => Array.from(committedProducts.values()),
    getDocs: () => Array.from(committedDocs.values()),
    getMigrations: () => migrations
  };
}

function createMockR2Bucket(): R2BucketLike & { keys: () => string[] } {
  const objects = new Map<string, { bytes: Buffer; contentType?: string }>();
  return {
    async put(key, value, options) {
      objects.set(key, {
        bytes: Buffer.from(value instanceof ArrayBuffer ? new Uint8Array(value) : value),
        contentType: options?.httpMetadata?.contentType
      });
    },
    async get(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        async arrayBuffer() {
          const copy = new Uint8Array(entry.bytes.length);
          copy.set(entry.bytes);
          return copy.buffer;
        }
      };
    },
    async delete(key) {
      objects.delete(key);
    },
    keys: () => Array.from(objects.keys())
  };
}

async function startWorkerHost(env: WorkerEnv): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  applyWorkerEnv(env);
  setRateLimitStore(new PostgresRateLimitStore());
  const server = http.createServer((req, res) => {
    void withRequestDb(async () => {
      await ensureWorkerDocumentMigrations();
      await withDocumentBucket(env.DOCUMENTS_BUCKET, () => new Promise<void>((resolve) => {
        res.on('finish', () => resolve());
        res.on('close', () => resolve());
        app(req, res);
      }));
    }).catch(() => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end('Internal server error');
      }
    });
  });
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
  };
}

const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  0x18, 0x00, 0x00, 0x00, 0x30, 0x01, 0x00, 0x9d
]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

function authToken(): string {
  return jwt.sign(
    { id: ACTOR_ID, email: 'admin@swayam.test', roles: ['SYSTEM_ADMIN'], tv: 1 },
    envConfig.jwt.secret,
    { expiresIn: '1h' }
  );
}

function buildProductForm(fields: Record<string, string>, files: Array<{ name: string; filename: string; contentType: string; bytes: Buffer }>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const f of files) {
    const copy = new Uint8Array(f.bytes.length);
    copy.set(f.bytes);
    form.append(f.name, new Blob([copy], { type: f.contentType }), f.filename);
  }
  return form;
}

test('Worker applies document migrations, creates product atomically with DATABASE storage, and streams binary downloads', async () => {
  const db = createMockDb();
  setWorkerDbConnector(db.connector);
  const env: WorkerEnv = {
    HYPERDRIVE: { connectionString: 'postgresql://mock:mock@127.0.0.1:5432/mock' },
    CLIENT_URL: 'https://crm-app-f28.pages.dev',
    JWT_SECRET: TEST_JWT_SECRET
  };
  const host = await startWorkerHost(env);
  const token = authToken();

  try {
    const form = buildProductForm(
      {
        code: 'PRD-WRK-01',
        name: 'Worker Cable',
        description: 'Shielded cable',
        categoryId: CATEGORY_ID,
        unitId: UNIT_ID,
        taxCategoryId: TAX_ID,
        defaultPrice: '450.00',
        isActive: 'true'
      },
      [
        { name: 'files', filename: 'photo.webp', contentType: 'image/webp', bytes: WEBP_BYTES },
        { name: 'files', filename: 'datasheet.pdf', contentType: 'application/pdf', bytes: PDF_BYTES }
      ]
    );

    const createRes = await fetch(`${host.baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: 'https://crm-app-f28.pages.dev'
      },
      body: form
    });
    const createdJson = await createRes.json() as { success: boolean; data: { id: string } };
    assert.equal(createRes.status, 201);
    assert.equal(createdJson.success, true);
    assert.equal(createRes.headers.get('access-control-allow-origin'), 'https://crm-app-f28.pages.dev');
    assert.ok(db.getMigrations().has('029_documents_product_parent.sql'));
    assert.ok(db.getMigrations().has('030_documents_storage.sql'));
    assert.equal(db.getProducts().length, 1);
    assert.equal(db.getDocs().length, 2);
    assert.ok(db.getDocs().every((d) => d.storage_provider === 'DATABASE' && d.storage_status === 'STORED'));

    // Second request must reuse schemaReady without re-running schema_migrations lookup
    const sqlCountBeforeList = db.sqlLog.length;
    const listRes = await fetch(`${host.baseUrl}/api/products`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json() as {
      data: Array<{ id: string; attachments: Array<{ id: string; fileExtension: string; url: string | null; downloadable: boolean }> }>;
    };
    const product = listJson.data[0];
    assert.equal(product.attachments.length, 2);
    assert.equal(product.attachments[0].fileExtension, 'webp');
    assert.equal(product.attachments[0].downloadable, true);
    assert.ok(product.attachments[0].url?.startsWith('/documents/'));
    assert.equal(
      db.sqlLog.slice(sqlCountBeforeList).some((s) => s.startsWith('SELECT id FROM schema_migrations')),
      false
    );

    // Download binary WebP and assert exact byte equality + inline headers
    const downloadRes = await fetch(`${host.baseUrl}/api${product.attachments[0].url}?inline=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.headers.get('content-type'), 'image/webp');
    assert.equal(downloadRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(downloadRes.headers.get('content-disposition') ?? '', /^inline;/);
    const downloadedBytes = Buffer.from(await downloadRes.arrayBuffer());
    assert.deepEqual(downloadedBytes, WEBP_BYTES);

    // Invalid file in POST /api/products must fail cleanly before leaving partial product rows
    const badForm = buildProductForm(
      {
        code: 'PRD-WRK-02',
        name: 'Broken Upload',
        categoryId: CATEGORY_ID,
        unitId: UNIT_ID,
        taxCategoryId: TAX_ID,
        defaultPrice: '100.00',
        isActive: 'true'
      },
      [{ name: 'files', filename: 'script.exe', contentType: 'application/octet-stream', bytes: Buffer.from('MZbad') }]
    );
    const badRes = await fetch(`${host.baseUrl}/api/products`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: badForm
    });
    assert.equal(badRes.status, 400);
    assert.equal(db.getProducts().length, 1);

    // Duplicate product code returns 409 Conflict instead of generic 500
    const dupForm = buildProductForm(
      {
        code: 'PRD-WRK-01',
        name: 'Duplicate Code',
        categoryId: CATEGORY_ID,
        unitId: UNIT_ID,
        taxCategoryId: TAX_ID,
        defaultPrice: '200.00',
        isActive: 'true'
      },
      []
    );
    const dupRes = await fetch(`${host.baseUrl}/api/products`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: dupForm
    });
    assert.equal(dupRes.status, 409);
  } finally {
    await host.close();
    setWorkerDbConnector(null);
  }
});

test('Worker uses R2BucketLike when DOCUMENTS_BUCKET is bound and handles multipart + raw uploads and delete cleanup', async () => {
  const db = createMockDb();
  const bucket = createMockR2Bucket();
  setWorkerDbConnector(db.connector);
  const env: WorkerEnv = {
    HYPERDRIVE: { connectionString: 'postgresql://mock:mock@127.0.0.1:5432/mock' },
    DOCUMENTS_BUCKET: bucket,
    CLIENT_URL: 'https://crm-app-f28.pages.dev',
    JWT_SECRET: TEST_JWT_SECRET
  };
  const host = await startWorkerHost(env);
  const token = authToken();

  try {
    const createRes = await fetch(`${host.baseUrl}/api/products`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'PRD-R2-01',
        name: 'R2 Product',
        categoryId: CATEGORY_ID,
        unitId: UNIT_ID,
        taxCategoryId: TAX_ID,
        defaultPrice: '999.00',
        isActive: true
      })
    });
    assert.equal(createRes.status, 201);
    const { data: created } = await createRes.json() as { data: { id: string } };

    // Upload multipart attachment via POST /api/documents
    const docForm = new FormData();
    docForm.append('parentType', 'PRODUCT');
    docForm.append('parentId', created.id);
    const pngCopy = new Uint8Array(PNG_BYTES.length);
    pngCopy.set(PNG_BYTES);
    docForm.append('file', new Blob([pngCopy], { type: 'image/png' }), 'spec image.png');

    const upRes = await fetch(`${host.baseUrl}/api/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: docForm
    });
    assert.equal(upRes.status, 201);
    const upJson = await upRes.json() as {
      data: { id: string; storageProvider: string; storageStatus: string; downloadable: boolean; url: string };
    };
    assert.equal(upJson.data.storageProvider, 'R2');
    assert.equal(upJson.data.storageStatus, 'STORED');
    assert.equal(upJson.data.downloadable, true);
    assert.equal(bucket.keys().length, 1);

    // Download binary from R2
    const dlRes = await fetch(`${host.baseUrl}/api${upJson.data.url}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(dlRes.status, 200);
    assert.deepEqual(Buffer.from(await dlRes.arrayBuffer()), PNG_BYTES);

    // Upload raw octet-stream with encoded filename header
    const rawRes = await fetch(`${host.baseUrl}/api/documents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'X-Parent-Type': 'PRODUCT',
        'X-Parent-Id': created.id,
        'X-Document-Filename': encodeURIComponent('manual.pdf'),
        'X-Document-Mime': 'application/pdf'
      },
      body: new Uint8Array(PDF_BYTES)
    });
    assert.equal(rawRes.status, 201);
    assert.equal(bucket.keys().length, 2);

    // Delete first document and verify R2 cleanup
    const delRes = await fetch(`${host.baseUrl}/api/documents/${upJson.data.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(delRes.status, 200);
    assert.equal(bucket.keys().length, 1);
  } finally {
    await host.close();
    setWorkerDbConnector(null);
  }
});
