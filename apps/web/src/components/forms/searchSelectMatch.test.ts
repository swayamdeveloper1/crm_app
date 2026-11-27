import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { matchesSearchOption } from './searchSelectMatch.ts';

describe('matchesSearchOption', () => {
  const option = {
    id: '11111111-1111-1111-1111-111111111111',
    label: 'Aravalli Bridgeworks',
    hint: 'ACC-000039',
    meta: 'Infrastructure'
  };

  it('matches partial name case-insensitively', () => {
    assert.equal(matchesSearchOption(option, 'aravalli'), true);
    assert.equal(matchesSearchOption(option, 'BRIDGE'), true);
  });

  it('matches unique account codes', () => {
    assert.equal(matchesSearchOption(option, 'ACC-000039'), true);
    assert.equal(matchesSearchOption(option, '000039'), true);
  });

  it('matches secondary meta and rejects unrelated terms', () => {
    assert.equal(matchesSearchOption(option, 'infra'), true);
    assert.equal(matchesSearchOption(option, 'nowhere'), false);
  });
});
