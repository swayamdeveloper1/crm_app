import { IncomingMessage, ServerResponse } from 'node:http';
import { isOriginAllowed } from '../../api/src/config/cors';
import type { R2BucketLike } from '../../api/src/modules/documents/documentStorage';
type HyperdriveBinding = { connectionString: string };

export interface WorkerEnv {
  HYPERDRIVE?: HyperdriveBinding;
  DOCUMENTS_BUCKET?: R2BucketLike;
  NODE_ENV?: string;
  CLIENT_URL?: string;
  JWT_SECRET?: string;
  JWT_EXPIRES_IN?: string;
}

const workerEnvKeys = ['NODE_ENV', 'CLIENT_URL', 'JWT_SECRET', 'JWT_EXPIRES_IN'] as const;

export function applyWorkerEnv(env: WorkerEnv): void {
  for (const key of workerEnvKeys) {
    const value = env[key];
    if (typeof value === 'string' && value) process.env[key] = value;
  }
  if (env.HYPERDRIVE?.connectionString) {
    process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
    process.env.PG_MAX_POOL = '1';
    process.env.RUNTIME = 'worker';
  }
}

type ExpressApp = (req: IncomingMessage, res: ServerResponse) => void;

let appPromise: Promise<ExpressApp> | null = null;

function getApp(): Promise<ExpressApp> {
  if (!appPromise) {
    appPromise = Promise.all([
      import('../../api/src/app'),
      import('../../api/src/middleware/rateLimit')
    ]).then(([appModule, rateLimit]) => {
      rateLimit.setRateLimitStore(new rateLimit.PostgresRateLimitStore());
      return appModule.default as ExpressApp;
    });
  }
  return appPromise;
}

