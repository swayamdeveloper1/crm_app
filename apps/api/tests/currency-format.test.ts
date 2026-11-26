import assert from 'node:assert/strict';
import test from 'node:test';
import { formatCurrency, formatMoney } from '../../../packages/shared/src/currency';

test('Indian currency uses the rupee symbol and Indian grouping', () => {
  assert.equal(formatCurrency(5000), '₹5,000.00');
  assert.equal(formatMoney('INR', 50000), '₹50,000.00');
  assert.equal(formatMoney('INR', 100000), '₹1,00,000.00');
  assert.equal(formatMoney('INR', 500000), '₹5,00,000.00');
  assert.equal(formatMoney('INR', 2500000), '₹25,00,000.00');
  assert.equal(formatMoney('INR', 10000000), '₹1,00,00,000.00');
  assert.equal(formatMoney('INR', '7350000'), '₹73,50,000.00');
});

test('a missing currency and the legacy AED organization label display the same rupee amount', () => {
  assert.equal(formatMoney(null, 7350000), '₹73,50,000.00');
  assert.equal(formatMoney('AED', 7350000), '₹73,50,000.00');
});

test('a currency other than the legacy default keeps its own code', () => {
  const formatted = formatMoney('USD', 1250);
  assert.equal(formatted.includes('USD') || formatted.includes('$'), true);
  assert.equal(formatted.includes('₹'), false);
});
