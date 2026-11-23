import assert from 'node:assert/strict';
import test from 'node:test';
import { validateProductPayload } from '@packages/validation';

const stored = {
  categoryId: '42518332-5e06-4194-a93f-2a4b576e67ca',
  unitId: '42b486a0-485c-41ce-a657-1607b7d67fea',
  taxCategoryId: '095ab8a6-38dc-4f0e-bc7c-ff4fa8f09d44',
  defaultPrice: '180.00',
  isActive: true
};

test('a stored hyphenated product code remains valid when only the description changes', () => {
  const result = validateProductPayload({
    ...stored,
    code: 'DEMO-CABLE',
    name: 'DEMO DC cable set',
    description: 'DEMO catalogue item (phase 1 check)'
  });
  assert.equal(result.isValid, true);
  assert.equal(result.value?.code, 'DEMO-CABLE');
  assert.equal(result.value?.unitId, stored.unitId);
  assert.equal(result.value?.taxCategoryId, stored.taxCategoryId);
  assert.equal(result.value?.defaultPrice, '180.00');
  assert.equal(result.value?.isActive, true);
});

test('a product code with a space is rejected', () => {
  const result = validateProductPayload({ ...stored, code: 'DEMO CABLE', name: 'DEMO DC cable set' });
  assert.equal(result.isValid, false);
  assert.equal(result.errors.code, 'Enter a code using letters, numbers, hyphens, and underscores');
});
