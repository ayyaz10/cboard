import test from 'node:test';
import assert from 'node:assert/strict';
import { getCreditProgress } from './creditProgress.js';

const progress = overrides => getCreditProgress({ status: 'active', paidAmount: 12_000, remainingAmount: 28_000, totalAmount: 40_000, completedPayments: 3, totalPayments: 10, remainingPayments: 7, ...overrides });

test('credit progress uses the existing paid and repayable amounts for percentage', () => {
  assert.equal(progress().percent, 30);
  assert.equal(progress().label, '30% complete');
});

test('credit progress preserves completed and remaining installment counts', () => {
  assert.deepEqual([progress().completedPayments, progress().totalPayments, progress().remainingPayments], [3, 10, 7]);
});

test('settled plans show full completion and no remaining balance', () => {
  assert.deepEqual(progress({ status: 'settled_early' }), { available: true, percent: 100, label: 'Completed', completedPayments: 3, totalPayments: 10, remainingPayments: 0, remainingAmount: 0 });
});

test('zero paid plans show zero progress without inventing payments', () => {
  assert.equal(progress({ paidAmount: 0, remainingAmount: 40_000 }).percent, 0);
  assert.equal(progress({ paidAmount: 0, remainingAmount: 40_000 }).remainingPayments, 7);
});

test('unknown amount totals safely disable the progress display', () => {
  assert.deepEqual(progress({ totalAmount: 0 }), { available: false, label: 'Progress unavailable' });
  assert.deepEqual(progress({ status: 'cancelled' }), { available: false, label: 'Cancelled' });
});

test('progress calculation does not alter finance totals', () => {
  const balances = { paidAmount: 12_000, remainingAmount: 28_000, totalAmount: 40_000 };
  const before = { ...balances };
  progress(balances);
  assert.deepEqual(balances, before);
});
test('unknown installment counts retain safe amount progress', () => {
  const result = progress({ completedPayments: 0, totalPayments: 0, remainingPayments: 0 });
  assert.equal(result.available, true);
  assert.equal(result.percent, 30);
  assert.equal(result.totalPayments, undefined);
});
