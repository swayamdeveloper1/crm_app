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
  const req = new IncomingMessage(undefined as unknown as IncomingMessage['socket']);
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
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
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

const worker = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    applyWorkerEnv(env);
    try {
      const app = await getApp();
      const { withRequestDb } = await import('../../api/src/config/database');
      const { withDocumentBucket } = await import('../../api/src/modules/documents/documentStorage');
      return await withRequestDb(() => withDocumentBucket(env.DOCUMENTS_BUCKET, () => handleRequest(app, request)));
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
