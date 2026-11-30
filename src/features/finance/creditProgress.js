export function getCreditProgress({ status, paidAmount, remainingAmount, totalAmount, completedPayments, totalPayments, remainingPayments }) {
  if (status === 'cancelled') return { available: false, label: 'Cancelled' };
  if (status === 'paid_off' || status === 'settled_early') {
    return { available: true, percent: 100, label: 'Completed', completedPayments, totalPayments, remainingPayments: 0, remainingAmount: 0 };
  }

  if (!Number.isSafeInteger(totalAmount) || totalAmount <= 0 || !Number.isSafeInteger(paidAmount) || paidAmount < 0
    || !Number.isSafeInteger(remainingAmount) || remainingAmount < 0) {
    return { available: false, label: 'Progress unavailable' };
  }

  const percent = Math.min(100, Math.max(0, Number((paidAmount * 100 / totalAmount).toFixed(2))));
  const countsKnown = Number.isInteger(completedPayments) && completedPayments >= 0
    && Number.isInteger(totalPayments) && totalPayments > 0
    && Number.isInteger(remainingPayments) && remainingPayments >= 0;
  return {
    available: true,
    percent,
    label: `${percent}% complete`,
    ...(countsKnown ? { completedPayments, totalPayments, remainingPayments } : {}),
    remainingAmount,
    totalAmount,
  };
}