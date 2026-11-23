import { createServer, Server } from 'node:http';
type HyperdriveBinding = { connectionString: string };

export interface WorkerEnv {
  HYPERDRIVE?: HyperdriveBinding;
}

type FetchHandler = {
  fetch: (request: Request, env: WorkerEnv, ctx: unknown) => Promise<Response> | Response;
};

let handler: FetchHandler | null = null;
let server: Server | null = null;

async function getHandler(env: WorkerEnv): Promise<FetchHandler> {
  if (env.HYPERDRIVE?.connectionString) {
    process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
    process.env.PG_MAX_POOL = '1';
    process.env.RUNTIME = 'worker';
  }

  if (!handler) {
    const [{ default: app }, rateLimit, cloudflareNode] = await Promise.all([
      import('../../api/src/app'),
      import('../../api/src/middleware/rateLimit'),
      import('cloudflare:node')
    ]);
    rateLimit.setRateLimitStore(new rateLimit.PostgresRateLimitStore());
    server = createServer(app);
    server.listen(8787);
    handler = cloudflareNode.httpServerHandler(server);
  }

  return handler;
}

const worker = {
  async fetch(request: Request, env: WorkerEnv, ctx: unknown): Promise<Response> {
    const active = await getHandler(env);
    return active.fetch(request, env, ctx);
  },
  async scheduled(_event: unknown, env: WorkerEnv): Promise<void> {
    await getHandler(env);
    const { dispatchDueReminders } = await import('../../api/src/modules/pipeline/pipeline.service');
    await dispatchDueReminders();
  }
};

export default worker;
