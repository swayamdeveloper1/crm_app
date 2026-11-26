import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAccountPayload } from '../../../packages/validation/src/account.schema';

test('associated contacts reuse the contact rules and collapse an exact repeat', () => {
  const parsed = validateAccountPayload({
    legalName: 'ABC Technologies',
    displayName: 'ABC Technologies',
    contacts: [
      { fullName: 'Rahul Sharma', designation: 'Director', email: 'rahul@abc.example', mobile: '9811111111', buyingRole: 'DECISION_MAKER', isPrimary: true },
      { fullName: 'Priya Patel', designation: 'Manager', email: 'priya@abc.example', buyingRole: 'INFLUENCER' },
      { fullName: 'Amit Shah', designation: 'Engineer', email: 'amit@abc.example' },
      { fullName: 'Amit Shah', designation: 'Engineer', email: 'amit@abc.example' }
    ]
  });
  assert.equal(parsed.isValid, true);
  assert.equal(parsed.value?.contacts?.length, 3);
  assert.equal(parsed.value?.contacts?.filter((contact) => contact.isPrimary).length, 1);
  assert.equal(parsed.value?.contacts?.every((contact) => contact.accountId === ''), true);
});

test('two primary contacts and a shared email with different people stay separate decisions', () => {
  const twoPrimary = validateAccountPayload({
    legalName: 'ABC Technologies',
    displayName: 'ABC Technologies',
    contacts: [
      { fullName: 'Rahul Sharma', isPrimary: true },
      { fullName: 'Priya Patel', isPrimary: true }
    ]
  });
  assert.equal(twoPrimary.isValid, false);
  assert.equal(twoPrimary.errors.contacts, 'Choose one primary contact');

  const sharedEmail = validateAccountPayload({
    legalName: 'ABC Technologies',
    displayName: 'ABC Technologies',
    contacts: [
      { fullName: 'Rahul Sharma', email: 'shared@abc.example' },
      { fullName: 'Priya Patel', email: 'shared@abc.example' }
    ]
  });
  assert.equal(sharedEmail.isValid, true);
  assert.equal(sharedEmail.value?.contacts?.length, 2);
});

test('an account update payload without contacts leaves contact creation unset', () => {
  const parsed = validateAccountPayload({ legalName: 'ABC Technologies', displayName: 'ABC Technologies' });
  assert.equal(parsed.isValid, true);
  assert.equal(parsed.value?.contacts, undefined);
});
