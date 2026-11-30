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
    && (!item.source || item.providerStatus === 'BOOK') && validDate(item.date) && item.date.slice(0, 7) === month
    && Number.isSafeInteger(item.amount) && item.amount >= 0);
  const actualIncome = incomeRecords.reduce((sum, item) => sum + item.amount, 0);
  const actualIncomeRows = incomeRecords.map(item => ({ id: item.id, title: item.title || 'Income', date: item.date, amount: item.amount }));
  const recurring = (state?.recurring || []).filter(item => item && item.active !== false && !item.paused);
  const recurringIncomeRows = recurring.filter(item => item.type === 'income').map(item => ({ item, amount: monthlyAmount(item) }));
  const recurringExpenseRows = recurring.filter(item => item.type === 'expense').map(item => ({ item, amount: monthlyAmount(item) }));
  const recurringIncomeComplete = recurringIncomeRows.every(row => row.amount != null);
  const recurringIncomeAvailable = recurringIncomeRows.length > 0 && recurringIncomeComplete
    && recurringIncomeRows.some(row => row.amount > 0);
  const projectedIncome = recurringIncomeRows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const projectedIncomeItems = recurringIncomeRows.filter(row => row.amount != null).map(({ item, amount }) => ({
    id: item.id, title: item.title || 'Recurring income', amount, frequency: item.frequency || 'monthly',
  }));
  const creditIndex = createCreditTransactionIndex(state || {});
  const agreements = (state?.creditAgreements || []).filter(agreement => !agreement.archivedAt
    && getCreditAgreementStatus(state, agreement, creditIndex) === 'active');
  const dueInstallments = [], upcoming = [], overdue = [], milestones = [], purchaseBreakdown = [];
  let outstanding = 0, completeSchedules = true;
  for (const agreement of agreements) {
    const balance = getCreditAgreementBalances(state, agreement, creditIndex);
    outstanding += balance.totalRemaining;
    const schedule = (agreement.schedule || []).filter(row => !row.supersededAt && validDate(row.dueDate));
    if (!schedule.length) completeSchedules = false;
    let remainingScheduleTotal = 0;
    const remainingRows = [];
    for (const installment of schedule) {
      const amounts = getCreditInstalmentAmounts(state, agreement, installment, creditIndex);
      if (amounts.remaining <= 0) continue;
      remainingScheduleTotal += amounts.remaining;
      remainingRows.push({ installment, amount: amounts.remaining });
      const entry = { agreementId: agreement.id, agreementTitle: agreement.title || 'Credit Purchase', installmentId: installment.id,
        transactionId: installment.transactionId || agreement.transactionId || '', dueDate: installment.dueDate, amount: amounts.remaining,
        scheduledAmount: installment.amount, paidAmount: amounts.paid };
      if (installment.dueDate.slice(0, 7) === month) dueInstallments.push(entry);
      if (installment.dueDate.slice(0, 7) >= month) upcoming.push(entry);
      if (installment.dueDate < asOfDate) overdue.push(entry);
    }
    if (remainingScheduleTotal !== balance.totalRemaining) completeSchedules = false;
    remainingRows.sort((a, b) => a.installment.dueDate.localeCompare(b.installment.dueDate));
    const typicalInstallment = remainingRows.length
      ? Number((remainingRows.reduce((sum, row) => sum + BigInt(row.amount), 0n) + BigInt(Math.floor(remainingRows.length / 2))) / BigInt(remainingRows.length))
      : null;
    const firstFromMonth = remainingRows.find(row => row.installment.dueDate.slice(0, 7) >= month);
    const lastRemaining = remainingRows.at(-1);
    purchaseBreakdown.push({
      agreementId: agreement.id, title: agreement.title || 'Credit Purchase', balance: balance.totalRemaining,
      typicalInstallment, nextDueDate: firstFromMonth?.installment.dueDate || null,
      completionMonth: lastRemaining?.installment.dueDate.slice(0, 7) || null,
    });
    if (balance.totalRemaining > 0 && lastRemaining) {
      const last = lastRemaining.installment;
      if (last.dueDate >= asOfDate) milestones.push({ agreementId: agreement.id, agreementTitle: agreement.title || 'Credit Purchase', month: last.dueDate.slice(0, 7) });
    }
  }
  const creditCommitments = dueInstallments.reduce((sum, row) => sum + row.amount, 0);
  const creditLinkedNames = new Set(agreements.flatMap(item => [item.title, item.merchant].filter(Boolean).map(value => value.trim().toLocaleLowerCase())));
  const otherExpenseRows = recurringExpenseRows.filter(row => !row.item.creditAgreementId
    && !creditLinkedNames.has(String(row.item.title || '').trim().toLocaleLowerCase()));
  const otherMonthlyCommitments = otherExpenseRows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const recurringExpensesComplete = otherExpenseRows.every(row => row.amount != null);
  const recurringExpensesAvailable = otherExpenseRows.length > 0 && recurringExpensesComplete;
  const otherExpenseItems = otherExpenseRows.filter(row => row.amount != null).map(({ item, amount }) => ({
    id: item.id, title: item.title || 'Recurring expense', amount, frequency: item.frequency || 'monthly',
  }));
  const incomeForBasis = basis => basis === 'projected' ? (recurringIncomeAvailable ? projectedIncome : null) : (actualIncome > 0 ? actualIncome : null);
  const horizons = [3, 6, 12].map(months => {
    const keys = new Set(Array.from({ length: months }, (_, offset) => shiftMonth(month, offset)));
    return { months, amount: upcoming.filter(item => keys.has(item.dueDate.slice(0, 7))).reduce((sum, item) => sum + item.amount, 0) };
  });
  const typicalMonths = new Map(Array.from({ length: 12 }, (_, offset) => [shiftMonth(month, offset), 0]));
  for (const item of upcoming) {
    const key = item.dueDate.slice(0, 7);
    if (typicalMonths.has(key)) typicalMonths.set(key, typicalMonths.get(key) + item.amount);
  }
  const monthsWithPayments = [...typicalMonths.values()].filter(amount => amount > 0);
  const typicalMonthlyCreditLoad = monthsWithPayments.length
    ? Number((monthsWithPayments.reduce((sum, amount) => sum + BigInt(amount), 0n) + BigInt(Math.floor(monthsWithPayments.length / 2))) / BigInt(monthsWithPayments.length))
    : null;
  const estimateAvailable = completeSchedules && recurringExpensesComplete;
  return {
    month, actualIncome, actualIncomeAvailable: actualIncome > 0, actualIncomeRows,
    projectedIncome, projectedIncomeAvailable: recurringIncomeAvailable, projectedIncomeItems,
    dueInstallments: dueInstallments.sort((a, b) => a.dueDate.localeCompare(b.dueDate)), creditCommitments, outstanding,
    upcomingInstallments: upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate)), overdueInstallments: overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    horizons, typicalMonthlyCreditLoad, otherMonthlyCommitments, recurringExpensesAvailable, recurringExpensesComplete,
    creditCommitmentsAvailable: completeSchedules, otherExpenseItems, purchaseBreakdown,
    metrics(incomeBasis = 'actual') {
      const income = incomeForBasis(incomeBasis);
      return { income, incomeBasis: incomeBasis === 'projected' ? 'Projected recurring income' : 'Actual recorded income',
        burdenPercent: income == null || !completeSchedules ? null : creditCommitments * 100 / income,
        estimatedRemaining: income == null || !estimateAvailable ? null : income - creditCommitments - otherMonthlyCommitments,
        incomeItems: incomeBasis === 'projected' ? projectedIncomeItems : actualIncomeRows,
        creditItems: dueInstallments, expenseItems: otherExpenseItems };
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
