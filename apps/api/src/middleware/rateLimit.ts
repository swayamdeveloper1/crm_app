import { NextFunction, Request, Response } from 'express';
import config from '../config/environment';
import { TOO_MANY_REQUESTS } from '../constants/httpStatus';

export const AUTH_FAIL_LIMIT = config.rateLimit.authFailMax;
export const AUTH_FAIL_WINDOW_MS = config.rateLimit.authFailWindowMs;
export const GLOBAL_LIMIT = config.rateLimit.globalMax;
export const GLOBAL_WINDOW_MS = config.rateLimit.globalWindowMs;

type Bucket = { count: number; resetAt: number };

export interface RateLimitStore {
  getCount(key: string): Promise<number>;
  increment(key: string, windowMs: number): Promise<number>;
  decrement(key: string): Promise<void>;
}

export type KvLike = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
};

export class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, Bucket>();

  async getCount(key: string): Promise<number> {
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= Date.now()) return 0;
    return bucket.count;
  }

  async increment(key: string, windowMs: number): Promise<number> {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    return bucket.count;
  }

  async decrement(key: string): Promise<void> {
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= Date.now() || bucket.count <= 0) return;
    bucket.count -= 1;
  }

  reset(): void {
    this.buckets.clear();
  }
}

type RateQuery = <T extends { [key: string]: unknown }>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;

export class PostgresRateLimitStore implements RateLimitStore {
  constructor(private queryFn?: RateQuery) {}

  private async db(): Promise<RateQuery> {
    if (this.queryFn) return this.queryFn;
    const database = await import('../config/database');
    return database.query;
  }

  async getCount(key: string): Promise<number> {
    const query = await this.db();
    const result = await query<{ request_count: number }>(
      `SELECT request_count
       FROM rate_limit_counters
       WHERE bucket_key = $1 AND reset_at > CURRENT_TIMESTAMP`,
      [key]
    );
    return result.rows[0]?.request_count ?? 0;
  }

  async increment(key: string, windowMs: number): Promise<number> {
    const query = await this.db();
    const result = await query<{ request_count: number }>(
      `INSERT INTO rate_limit_counters (bucket_key, request_count, reset_at)
       VALUES ($1, 1, CURRENT_TIMESTAMP + ($2::double precision * INTERVAL '1 millisecond'))
       ON CONFLICT (bucket_key) DO UPDATE
       SET request_count = CASE
             WHEN rate_limit_counters.reset_at <= CURRENT_TIMESTAMP THEN 1
             ELSE rate_limit_counters.request_count + 1
           END,
           reset_at = CASE
             WHEN rate_limit_counters.reset_at <= CURRENT_TIMESTAMP
               THEN CURRENT_TIMESTAMP + ($2::double precision * INTERVAL '1 millisecond')
             ELSE rate_limit_counters.reset_at
           END
       RETURNING request_count`,
      [key, windowMs]
    );
    return result.rows[0].request_count;
  }

  async decrement(key: string): Promise<void> {
    const query = await this.db();
    await query(
      `UPDATE rate_limit_counters
       SET request_count = GREATEST(request_count - 1, 0)
       WHERE bucket_key = $1 AND reset_at > CURRENT_TIMESTAMP`,
      [key]
    );
  }
}

export class KvRateLimitStore implements RateLimitStore {
  constructor(private kv: KvLike) {}

  private async read(key: string): Promise<Bucket | null> {
    const raw = await this.kv.get(key);
    if (!raw) return null;
    const bucket = JSON.parse(raw) as Bucket;
    if (bucket.resetAt <= Date.now()) return null;
    return bucket;
  }

  async getCount(key: string): Promise<number> {
    const bucket = await this.read(key);
    return bucket?.count ?? 0;
  }

  async increment(key: string, windowMs: number): Promise<number> {
    const now = Date.now();
    const current = (await this.read(key)) ?? { count: 0, resetAt: now + windowMs };
    current.count += 1;
    const ttl = Math.max(60, Math.ceil((current.resetAt - now) / 1000));
    await this.kv.put(key, JSON.stringify(current), { expirationTtl: ttl });
    return current.count;
  }

  async decrement(key: string): Promise<void> {
    const current = await this.read(key);
    if (!current || current.count <= 0) return;
    current.count -= 1;
    const ttl = Math.max(60, Math.ceil((current.resetAt - Date.now()) / 1000));
    await this.kv.put(key, JSON.stringify(current), { expirationTtl: ttl });
  }
}

const memoryStore = new MemoryRateLimitStore();
let store: RateLimitStore = memoryStore;

export function setRateLimitStore(next: RateLimitStore): void {
  store = next;
}

export function getRateLimitStore(): RateLimitStore {
  return store;
}

export function resetMemoryRateLimitStore(): void {
  memoryStore.reset();
  store = memoryStore;
}

export function clientKey(req: Request): string {
  const forwarded = req.headers['cf-connecting-ip'];
  if (typeof forwarded === 'string' && forwarded) return forwarded;
  return req.ip || 'unknown';
}

function reject(res: Response): void {
  res.status(TOO_MANY_REQUESTS).json({
    success: false,
    message: 'Too many requests. Try again later.'
  });
}

export function globalApiLimiter(req: Request, res: Response, next: NextFunction): void {
  const key = `global:${clientKey(req)}`;
  store.increment(key, GLOBAL_WINDOW_MS)
    .then((count) => {
      if (count > GLOBAL_LIMIT) {
        reject(res);
        return;
      }
      next();
    })
    .catch(next);
}

export function authBudgetLimiter(req: Request, res: Response, next: NextFunction): void {
  const key = `auth:${clientKey(req)}`;
  store.increment(key, AUTH_FAIL_WINDOW_MS)
    .then((count) => {
      if (count > AUTH_FAIL_LIMIT) {
        reject(res);
        return;
      }
      next();
    })
    .catch(next);
}

export function authFailureLimiter(req: Request, res: Response, next: NextFunction): void {
  const key = `auth:${clientKey(req)}`;
  store.increment(key, AUTH_FAIL_WINDOW_MS)
    .then((count) => {
      if (count > AUTH_FAIL_LIMIT) {
        reject(res);
        return;
      }
      res.on('finish', () => {
        if (res.statusCode !== 401) {
          void store.decrement(key);
        }
      });
      next();
    })
    .catch(next);
}
