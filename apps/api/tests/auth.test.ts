import assert from 'node:assert';
import test from 'node:test';
import { generateToken } from '../src/services/tokenService';

test('JWT token generation', () => {
  const token = generateToken({ id: '11111111-1111-4111-8111-111111111111', email: 'test@example.com', roles: ['ADMIN'], tv: 0 });
  assert.strictEqual(typeof token, 'string');
  assert.ok(token.length > 20);
});
