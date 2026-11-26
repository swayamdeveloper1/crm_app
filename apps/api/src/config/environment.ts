import dotenv from 'dotenv';
import path from 'path';

const moduleDir = typeof __dirname === 'string' ? __dirname : '';
if (moduleDir) {
  dotenv.config({ path: path.resolve(moduleDir, '../../.env') });
  dotenv.config({ path: path.resolve(moduleDir, '../../../../.env') });
}

const env = process.env.NODE_ENV || 'development';
const isProduction = env === 'production';

function required(name: string, fallback: string): string {
  const value = process.env[name] || (isProduction ? '' : fallback);
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

const config = {
  env,
  isProduction,
  port: parseInt(process.env.PORT || '', 10) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  runtime: process.env.RUNTIME || 'node',
  jwt: {
    secret: required('JWT_SECRET', 'dev_only_change_me'),
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  },
  db: {
    connectionString: required(
      'DATABASE_URL',
      'postgresql://postgres:postgres@localhost:5432/crm_dev'
    ),
    maxPool: parseInt(process.env.PG_MAX_POOL || '', 10) || (process.env.RUNTIME === 'worker' ? 1 : 20),
    idleTimeoutMillis: parseInt(process.env.PG_IDLE_TIMEOUT || '', 10) || 30000,
    connectionTimeoutMillis: parseInt(process.env.PG_CONNECTION_TIMEOUT || '', 10) || 5000
  },
  rateLimit: {
    globalMax: parseInt(process.env.RATE_LIMIT_GLOBAL_MAX || '', 10) || 300,
    globalWindowMs: parseInt(process.env.RATE_LIMIT_GLOBAL_WINDOW_MS || '', 10) || 60_000,
    authFailMax: parseInt(process.env.RATE_LIMIT_AUTH_MAX || '', 10) || 5,
    authFailWindowMs: parseInt(process.env.RATE_LIMIT_AUTH_WINDOW_MS || '', 10) || 15 * 60 * 1000
  }
};

export default config;
