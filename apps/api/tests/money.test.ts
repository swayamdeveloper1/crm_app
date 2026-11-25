import assert from 'node:assert/strict';
import test from 'node:test';
import { quoteLineAmounts, sumQuoteLines } from '../src/utils/money';

test('quantity times rate rounds half up when binary floats fall short', () => {
  assert.equal(quoteLineAmounts('0.03', '33.50', '0', '0').subtotal, '1.01');
  assert.equal(quoteLineAmounts('0.01', '14.50', '0', '0').subtotal, '0.15');
});

test('a two-unit line at 10 percent discount and 5 percent tax stays 189.00', () => {
  const line = quoteLineAmounts('2', '100.00', '10', '5');
  assert.equal(line.subtotal, '200.00');
  assert.equal(line.discount, '20.00');
  assert.equal(line.tax, '9.00');
  assert.equal(line.total, '189.00');
});

test('quotation totals add integer cents across lines', () => {
  const line = quoteLineAmounts('3', '0.10', '0', '5');
  const totals = sumQuoteLines(Array.from({ length: 30 }, () => line));
  assert.equal(line.subtotal, '0.30');
  assert.equal(line.tax, '0.02');
  assert.equal(totals.subtotal, '9.00');
  assert.equal(totals.tax, '0.60');
  assert.equal(totals.total, '9.60');
});

test('header totals use the corrected line cents', () => {
  const corrected = quoteLineAmounts('0.03', '33.50', '0', '5');
  assert.equal(corrected.subtotal, '1.01');
  assert.equal(corrected.tax, '0.05');
  assert.equal(corrected.total, '1.06');
  const totals = sumQuoteLines([corrected, quoteLineAmounts('2', '100.00', '10', '5')]);
  assert.equal(totals.subtotal, '201.01');
  assert.equal(totals.discount, '20.00');
  assert.equal(totals.tax, '9.05');
  assert.equal(totals.total, '190.06');
});