function headerEntries(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

async function handleRequest(app: ExpressApp, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const body = request.method === 'GET' || request.method === 'HEAD'
    ? Buffer.alloc(0)
    : Buffer.from(await request.arrayBuffer());
  const req = new IncomingMessage({
    remoteAddress: request.headers.get('cf-connecting-ip') || '127.0.0.1'
  } as unknown as IncomingMessage['socket']);
  req.method = request.method;
  req.url = `${url.pathname}${url.search}`;
  req.headers = headerEntries(request.headers);
  req.httpVersion = '1.1';
  req.httpVersionMajor = 1;
  req.httpVersionMinor = 1;
  let bodySent = false;
  Object.defineProperty(req, 'readable', {
    configurable: true,
    get: () => !bodySent
  });
  req._read = () => {
    if (bodySent) return;
    bodySent = true;
    req.push(body);
    req.push(null);
  };

  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  res._write = (chunk: unknown, _encoding: BufferEncoding, callback: (error?: Error | null) => void) => {
    if (chunk) {
      chunks.push(
        Buffer.isBuffer(chunk)
          ? chunk
          : chunk instanceof Uint8Array
            ? Buffer.from(chunk)
            : Buffer.from(String(chunk))
      );
    }
    callback();
  };
  const done = new Promise<Response>((resolve, reject) => {
    res.on('finish', () => {
      const headers = new Headers();
      for (const [key, value] of Object.entries(res.getHeaders())) {
        if (Array.isArray(value)) {
          value.forEach((item) => headers.append(key, String(item)));
        } else if (value !== undefined) {
          headers.set(key, String(value));
        }
      }
      resolve(new Response(chunks.length ? Buffer.concat(chunks) : null, {
        status: res.statusCode || 200,
        headers
      }));
    });
    res.on('error', reject);
  });

  app(req, res);
  return done;
}

let schemaReady = false;

export async function ensureWorkerDocumentMigrations(): Promise<void> {
  if (schemaReady) return;
  const { query } = await import('../../api/src/config/database');
  const existing = await query<{ id: string }>(
    `SELECT id FROM schema_migrations WHERE id IN ('029_documents_product_parent.sql', '030_documents_storage.sql', '031_product_interest_catalogue_link.sql')`
  ).catch(() => ({ rows: [] as Array<{ id: string }> }));
  const seen = new Set(existing.rows.map((row) => row.id));
  if (
    seen.has('029_documents_product_parent.sql')
    && seen.has('030_documents_storage.sql')
    && seen.has('031_product_interest_catalogue_link.sql')
  ) {
    schemaReady = true;
    return;
  }
  await query('BEGIN');
  try {
    if (!seen.has('029_documents_product_parent.sql')) {
      await query(`ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_parent_type`);
      await query(`
        ALTER TABLE documents ADD CONSTRAINT documents_parent_type CHECK (
          parent_type IN ('ACCOUNT', 'CONTACT', 'PROJECT', 'OPPORTUNITY', 'QUOTATION', 'COMPLAINT', 'PRODUCT')
        )
      `);
      await query(`INSERT INTO schema_migrations (id) VALUES ('029_documents_product_parent.sql') ON CONFLICT DO NOTHING`);
    }
    if (!seen.has('030_documents_storage.sql')) {
      await query(`ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_extension`);
      await query(`
        ALTER TABLE documents ADD CONSTRAINT documents_extension CHECK (
          file_extension IN ('pdf', 'jpg', 'jpeg', 'png', 'webp', 'docx', 'xlsx')
        )
      `);
      await query(`ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_mock_only`);
      await query(`ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_storage_check`);
      await query(`
        ALTER TABLE documents ADD CONSTRAINT documents_storage_check CHECK (
          (storage_provider = 'MOCK' AND storage_status = 'MOCK_NOT_PERSISTED' AND storage_key IS NULL)
          OR (storage_provider IN ('R2', 'LOCAL', 'DATABASE') AND storage_status = 'STORED' AND storage_key IS NOT NULL AND length(btrim(storage_key)) > 0)
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS document_contents (
          document_id UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
          content BYTEA NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await query(`INSERT INTO schema_migrations (id) VALUES ('030_documents_storage.sql') ON CONFLICT DO NOTHING`);
    }
    if (!seen.has('031_product_interest_catalogue_link.sql')) {
      await query(`
        ALTER TABLE product_interests
          ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products(id) ON DELETE RESTRICT
      `);
      await query(`
        CREATE INDEX IF NOT EXISTS product_interests_product_id_idx
          ON product_interests (product_id)
      `);
      await query(`INSERT INTO schema_migrations (id) VALUES ('031_product_interest_catalogue_link.sql') ON CONFLICT DO NOTHING`);
    }
    await query('COMMIT');
    schemaReady = true;
  } catch (error) {
    await query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

const worker = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    applyWorkerEnv(env);
    try {
      const app = await getApp();
      const { withRequestDb } = await import('../../api/src/config/database');
      const { withDocumentBucket } = await import('../../api/src/modules/documents/documentStorage');
      return await withRequestDb(async () => {
        await ensureWorkerDocumentMigrations();
        return withDocumentBucket(env.DOCUMENTS_BUCKET, () => handleRequest(app, request));
      });
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Worker request failed');
      const origin = request.headers.get('origin') || undefined;
      const headers = new Headers({ 'content-type': 'application/json' });
      if (origin && isOriginAllowed(origin)) {
        headers.set('access-control-allow-origin', origin);
        headers.set('access-control-allow-credentials', 'true');
        headers.set('vary', 'Origin');
      }
      return new Response(JSON.stringify({ success: false, message: 'Internal server error' }), {
        status: 500,
        headers
      });
    }
  },
  async scheduled(_event: unknown, env: WorkerEnv): Promise<void> {
    applyWorkerEnv(env);
    await getApp();
    const { withRequestDb } = await import('../../api/src/config/database');
    const { dispatchDueReminders } = await import('../../api/src/modules/pipeline/pipeline.service');
    await withRequestDb(() => dispatchDueReminders());
  }
};

export default worker;
