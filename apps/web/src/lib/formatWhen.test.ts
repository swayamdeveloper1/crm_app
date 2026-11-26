import assert from 'node:assert/strict';
import test from 'node:test';
import { formatWhen } from './formatWhen.ts';

test('formatWhen keeps empty and invalid values blank', () => {
  assert.equal(formatWhen(''), '—');
  assert.equal(formatWhen(null), '—');
  assert.equal(formatWhen('not-a-date'), '—');
});

test('formatWhen formats a real timestamp', () => {
  const label = formatWhen('2026-03-15T10:30:00.000Z');
  assert.notEqual(label, '—');
  assert.match(label, /2026/);
});
