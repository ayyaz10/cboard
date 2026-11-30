import { createCreditTransactionIndex, getCreditAgreementBalances, getCreditAgreementStatus, getCreditInstalmentAmounts } from './creditPurchases.js';

const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ''));
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

function monthlyAmount(item) {
  const amount = Number(item?.amount);
  if (!Number.isSafeInteger(amount) || amount < 0) return null;
  const frequency = String(item.frequency || 'monthly').toLowerCase();
  const factors = { weekly: 52, week: 52, fortnightly: 26, biweekly: 26, monthly: 12, month: 12, yearly: 1, annual: 1 };
  if (frequency === 'custom') {
    const months = Number(item.customMonths);
    if (!Number.isInteger(months) || months <= 0) return null;
    const value = (BigInt(amount) + BigInt(Math.floor(months / 2))) / BigInt(months);
    const rounded = Number(value);
    return Number.isSafeInteger(rounded) ? rounded : null;
  }
  if (!factors[frequency]) return null;
  const value = (BigInt(amount) * BigInt(factors[frequency]) + 6n) / 12n;
  const rounded = Number(value);
  return Number.isSafeInteger(rounded) ? rounded : null;
}

export function buildFinancialCommitments(state, month, asOfDate = new Date().toISOString().slice(0, 10)) {
  if (!validMonth(month)) throw new Error('Choose a valid reporting month.');
  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];
  const incomeRecords = transactions.filter(item => item.type === 'income' && !item.reversedAt
    && (!item.source || item.providerStatus === 'BOOK') && validDate(item.date) && item.date.slice(0, 7) === month);
  const actualIncome = incomeRecords.reduce((sum, item) => sum + item.amount, 0);
  const recurring = (state?.recurring || []).filter(item => item && item.active !== false && !item.paused);
  const recurringIncomeRows = recurring.filter(item => item.type === 'income').map(item => ({ item, amount: monthlyAmount(item) }));
  const recurringExpenseRows = recurring.filter(item => item.type === 'expense').map(item => ({ item, amount: monthlyAmount(item) }));
  const recurringIncomeAvailable = recurringIncomeRows.some(row => row.amount != null && row.amount > 0);
  const projectedIncome = recurringIncomeRows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const creditIndex = createCreditTransactionIndex(state || {});
  const agreements = (state?.creditAgreements || []).filter(agreement => !agreement.archivedAt
    && getCreditAgreementStatus(state, agreement, creditIndex) === 'active');
  const dueInstallments = [], upcoming = [], overdue = [], milestones = [];
  let outstanding = 0, completeSchedules = true;
  for (const agreement of agreements) {
    const balance = getCreditAgreementBalances(state, agreement, creditIndex);
    outstanding += balance.totalRemaining;
    const schedule = (agreement.schedule || []).filter(row => !row.supersededAt && validDate(row.dueDate));
    if (!schedule.length) completeSchedules = false;
    let remainingScheduleTotal = 0;
    for (const installment of schedule) {
      const amounts = getCreditInstalmentAmounts(state, agreement, installment, creditIndex);
      if (amounts.remaining <= 0) continue;
      remainingScheduleTotal += amounts.remaining;
      const entry = { agreementId: agreement.id, agreementTitle: agreement.title || 'Credit Purchase', installmentId: installment.id,
        transactionId: installment.transactionId || agreement.transactionId || '', dueDate: installment.dueDate, amount: amounts.remaining,
        scheduledAmount: installment.amount, paidAmount: amounts.paid };
      if (installment.dueDate.slice(0, 7) === month) dueInstallments.push(entry);
      if (installment.dueDate.slice(0, 7) >= month) upcoming.push(entry);
      if (installment.dueDate < asOfDate) overdue.push(entry);
    }
    if (remainingScheduleTotal !== balance.totalRemaining) completeSchedules = false;
    if (balance.totalRemaining > 0 && schedule.length) {
      const last = schedule.filter(row => getCreditInstalmentAmounts(state, agreement, row, creditIndex).remaining > 0)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)).at(-1);
      if (last && last.dueDate >= asOfDate) milestones.push({ agreementId: agreement.id, agreementTitle: agreement.title || 'Credit Purchase', month: last.dueDate.slice(0, 7) });
    }
  }
  const creditCommitments = dueInstallments.reduce((sum, row) => sum + row.amount, 0);
  const creditLinkedNames = new Set(agreements.flatMap(item => [item.title, item.merchant].filter(Boolean).map(value => value.trim().toLocaleLowerCase())));
  const otherExpenseRows = recurringExpenseRows.filter(row => !row.item.creditAgreementId
    && !creditLinkedNames.has(String(row.item.title || '').trim().toLocaleLowerCase()));
  const otherMonthlyCommitments = otherExpenseRows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const recurringExpensesAvailable = otherExpenseRows.some(row => row.amount != null);
  const incomeForBasis = basis => basis === 'projected' ? (recurringIncomeAvailable ? projectedIncome : null) : (actualIncome > 0 ? actualIncome : null);
  const horizons = [3, 6, 12].map(months => {
    const keys = new Set(Array.from({ length: months }, (_, offset) => shiftMonth(month, offset)));
    return { months, amount: upcoming.filter(item => keys.has(item.dueDate.slice(0, 7))).reduce((sum, item) => sum + item.amount, 0) };
  });
  return {
    month, actualIncome, actualIncomeAvailable: actualIncome > 0, projectedIncome, projectedIncomeAvailable: recurringIncomeAvailable,
    dueInstallments: dueInstallments.sort((a, b) => a.dueDate.localeCompare(b.dueDate)), creditCommitments, outstanding,
    upcomingInstallments: upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate)), overdueInstallments: overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    horizons, otherMonthlyCommitments, recurringExpensesAvailable,
    estimatedRemaining(incomeBasis = 'actual') {
      const income = incomeForBasis(incomeBasis);
      return income == null ? null : income - creditCommitments - otherMonthlyCommitments;
    },
    metrics(incomeBasis = 'actual') {
      const income = incomeForBasis(incomeBasis);
      return { income, incomeBasis: incomeBasis === 'projected' ? 'Projected recurring income' : 'Actual recorded income',
        burdenPercent: income ? creditCommitments * 100 / income : null,
        estimatedRemaining: income == null ? null : income - creditCommitments - otherMonthlyCommitments };
    },
    debtFreeMonth: completeSchedules && milestones.length ? milestones.sort((a, b) => b.month.localeCompare(a.month))[0].month : null,
    milestones,
  };
}

function shiftMonth(month, offset) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
