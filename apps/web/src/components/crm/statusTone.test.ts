import assert from 'node:assert/strict';
import test from 'node:test';
import { statusLabel, statusTone } from './statusTone.ts';

test('status tones stay consistent for shared CRM statuses', () => {
  assert.equal(statusTone('WON'), 'b-ok');
  assert.equal(statusTone('INACTIVE'), 'b-grey');
  assert.equal(statusTone('LOST'), 'b-bad');
  assert.equal(statusTone('IN_PROGRESS'), 'b-warn');
  assert.equal(statusTone('CUSTOM'), 'b-info');
});

test('status labels stay readable without changing the stored code', () => {
  assert.equal(statusLabel('NOT_QUALIFIED'), 'Not Qualified');
  assert.equal(statusLabel('IN_PROGRESS'), 'In Progress');
});
