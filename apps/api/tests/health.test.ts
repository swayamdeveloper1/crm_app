import assert from 'node:assert';
import test from 'node:test';
import config from '../src/config/environment';

test('server port is configured', () => {
  assert.ok(config.port > 0);
});
