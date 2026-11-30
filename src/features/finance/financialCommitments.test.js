import test from 'node:test';
import assert from 'node:assert/strict';
import { initialFinanceState } from './financeData.js';
import { createCreditAgreement, recordCreditPayment, cancelCreditAgreement, createCreditTransactionIndex } from './creditPurchases.js';
import { buildFinancialCommitments } from './financialCommitments.js';

function stateWithAgreement({ title = 'Phone', amount = 10_000, term = 3, firstPaymentDate = '2026-01-31', financeCharge = 0 } = {}) {
  const state = initialFinanceState();
  state.settings.currency = 'GBP';
  const agreement = createCreditAgreement(state, {
    id: title.toLowerCase().replace(/[^a-z]/g, ''), title, merchant: title, purchaseDate: '2026-01-01', deposit: 0, cashPrice: amount,
    financedAmount: amount, financeCharge, term, frequency: 'monthly', firstPaymentDate,
    financeMode: 'zero', scheduleMode: 'auto',
  }, { transactionId: 'purchase-original', dateCreated: '2026-01-01' });
  return { state, agreement };
}

test('actual and recurring income are separate, with integer monthly conversion and unavailable basis', () => {
  const state = initialFinanceState();
  state.transactions.push({ id: 'income', type: 'income', date: '2026-01-10', amount: 120_001 });
  state.transactions.push({ id: 'reversed', type: 'income', date: '2026-01-12', amount: 90_000, reversedAt: 'x' });
  state.recurring.push({ id: 'weekly', type: 'income', amount: 10_000, frequency: 'weekly', active: true, mode: 'review' });
  const actual = buildFinancialCommitments(state, '2026-01').metrics('actual');
  const projected = buildFinancialCommitments(state, '2026-02').metrics('projected');
  assert.equal(actual.income, 120_001);
  assert.equal(projected.income, 43_333);
  assert.equal(buildFinancialCommitments(state, '2026-02').metrics('actual').income, null);
});

test('zero and irregular income never produce a burden percentage', () => {
  const state = initialFinanceState();
  state.transactions.push({ id: 'income-zero', type: 'income', amount: 0, date: '2026-01-01' });
  state.recurring.push({ id: 'inactive', type: 'income', amount: 50_000, frequency: 'monthly', paused: true });
  assert.equal(buildFinancialCommitments(state, '2026-01').metrics('actual').burdenPercent, null);
  assert.equal(buildFinancialCommitments(state, '2026-01').metrics('projected').income, null);
  state.recurring.push({ id: 'bad-cadence', type: 'income', amount: 50_000, frequency: 'daily', active: true });
  assert.equal(buildFinancialCommitments(state, '2026-01').metrics('projected').income, null);
});

test('selected month totals remaining schedule portions, including overdue, excluding paid and cancelled plans', () => {
  const { state, agreement } = stateWithAgreement({ amount: 10_000, firstPaymentDate: '2026-01-31' });
  const installment = agreement.schedule[0];
  recordCreditPayment(state, { agreementId: agreement.id, instalmentId: installment.id, amount: 1_000, date: '2025-12-25', paymentId: 'early-payment', transactionId: 'payment-original' });
  const result = buildFinancialCommitments(state, '2026-01', '2026-02-01');
  assert.equal(result.creditCommitments, installment.amount - 1_000);
  assert.equal(result.overdueInstallments.length, 1);
  assert.equal(result.outstanding, 9_000);
  assert.equal(result.dueInstallments[0].agreementId, agreement.id);
  const second = agreement.schedule[1];
  recordCreditPayment(state, { agreementId: agreement.id, instalmentId: second.id, amount: second.amount, date: '2026-01-20', paymentId: 'paid-second', transactionId: 'second-payment' });
  assert.equal(buildFinancialCommitments(state, '2026-02', '2026-02-01').creditCommitments, 0);
  const cancelled = stateWithAgreement({ title: 'Cancelled', amount: 4_000 });
  cancelCreditAgreement(cancelled.state, cancelled.agreement.id, '2026-01-02');
  assert.equal(buildFinancialCommitments(cancelled.state, '2026-01').outstanding, 0);
});

test('monthly commitments use exact cents and year boundaries in horizons', () => {
  const { state } = stateWithAgreement({ amount: 10_001, term: 3, firstPaymentDate: '2026-12-31', financeCharge: 1 });
  const summary = buildFinancialCommitments(state, '2026-12');
  assert.equal(summary.creditCommitments, state.creditAgreements[0].schedule[0].amount);
  assert.deepEqual(summary.horizons.map(item => item.months), [3, 6, 12]);
  assert.ok(summary.horizons[0].amount >= summary.creditCommitments);
  assert.equal(summary.dueInstallments[0].dueDate, '2026-12-31');
});

