import assert from 'node:assert/strict';
import test from 'node:test';
import { dashWhere } from '../src/modules/dashboard/dashboard.filters';

test('dashWhere keeps ALL scope open until team or employee filters apply', () => {
  const params: unknown[] = [];
  const open = dashWhere('ALL', { id: 'user-1', teamId: 'team-1' }, params, 'o', { teamId: null, employeeId: null });
  assert.equal(open, 'TRUE');
  assert.equal(params.length, 0);

  const byTeam = dashWhere('ALL', { id: 'user-1', teamId: 'team-1' }, params, 'o', { teamId: 'team-9', employeeId: null });
  assert.match(byTeam, /o\.team_id = \$1/);
  assert.deepEqual(params, ['team-9']);
});

test('dashWhere for OWN scope still binds the actor and can narrow to an employee', () => {
  const params: unknown[] = [];
  const own = dashWhere('OWN', { id: 'user-1', teamId: null }, params, 'e', { teamId: null, employeeId: null });
  assert.match(own, /e\.owner_user_id = \$1/);
  assert.deepEqual(params, ['user-1']);

  const narrowed: unknown[] = [];
  const filtered = dashWhere('TEAM', { id: 'mgr-1', teamId: 'team-1' }, narrowed, 'k', { teamId: null, employeeId: 'exec-2' });
  assert.match(filtered, /k\.owner_user_id = \$/);
  assert.match(filtered, /assignee_user_id/);
  assert.ok(narrowed.includes('exec-2'));
});

test('dashWhere applies salesExecutiveId, serviceExecutiveId, and accountId cleanly per entity', () => {
  const oppParams: unknown[] = [];
  const oppWhere = dashWhere('ALL', { id: 'admin-1', teamId: null }, oppParams, 'o', {
    teamId: null,
    employeeId: null,
    salesExecutiveId: 'sales-1',
    serviceExecutiveId: 'svc-1',
    accountId: 'acc-1'
  });
  assert.match(oppWhere, /o\.account_id = \$/);
  assert.match(oppWhere, /o\.owner_user_id = \$/);
  assert.equal(oppParams.includes('svc-1'), false);

  const compParams: unknown[] = [];
  const compWhere = dashWhere('ALL', { id: 'admin-1', teamId: null }, compParams, 'c', {
    teamId: null,
    employeeId: null,
    salesExecutiveId: 'sales-1',
    serviceExecutiveId: 'svc-1',
    accountId: 'acc-1'
  });
  assert.match(compWhere, /c\.account_id = \$/);
  assert.match(compWhere, /c\.assignee_user_id = \$/);
  assert.equal(compParams.includes('sales-1'), false);

  const taskParams: unknown[] = [];
  const taskWhere = dashWhere('ALL', { id: 'admin-1', teamId: null }, taskParams, 'k', {
    teamId: null,
    employeeId: null,
    salesExecutiveId: 'sales-1',
    serviceExecutiveId: 'svc-1'
  });
  assert.match(taskWhere, /k\.assignee_user_id = \$\d+ AND k\.complaint_id IS NULL/);
  assert.match(taskWhere, /k\.assignee_user_id = \$\d+ AND k\.complaint_id IS NOT NULL/);
});
