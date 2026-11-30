const SPECIAL_LINK_FIELDS = [
  'financeGroup', 'donationPaymentId', 'donationCategoryId', 'donationTargetId', 'linkedDonationTargetId',
  'linkedReservationId', 'settlementTransactionId', 'creditPaymentId', 'creditCardId', 'creditAgreementId',
  'creditPaymentKind', 'originalTransactionId', 'refundKind', 'refundDestination', 'refundToCard',
  'refundToPerson', 'personalEntryId', 'personalLiabilityId', 'personalReceivableId', 'sendMoneyId',
  'linkedTransferId', 'cardPaymentLinkId', 'transferKind', 'transferSide', 'targetId', 'goalId',
  'goalMovement', 'investmentId', 'allocationRuleId', 'allocationHistoryId', '_reservePhase',
  '_settlementPhase', 'reversedAt',
];

const hasValue = value => value !== undefined && value !== null && value !== '' && value !== false;

function linkedBySideRecord(state, transactionId) {
  const collections = [state.goalContributions, state.donationPayments, state.debtPayments, state.personalLiabilities, state.personalReceivables, state.allocationHistory, state.sendMoneyHistory];
  return collections.some(rows => (rows || []).some(row => row && Object.values(row).some(value => value === transactionId)));
}

function exclusionReason(state, transaction, targetAccount) {
  if (!transaction || !['income', 'expense'].includes(transaction.type)) return 'special-type';
  if (typeof transaction.id !== 'string' || !transaction.id) return 'invalid-id';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(transaction.date || '').slice(0, 10))) return 'invalid-date';
  if (transaction.source === 'bank' || transaction.sourceType === 'bank_import' || transaction.providerStatus) return 'bank-sourced';
  if (transaction.currency && targetAccount?.currency && transaction.currency !== targetAccount.currency) return 'currency-mismatch';
  if (transaction.allocationStatus && !['paid', 'completed'].includes(transaction.allocationStatus)) return 'not-booked';
  if (SPECIAL_LINK_FIELDS.some(field => hasValue(transaction[field]))) return 'special-link';
  if (transaction.paymentSourceType && ['person', 'creditor', 'split'].includes(transaction.paymentSourceType)) return 'borrowed-or-split-payment';
  if ((transaction.fundingSources || []).some(source => source && source.kind !== 'owned')) return 'borrowed-or-split-payment';
  if (transaction.paidFromFundId || transaction.goalId) return 'fund-linked';
  if (linkedBySideRecord(state, transaction.id)) return 'linked-side-record';
  if ((state.transactions || []).some(item => item && item.originalTransactionId === transaction.id)) return 'linked-refund';
  if (transaction.type === 'expense') {
    const category = (state.categories || []).find(item => item.id === transaction.categoryId);
    if (category?.type === 'donation') return 'donation';
  }
  return '';
}

/** Preview existing transaction records that can safely receive an account link. */
export function previewHistoricalAccountAssignment(state, accountId) {
  const account = (state.accounts || []).find(item => item.id === accountId && !item.archivedAt && ['bank', 'savings'].includes(item.type));
  if (!account) throw new Error('Choose an active bank or savings account.');
  const byId = new Map((state.accounts || []).map(item => [item.id, item.name]));
  const categoryById = new Map((state.categories || []).map(item => [item.id, item.name]));
  const rows = [];
  const excluded = { 'special-type': 0, 'bank-sourced': 0, 'not-booked': 0, 'special-link': 0, 'borrowed-or-split-payment': 0, 'fund-linked': 0, 'linked-side-record': 0, 'linked-refund': 0, 'ambiguous-id': 0, 'invalid-id': 0, 'invalid-date': 0, 'currency-mismatch': 0, donation: 0 };
  for (const transaction of state.transactions || []) {
    if ((state.transactions || []).filter(item => item?.id === transaction?.id).length > 1) { excluded['ambiguous-id']++; continue; }
    const reason = exclusionReason(state, transaction, account);
    if (reason) { excluded[reason] = (excluded[reason] || 0) + 1; continue; }
    if (transaction.accountId === accountId) continue;
    rows.push({ id: transaction.id, title: String(transaction.title || (transaction.type === 'income' ? 'Income' : 'Expense')), date: String(transaction.date || '').slice(0, 10), type: transaction.type, categoryName: categoryById.get(transaction.categoryId) || 'Uncategorised', amount: transaction.amount, previousAccountId: transaction.accountId || '', previousAccountName: byId.get(transaction.accountId) || (transaction.accountId ? 'Other account' : 'Unassigned'), needsReview: Boolean(transaction.accountId) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return { account, rows, excluded, earliestDate: rows[0]?.date || '' };
}

/** Change only accountId on reviewed, still-matching existing records. */
export function assignHistoricalTransactionsState(state, { accountId, reviewedAssignments }) {
  const account = (state.accounts || []).find(item => item.id === accountId && !item.archivedAt && ['bank', 'savings'].includes(item.type));
  if (!account) throw new Error('Choose an active bank or savings account.');
  if (!Array.isArray(reviewedAssignments) || !reviewedAssignments.length) throw new Error('Select at least one transaction to assign.');
  const seen = new Set();
  const changes = [];
  for (const review of reviewedAssignments) {
    if (!review || typeof review.id !== 'string' || seen.has(review.id)) throw new Error('The transaction selection is invalid.');
    seen.add(review.id);
    const matches = (state.transactions || []).filter(item => item.id === review.id);
    const transaction = matches[0];
    if (matches.length !== 1 || !transaction || exclusionReason(state, transaction, account)) throw new Error('A selected transaction changed or is no longer eligible. Refresh the preview and review it again.');
    if (transaction.accountId === accountId) continue;
    if ((transaction.accountId || '') !== (review.previousAccountId || '')) throw new Error('A selected transaction changed or is no longer eligible. Refresh the preview and review it again.');
    changes.push({ transactionId: transaction.id, previousAccountId: transaction.accountId || '' });
  }
  if (!changes.length) return { assigned: 0, accountName: account.name, alreadyAssigned: true };
  for (const change of changes) state.transactions.find(item => item.id === change.transactionId).accountId = accountId;
  state.accountAssignmentUndo = { accountId, assignedAt: new Date().toISOString(), entries: changes };
  return { assigned: changes.length, accountName: account.name };
}

/** Revert only records that still point at this assignment's target account. */
export function undoHistoricalAccountAssignmentState(state) {
  const undo = state.accountAssignmentUndo;
  if (!undo || !Array.isArray(undo.entries)) return { restored: 0, skipped: 0 };
  let restored = 0;
  let skipped = 0;
  for (const entry of undo.entries) {
    const transaction = (state.transactions || []).find(item => item.id === entry.transactionId);
    if (!transaction || transaction.accountId !== undo.accountId) { skipped++; continue; }
    transaction.accountId = entry.previousAccountId || '';
    restored++;
  }
  state.accountAssignmentUndo = null;
  return { restored, skipped };
}
