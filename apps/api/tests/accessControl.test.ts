import assert from 'node:assert/strict';
import test from 'node:test';
import { bestScope, canAccessRecord } from '../src/modules/access/accessControl';

const actor = { id: 'user-1', teamId: 'team-1' };

test('best scope prefers the broadest grant', () => {
  const scope = bestScope([
    { code: 'teams.view', scope: 'OWN' },
    { code: 'teams.view', scope: 'TEAM' },
    { code: 'users.read', scope: 'NONE' }
  ], 'teams.view');
  assert.equal(scope, 'TEAM');
});

test('none and missing permissions do not grant access', () => {
  assert.equal(bestScope([{ code: 'users.read', scope: 'NONE' }], 'users.read'), 'NONE');
  assert.equal(bestScope([], 'users.read'), null);
  assert.equal(canAccessRecord('NONE', actor, { ownerUserId: actor.id }), false);
});

test('record scopes match owner, assignee, link, and team', () => {
  assert.equal(canAccessRecord('ALL', actor, {}), true);
  assert.equal(canAccessRecord('OWN', actor, { ownerUserId: actor.id }), true);
  assert.equal(canAccessRecord('OWN', actor, { ownerUserId: 'other' }), false);
  assert.equal(canAccessRecord('ASSIGNED', actor, { assignedUserId: actor.id }), true);
  assert.equal(canAccessRecord('LINKED', actor, { linkedUserIds: [actor.id] }), true);
  assert.equal(canAccessRecord('TEAM', actor, { teamId: 'team-1' }), true);
  assert.equal(canAccessRecord('TEAM', actor, { ownerTeamId: 'team-1' }), true);
  assert.equal(canAccessRecord('TEAM', actor, { teamId: 'team-2' }), false);
});
