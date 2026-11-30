import { test } from 'node:test';
import assert from 'node:assert/strict';
import { financeSummary } from './financeMath.js';
import { financeAccountPosition } from './financeAccounts.js';
import { normalizeFinanceState } from './financeData.js';
import { assignHistoricalTransactionsState, previewHistoricalAccountAssignment, undoHistoricalAccountAssignmentState } from './historicalAccountAssignment.js';

const baseState = () => ({
  settings: { currency: 'GBP', monthlyIncome: 0 }, budgets: {}, accounts: [
    { id: 'natwest', name: 'NatWest', type: 'bank', currency: 'GBP', openingBalance: 20000 },
    { id: 'legacy', name: 'Spendable Money (Legacy)', type: 'bank', currency: 'GBP', openingBalance: 5000 },
  ], creditCards: [], categories: [{ id: 'gift', type: 'donation' }], transactions: [], goals: [], debts: [],
});

test('preview lists existing ordinary rows and excludes special, pending, and ambiguous records', () => {
  const state = baseState();
  state.transactions = [
    { id: 'unassigned', type: 'expense', title: 'Groceries', amount: 3500, date: '2026-03-01', categoryId: 'food' },
    { id: 'legacy-income', type: 'income', title: 'Salary', amount: 10000, date: '2026-02-01', accountId: 'legacy' },
    { id: 'transfer', type: 'transfer', amount: 2000, date: '2026-02-02' },
    { id: 'purchase', type: 'expense', amount: 1000, date: '2026-02-03' },
    { id: 'refund', type: 'refund', amount: 1000, date: '2026-02-04', originalTransactionId: 'purchase' },
    { id: 'synced', type: 'expense', amount: 1000, date: '2026-02-03', source: 'bank', providerStatus: 'PENDING' },
    { id: 'pending', type: 'expense', amount: 1000, date: '2026-02-03', allocationStatus: 'planned' },
    { id: 'funded', type: 'expense', amount: 800, date: '2026-02-03', paidFromFundId: 'savings-pot' },
    { id: 'donation', type: 'expense', amount: 900, date: '2026-02-03', categoryId: 'gift' },
    { id: 'debt-payment', type: 'debt', amount: 1000, date: '2026-02-03' },
    { id: 'foreign', type: 'income', amount: 1000, date: '2026-02-03', currency: 'USD' },
    { id: 'same', type: 'income', amount: 1000, date: '2026-02-03', accountId: 'natwest' },
    { id: 'duplicate', type: 'expense', amount: 500, date: '2026-02-04' },
    { id: 'duplicate', type: 'expense', amount: 500, date: '2026-02-04' },
  ];
  const result = previewHistoricalAccountAssignment(state, 'natwest');
  assert.deepEqual(result.rows.map(row => row.id), ['legacy-income', 'unassigned']);
  assert.equal(result.rows[0].previousAccountName, 'Spendable Money (Legacy)');
  assert.equal(result.rows[0].needsReview, true);
  assert.equal(result.excluded['special-type'], 3);
  assert.equal(result.excluded['bank-sourced'], 1);
  assert.equal(result.excluded['not-booked'], 1);
  assert.equal(result.excluded['linked-refund'], 1);
  assert.equal(result.excluded['ambiguous-id'], 2);
  assert.equal(result.excluded['fund-linked'], 1);
  assert.equal(result.excluded.donation, 1);
  assert.equal(result.excluded['currency-mismatch'], 1);
  assert.equal(result.earliestDate, '2026-02-01');
});

test('assignment changes only accountId, keeps record identities and ledger history, and retry cannot duplicate', () => {
  const state = baseState();
  const expense = { id: 'expense-1', type: 'expense', title: 'Groceries', amount: 3500, date: '2026-03-01', categoryId: 'food', note: 'original note' };
  const income = { id: 'income-1', type: 'income', title: 'Salary', amount: 10000, date: '2026-02-01', accountId: 'legacy' };
  state.transactions = [expense, income];
  state.goals = [{ id: 'goal-1', saved: 4000 }];
  state.goalContributions = [{ id: 'goal-entry', goalId: 'goal-1', amount: 4000, transactionId: 'unrelated' }];
  state.debts = [{ id: 'debt-1', remaining: 9000 }];
  state.debtPayments = [{ id: 'debt-payment', debtId: 'debt-1', amount: 1000, transactionId: 'unrelated' }];
  const before = financeSummary(state, null);
  const goalsBefore = structuredClone(state.goals);
  const debtsBefore = structuredClone(state.debts);
  const contributionsBefore = structuredClone(state.goalContributions);
  const debtPaymentsBefore = structuredClone(state.debtPayments);
  const beforeCount = state.transactions.length;
  const summary = assignHistoricalTransactionsState(state, { accountId: 'natwest', reviewedAssignments: [
    { id: expense.id, previousAccountId: '' }, { id: income.id, previousAccountId: 'legacy' },
  ] });
  assert.equal(summary.assigned, 2);
  assert.equal(state.transactions.length, beforeCount);
  assert.deepEqual(state.transactions[0], { ...expense, accountId: 'natwest' });
  assert.deepEqual(state.transactions[1], { ...income, accountId: 'natwest' });
  assert.equal(financeAccountPosition(state, 'natwest').balance, 26500);
  assert.deepEqual(financeSummary(state, null), before);
  assert.deepEqual(state.goals, goalsBefore);
  assert.deepEqual(state.debts, debtsBefore);
  assert.deepEqual(state.goalContributions, contributionsBefore);
  assert.deepEqual(state.debtPayments, debtPaymentsBefore);
  assert.equal(normalizeFinanceState(structuredClone(state)).accountAssignmentUndo.entries.length, 2);
  assert.deepEqual(assignHistoricalTransactionsState(state, { accountId: 'natwest', reviewedAssignments: [{ id: 'expense-1', previousAccountId: '' }] }), { assigned: 0, accountName: 'NatWest', alreadyAssigned: true });
  assert.equal(state.transactions.length, beforeCount);
});

test('stale assignment is rejected without partially changing selected transactions', () => {
  const state = baseState();
  state.transactions = [
    { id: 'first', type: 'expense', amount: 100, date: '2026-01-01' },
    { id: 'second', type: 'income', amount: 200, date: '2026-01-02', accountId: 'legacy' },
  ];
  state.transactions[1].accountId = 'other-account';
  assert.throws(() => assignHistoricalTransactionsState(state, { accountId: 'natwest', reviewedAssignments: [
    { id: 'first', previousAccountId: '' }, { id: 'second', previousAccountId: 'legacy' },
  ] }), /changed or is no longer eligible/);
  assert.equal(state.transactions[0].accountId, undefined);
});

test('undo restores old account links and leaves later reassignment untouched', () => {
  const state = baseState();
  state.transactions = [
    { id: 'unassigned', type: 'expense', amount: 100, date: '2026-01-01' },
    { id: 'legacy', type: 'income', amount: 200, date: '2026-01-02', accountId: 'legacy' },
  ];
  assignHistoricalTransactionsState(state, { accountId: 'natwest', reviewedAssignments: [
    { id: 'unassigned', previousAccountId: '' }, { id: 'legacy', previousAccountId: 'legacy' },
  ] });
  state.transactions[1].accountId = 'another-account';
  const result = undoHistoricalAccountAssignmentState(state);
  assert.deepEqual(result, { restored: 1, skipped: 1 });
  assert.equal(state.transactions[0].accountId, '');
  assert.equal(state.transactions[1].accountId, 'another-account');
  assert.equal(state.accountAssignmentUndo, null);
});
