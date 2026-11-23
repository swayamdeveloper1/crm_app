import app from './app';
import config from './config/environment';
import { testConnection } from './config/database';
import { PostgresRateLimitStore, setRateLimitStore } from './middleware/rateLimit';
import logger from './utils/logger';

async function connectWithRetry(): Promise<void> {
  const attempts = process.env.RUN_MIGRATIONS === 'true' ? 30 : 1;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await testConnection();
      return;
    } catch (err: unknown) {
      lastError = err;
      if (attempt === attempts) break;
      logger.info(`Database is not ready (attempt ${attempt}/${attempts}). Retrying...`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw lastError;
}

export async function startServer(): Promise<void> {
  logger.info('Connecting to PostgreSQL database...');
  await connectWithRetry();
  if (process.env.RUN_MIGRATIONS === 'true') {
    const { runMigrations } = await import('./db/migrate');
    const applied = await runMigrations();
    logger.info(applied.length ? `Migrations applied: ${applied.join(', ')}` : 'No pending migrations');
    const { bootstrapAdmin } = await import('./db/bootstrapAdmin');
    await bootstrapAdmin();
  }
  setRateLimitStore(new PostgresRateLimitStore());
  logger.info(`Connected to PostgreSQL in [${config.env}] mode`);

  const { dispatchDueReminders } = await import('./modules/pipeline/pipeline.service');
  const runReminders = () => {
    dispatchDueReminders().catch((err: unknown) => logger.error('Reminder run failed', err instanceof Error ? err.message : 'unknown'));
  };
  runReminders();
  const reminderTimer = setInterval(runReminders, 60_000);
  reminderTimer.unref();

  app.listen(config.port, () => {
    logger.info(`API server running on port ${config.port}`);
    logger.info(`Health endpoint: http://localhost:${config.port}/api/health`);
  });
}

if (require.main === module) {
  startServer().catch((err: unknown) => {
    logger.error('Failed to start server', err instanceof Error ? err.message : 'unknown');
    process.exit(1);
  });
}
