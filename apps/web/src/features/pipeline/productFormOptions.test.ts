import assert from 'node:assert/strict';
import test from 'node:test';
import { optionIdAfterOptionsLoad } from './productFormOptions.ts';

const day = 'd5bb1a2d-c6d0-4d11-b778-95f6caa214c5';
const each = '42b486a0-485c-41ce-a657-1607b7d67fea';
const zero = 'c7c3ab58-04ad-4812-9239-c3faecb23d96';
const standard = '095ab8a6-38dc-4f0e-bc7c-ff4fa8f09d44';

test('options arriving later keep the stored unit and tax on an edit', () => {
  assert.equal(optionIdAfterOptionsLoad(true, each, day), each);
  assert.equal(optionIdAfterOptionsLoad(true, '', day), '');
});

test('unit and tax lists that resolve after the edit form opens keep the stored values', async () => {
  let unitId = each;
  let taxCategoryId = standard;
  unitId = optionIdAfterOptionsLoad(true, unitId, undefined);
  taxCategoryId = optionIdAfterOptionsLoad(true, taxCategoryId, undefined);
  const lists = await new Promise<{ units: Array<{ id: string }>; tax_categories: Array<{ id: string }> }>((resolve) => {
    setTimeout(() => resolve({
      units: [{ id: day }, { id: each }],
      tax_categories: [{ id: zero }, { id: standard }]
    }), 0);
  });
  unitId = optionIdAfterOptionsLoad(true, unitId, lists.units[0]?.id);
  taxCategoryId = optionIdAfterOptionsLoad(true, taxCategoryId, lists.tax_categories[0]?.id);
  assert.equal(unitId, each);
  assert.equal(taxCategoryId, standard);
});

test('a new product can take the first option once the lists load', () => {
  assert.equal(optionIdAfterOptionsLoad(false, '', day), day);
  assert.equal(optionIdAfterOptionsLoad(false, each, day), each);
});
