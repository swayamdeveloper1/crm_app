import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import './dbGuard';
import { PostgresRateLimitStore } from '../src/middleware/rateLimit';
import config from '../src/config/environment';

function localPool(): Pool {
  const url = new URL(config.db.connectionString);
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '5433' || url.pathname !== '/crm_accept_phase1') {
    throw new Error('Refusing to use a database that is not local crm_accept_phase1');
  }
  return new Pool({ connectionString: url.href, max: 8 });
}

test('concurrent database increments do not lose a count', async () => {
  const pool = localPool();
  const store = new PostgresRateLimitStore((text, params = []) => pool.query(text, params));
  const key = `test:concurrent:${Date.now()}`;
  try {
    const counts = await Promise.all(Array.from({ length: 8 }, () => store.increment(key, 60_000)));
    assert.deepEqual([...counts].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(await store.getCount(key), 8);
    await store.decrement(key);
    assert.equal(await store.getCount(key), 7);
  } finally {
    await pool.query('DELETE FROM rate_limit_counters WHERE bucket_key = $1', [key]);
    await pool.end();
  }
});
