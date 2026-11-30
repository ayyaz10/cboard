import { useMemo, useState } from 'react';
import { formatMoney } from './financeMath.js';
import { financeAccountPosition } from './financeAccounts.js';
import { assignHistoricalTransactionsState, previewHistoricalAccountAssignment } from './historicalAccountAssignment.js';

const PAGE_SIZE = 100;
const excludedLabels = {
  'special-type': 'Transfers, refunds, debt, donation and other special transaction types',
  'bank-sourced': 'Bank synced or provider-sourced entries',
  'not-booked': 'Pending, planned or cancelled entries',
  'special-link': 'Records with linked Finance workflows',
  'borrowed-or-split-payment': 'Borrowed or split-funded entries',
  'fund-linked': 'Entries paid from a named fund',
  'linked-side-record': 'Entries with a linked goal, debt, donation or allocation record',
  'linked-refund': 'Purchases already linked to refunds',
  'invalid-id': 'Records without a stable transaction ID',
  'invalid-date': 'Records without a valid date',
  'currency-mismatch': 'Transactions whose currency differs from the target account',
  donation: 'Donation-category expenses',
};

export function HistoricalAccountAssignment({ data, accountId, change, busy, close, reload }) {
  const preview = useMemo(() => previewHistoricalAccountAssignment(data, accountId), [data, accountId]);
  const [selected, setSelected] = useState(() => new Set());
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(false);
  const selectedRows = preview.rows.filter(row => selected.has(row.id));
  const pages = Math.max(1, Math.ceil(preview.rows.length / PAGE_SIZE));
  const pageRows = preview.rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const proposedState = useMemo(() => {
    const next = structuredClone(data);
    const ids = new Set(selected);
    for (const transaction of next.transactions) if (ids.has(transaction.id)) transaction.accountId = accountId;
    return next;
  }, [data, selected, accountId]);
  const beforePosition = financeAccountPosition(data, accountId);
  const afterPosition = financeAccountPosition(proposedState, accountId);
  const difference = Number.isSafeInteger(afterPosition.balance) && Number.isSafeInteger(beforePosition.balance) && Number.isSafeInteger(afterPosition.balance - beforePosition.balance) ? afterPosition.balance - beforePosition.balance : null;
  const accountActivityDates = data.transactions.filter(item => item.accountId === accountId && !item.reversedAt && !['cancelled', 'planned'].includes(item.allocationStatus) && (!item.source || item.providerStatus === 'BOOK')).map(item => String(item.date || '').slice(0, 10)).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date));
  const selectedEarliest = [...accountActivityDates, ...selectedRows.map(row => row.date).filter(Boolean)].sort()[0] || '';

  function toggle(id) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function selectUnassigned() {
    setSelected(current => {
      const next = new Set(current);
      for (const row of preview.rows) if (!row.needsReview) next.add(row.id);
      return next;
    });
  }
  async function reloadAndReset() {
    await reload?.();
    setSelected(new Set());
    setConfirmation(false);
    setError('');
  }
  async function assign() {
    setError('');
    try {
      const reviewedAssignments = selectedRows.map(({ id, previousAccountId }) => ({ id, previousAccountId }));
      const saved = await change(state => {
        assignHistoricalTransactionsState(state, { accountId, reviewedAssignments });
        return state;
      }, `${reviewedAssignments.length} existing Finance transaction${reviewedAssignments.length === 1 ? '' : 's'} assigned to ${preview.account.name}`);
      if (saved) close(); else setError('The save could not be confirmed. Reload Finance to check the saved account links before trying again; this does not create transactions.');
    } catch (cause) { setError(cause.message || 'The assignment could not be saved.'); }
  }

  return <div className="f-form f-historical-assignment">
    {!confirmation ? <>
      <p>Review existing Finance entries to link them to <strong>{preview.account.name}</strong>. This changes only their account assignment. It does not import, copy or create transactions.</p>
      <p className="f-help">Unassigned income and expenses are listed first. Records assigned to another account need individual review. Transfers, refunds, debt and donation records, pending bank entries, and linked or fund-specific records are excluded.</p>
      <div className="f-actions"><span className="f-tag">{preview.rows.length} eligible to review</span><button type="button" className="f-button" onClick={selectUnassigned} disabled={!preview.rows.some(row => !row.needsReview)}>Select unassigned only</button><button type="button" className="f-button" onClick={() => setSelected(new Set())} disabled={!selected.size}>Clear selection</button></div>
      {preview.rows.length ? <div className="f-historical-assignment-list" aria-label="Preview existing transactions">{pageRows.map(row => <label className="f-historical-assignment-row" key={row.id}>
        <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)}/>
        <span><strong>{row.title}</strong><small>{row.date || 'Date not recorded'} · {row.type === 'income' ? 'Income' : 'Expense'} · {row.categoryName} · {row.previousAccountName}{row.needsReview ? ' · review reassignment' : ''}</small></span>
        <strong>{formatMoney(row.amount, data.settings.currency)}</strong>
      </label>)}</div> : <p className="f-empty">No eligible unassigned or reassigned transactions were found.</p>}
      {pages > 1 && <div className="f-actions" aria-label="Preview pages"><button type="button" className="f-button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page + 1} of {pages}</span><button type="button" className="f-button" disabled={page + 1 >= pages} onClick={() => setPage(value => value + 1)}>Next</button></div>}
      <details><summary>Excluded records ({Object.values(preview.excluded).reduce((sum, count) => sum + count, 0)})</summary><ul>{Object.entries(preview.excluded).filter(([, count]) => count > 0).map(([key, count]) => <li key={key}>{excludedLabels[key] || 'Other special records'}: {count}</li>)}</ul></details>
      <p><strong>{selected.size} selected</strong> · Expected balance change: <strong>{difference === null ? 'Unavailable' : formatMoney(difference, preview.account.currency || data.settings.currency)}</strong></p>
      <p className="f-alert">Opening balance should be the amount in {preview.account.name} immediately before the earliest transaction counted for this account{selectedEarliest ? ` (${selectedEarliest})` : ''}. This includes transactions already assigned to the account. This operation will not change that opening balance.</p>
      {error && <div className="f-alert" role="alert">{error} <button type="button" className="f-button" disabled={busy} onClick={reloadAndReset}>Reload Finance</button></div>}
      <div className="f-actions"><button type="button" className="f-primary" disabled={!selected.size || busy} onClick={() => setConfirmation(true)}>Review assignment</button><button type="button" className="f-button" disabled={busy} onClick={close}>Cancel</button></div>
    </> : <>
      <h3>Confirm account assignment</h3>
      <p>Assign {selected.size} existing transaction{selected.size === 1 ? '' : 's'} to <strong>{preview.account.name}</strong>?</p>
      <p>Expected Bank Balance changes by <strong>{difference === null ? 'Unavailable' : formatMoney(difference, preview.account.currency || data.settings.currency)}</strong>, from {beforePosition.available ? formatMoney(beforePosition.balance, preview.account.currency || data.settings.currency) : 'Unavailable'} to {afterPosition.available ? formatMoney(afterPosition.balance, preview.account.currency || data.settings.currency) : 'Unavailable'} using the current Finance ledger.</p>
      <p className="f-help">Transaction IDs, amounts, dates, categories and linked Finance history stay the same. Undo is available after saving, until another bulk account assignment replaces this one.</p>
      {error && <div className="f-alert" role="alert">{error} <button type="button" className="f-button" disabled={busy} onClick={reloadAndReset}>Reload Finance</button></div>}
      <div className="f-actions"><button type="button" className="f-primary" disabled={busy} onClick={assign}>{busy ? 'Saving…' : 'Confirm assignment'}</button><button type="button" className="f-button" disabled={busy} onClick={() => { setConfirmation(false); setError(''); }}>Back to review</button></div>
    </>}
  </div>;
}