test('expense ledger credit payments are not double counted; same-title recurring expenses are excluded', () => {
  const { state, agreement } = stateWithAgreement({ amount: 12_000, firstPaymentDate: '2026-03-15' });
  state.transactions.push({ id: 'ledger-payment', type: 'creditPayment', creditAgreementId: agreement.id, amount: 4_000, date: '2026-03-15' });
  state.recurring.push({ id: 'linked-expense', type: 'expense', title: 'Phone', amount: 4_000, frequency: 'monthly' });
  state.recurring.push({ id: 'rent', type: 'expense', title: 'Rent', amount: 90_000, frequency: 'monthly' });
  const summary = buildFinancialCommitments(state, '2026-03');
  assert.equal(summary.creditCommitments, agreement.schedule[0].amount);
  assert.equal(summary.otherMonthlyCommitments, 90_000);
  assert.equal(summary.metrics('actual').estimatedRemaining, null);
});

test('outstanding balance excludes cancelled plans and reflects partial paid amounts', () => {
  const { state, agreement } = stateWithAgreement({ amount: 20_000, financeCharge: 1_000 });
  const first = agreement.schedule[0];
  recordCreditPayment(state, { agreementId: agreement.id, instalmentId: first.id, amount: 2_000, date: '2026-01-20', paymentId: 'partial', transactionId: 'payment' });
  const result = buildFinancialCommitments(state, first.dueDate.slice(0, 7));
  assert.equal(result.outstanding, 19_000);
  assert.equal(result.dueInstallments.find(item => item.installmentId === first.id).amount, first.amount - 2_000);
  assert.equal(createCreditTransactionIndex(state).paymentsByInstalment.get(`${agreement.id}:${first.id}`).length, 1);
});

test('a zero-due month stays distinct from the upcoming typical monthly load and exposes exact calculation rows', () => {
  const { state, agreement } = stateWithAgreement({ title: 'Laptop', amount: 303_375, term: 3, firstPaymentDate: '2026-12-15' });
  state.transactions.push({ id: 'nov-income', title: 'November salary', type: 'income', amount: 67_500, date: '2026-11-05' });
  state.recurring.push({ id: 'rent-plan', title: 'Rent', type: 'expense', amount: 8_960, frequency: 'monthly', active: true });
  const summary = buildFinancialCommitments(state, '2026-11', '2026-11-30');
  const actual = summary.metrics('actual');

  assert.equal(summary.actualIncome, 67_500);
  assert.equal(summary.creditCommitments, 0);
  assert.equal(actual.burdenPercent, 0);
  assert.equal(summary.outstanding, 303_375);
  assert.equal(actual.estimatedRemaining, 58_540);
  assert.deepEqual(summary.actualIncomeRows.map(row => [row.id, row.amount]), [['nov-income', 67_500]]);
  assert.deepEqual(actual.expenseItems.map(row => [row.id, row.amount]), [['rent-plan', 8_960]]);
  assert.equal(summary.upcomingInstallments[0].dueDate, '2026-12-15');
  assert.equal(summary.typicalMonthlyCreditLoad, agreement.schedule[0].amount);
  assert.equal(summary.purchaseBreakdown[0].balance, 303_375);
  assert.equal(summary.purchaseBreakdown[0].typicalInstallment, agreement.schedule[0].amount);
  assert.equal(summary.purchaseBreakdown[0].nextDueDate, '2026-12-15');
  assert.equal(summary.metrics('projected').income, null);
});

test('incomplete active recurring expense cadence makes remaining estimate unavailable instead of understating costs', () => {
  const state = initialFinanceState();
  state.transactions.push({ id: 'income', type: 'income', amount: 50_000, date: '2026-04-05' });
  state.recurring.push({ id: 'unknown-expense', type: 'expense', amount: 10_000, frequency: 'daily', active: true });
  const summary = buildFinancialCommitments(state, '2026-04');
  assert.equal(summary.recurringExpensesComplete, false);
  assert.equal(summary.metrics('actual').estimatedRemaining, null);
});

test('an invalid recurring income cadence does not create a partial projected income total', () => {
  const state = initialFinanceState();
  state.recurring.push({ id: 'valid', type: 'income', amount: 10_000, frequency: 'monthly', active: true });
  state.recurring.push({ id: 'invalid', type: 'income', amount: 5_000, frequency: 'daily', active: true });
  const summary = buildFinancialCommitments(state, '2026-04');
  assert.equal(summary.projectedIncomeAvailable, false);
  assert.equal(summary.metrics('projected').income, null);
});

test('a missing active purchase schedule makes due installments and burden unavailable', () => {
  const { state, agreement } = stateWithAgreement({ title: 'Unscheduled plan', amount: 15_000 });
  state.transactions.push({ id: 'income', type: 'income', amount: 50_000, date: '2026-01-05' });
  agreement.schedule = [];
  const summary = buildFinancialCommitments(state, '2026-01');
  assert.equal(summary.creditCommitmentsAvailable, false);
  assert.equal(summary.metrics('actual').burdenPercent, null);
  assert.equal(summary.metrics('actual').estimatedRemaining, null);
});
