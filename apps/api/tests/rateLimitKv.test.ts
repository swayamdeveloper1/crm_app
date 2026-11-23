import assert from 'node:assert/strict';
import test from 'node:test';
import { KvRateLimitStore, MemoryRateLimitStore, type KvLike } from '../src/middleware/rateLimit';

test('memory counter resets after its window', async () => {
  const store = new MemoryRateLimitStore();
  assert.equal(await store.increment('auth:window', 40), 1);
  assert.equal(await store.getCount('auth:window'), 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(await store.getCount('auth:window'), 0);
  assert.equal(await store.increment('auth:window', 40), 1);
});

test('sequential KV increments keep an accurate count', async () => {
  const values = new Map<string, string>();
  const kv: KvLike = {
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, value); }
  };
  const store = new KvRateLimitStore(kv);
  assert.equal(await store.increment('auth:one', 60_000), 1);
  assert.equal(await store.increment('auth:one', 60_000), 2);
  await store.decrement('auth:one');
  assert.equal(await store.getCount('auth:one'), 1);
});

test('overlapping KV increments can lose a count', async () => {
  let stored: string | null = null;
  const kv: KvLike = {
    async get() {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return stored;
    },
    async put(_key, value) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      stored = value;
    }
  };
  const store = new KvRateLimitStore(kv);
  const [first, second] = await Promise.all([
    store.increment('auth:race', 60_000),
    store.increment('auth:race', 60_000)
  ]);
  assert.equal(first, 1);
  assert.equal(second, 1);
  assert.equal(await store.getCount('auth:race'), 1);
});
