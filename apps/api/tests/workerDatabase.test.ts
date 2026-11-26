import assert from 'node:assert/strict';
import test from 'node:test';
import { getClient, query, setWorkerDbConnector, withRequestDb } from '../src/config/database';

test('each Worker request opens and closes its own database client', async () => {
  const previous = process.env.RUNTIME;
  process.env.RUNTIME = 'worker';
  const events: string[] = [];
  let nextId = 0;
  setWorkerDbConnector(async () => {
    const id = `client-${++nextId}`;
    return {
      query: async () => {
        events.push(`${id}:query`);
        return { rows: [{ id }], rowCount: 1, command: 'SELECT', oid: 0, fields: [] } as never;
      },
      release: () => {
        events.push(`${id}:release`);
      },
      end: async () => {
        events.push(`${id}:end`);
      }
    };
  });

  try {
    const first = await withRequestDb(() => query<{ id: string }>('select 1'));
    await withRequestDb(async () => {
      const client = await getClient();
      client.release();
    });
    const second = await withRequestDb(() => query<{ id: string }>('select 1'));

    assert.equal(first.rows[0].id, 'client-1');
    assert.equal(second.rows[0].id, 'client-3');
    assert.deepEqual(events, [
      'client-1:query',
      'client-1:end',
      'client-2:release',
      'client-2:end',
      'client-3:query',
      'client-3:end'
    ]);
    await assert.rejects(() => query('select 1'), /Database client is missing for this Worker request/);
  } finally {
    setWorkerDbConnector(null);
    if (previous === undefined) delete process.env.RUNTIME;
    else process.env.RUNTIME = previous;
  }
});
