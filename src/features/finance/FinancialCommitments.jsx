import { useState } from 'react';
import { buildFinancialCommitments } from './financialCommitments.js';
import { formatMoney } from './financeMath.js';

const monthLabel = value => new Date(value + '-15T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const dateLabel = value => new Date(value + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const Money = ({ amount, currency }) => amount == null ? <>N/A</> : <>{formatMoney(amount, currency)}</>;

export function FinancialCommitments({ data, month, setMonth, onOpenAgreement, onOpenTransaction, onConfigureRecurringIncome }) {
  const result = buildFinancialCommitments(data, month);
  const [incomeBasis, setIncomeBasis] = useState('actual');
  const [showAllPayments, setShowAllPayments] = useState(false);
  const metrics = result.metrics(incomeBasis);
  const currency = data.settings.currency;
  const incomeAvailable = metrics.income != null;
  const visiblePayments = showAllPayments ? result.upcomingInstallments : result.upcomingInstallments.slice(0, 6);
  const remainingUnavailable = incomeAvailable && metrics.estimatedRemaining == null;
  const incomeEmptyLabel = incomeBasis === 'actual' ? 'No income recorded this month' : 'Income not configured';
  const incomeHint = incomeAvailable ? metrics.incomeBasis
    : incomeBasis === 'actual' ? 'No eligible income transactions were recorded for this month.'
      : 'No complete set of active recurring income plans is configured.';

  return <section className="f-commitments" aria-labelledby="financial-commitments-title">
    <header className="f-commitments-header">
      <div><span className="f-overview-eyebrow">Financial flexibility</span><h2 id="financial-commitments-title">Financial Commitments</h2>
        <p className="f-help">Recorded income and scheduled commitments for {monthLabel(month)}.</p></div>
      <label className="f-commitments-select">Reporting month<input type="month" value={month} onChange={event => {
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) setMonth(event.target.value);
      }} /></label>
    </header>
    <div className="f-commitments-controls">
      <label>Income basis<select value={incomeBasis} onChange={event => setIncomeBasis(event.target.value)}>
        <option value="actual">Actual income recorded this month</option><option value="projected">Projected recurring income</option>
      </select></label>
      <span className="f-help">{incomeBasis === 'actual' ? 'Only income transactions recorded in the selected month.' : 'Active recurring income converted to a monthly equivalent; future income is not guaranteed.'}</span>
      {!incomeAvailable && incomeBasis === 'projected' && onConfigureRecurringIncome
        && <button type="button" className="f-button" onClick={onConfigureRecurringIncome}>Configure recurring income</button>}
    </div>
    <div className="f-commitment-metrics">
      <Metric label="Monthly Income" amount={metrics.income} currency={currency} emptyLabel={incomeEmptyLabel} hint={incomeHint} />
      <Metric label="Monthly Credit Commitments" amount={result.creditCommitmentsAvailable ? result.creditCommitments : null} currency={currency}
        emptyLabel="Schedule incomplete" hint="Unpaid installments due in this selected calendar month. This is the scheduled amount, not an average." />
      <Metric label="Credit Burden" amount={metrics.burdenPercent == null ? null : Math.round(metrics.burdenPercent * 100) / 100} suffix="%" hint="Selected month scheduled installments divided by the chosen income basis." />
      <Metric label="Outstanding Credit Balance" amount={result.outstanding} currency={currency} hint="Remaining balance across active Credit Purchase plans." />
      <Metric label="Typical Monthly Credit Load" amount={result.typicalMonthlyCreditLoad} currency={currency} emptyLabel="No scheduled payments"
        hint="Average scheduled amount in months with a payment during the next 12 months, starting with the selected month." />
      <Metric label="After Known Monthly Commitments" amount={remainingUnavailable ? null : metrics.estimatedRemaining} currency={currency}
        emptyLabel={remainingUnavailable ? 'Incomplete schedule data' : 'N/A'}
        hint="Recorded income less this month?s scheduled Credit Purchase installments and active recurring expenses. Excludes one-off/unrecorded costs; not cash on hand." />
    </div>
    {incomeAvailable && <div className="f-commitment-allocation" aria-label="Income allocation">
      <div className="f-commitment-allocation-head"><strong>Income allocation</strong><span>{metrics.incomeBasis}</span></div>
      <div className="f-commitment-bar" role="img" aria-label={'Credit Purchase payments of ' + formatMoney(result.creditCommitments, currency) + ' from income of ' + formatMoney(metrics.income, currency)}>
        <span style={{ width: Math.min(100, result.creditCommitments / metrics.income * 100) + '%' }} />
      </div>
      <div className="f-commitment-allocation-legend"><span>Credit payments <Money amount={result.creditCommitmentsAvailable ? result.creditCommitments : null} currency={currency}/></span>
        <span>Other recurring expenses <Money amount={result.otherMonthlyCommitments} currency={currency}/></span></div>
    </div>}
    <details className="f-commitment-panel f-commitment-calculation">
      <summary>Calculation details</summary>
      <p className="f-help">This estimate combines the selected income basis, this month?s unpaid scheduled installments and active recurring expense plans. It does not subtract historical one-off expenses.</p>
      <Breakdown title={incomeBasis === 'actual' ? 'Income included' : 'Recurring income included'} items={metrics.incomeItems} currency={currency}
        onOpen={incomeBasis === 'actual' ? item => onOpenTransaction?.(item.id) : undefined} empty="No income records contribute to this amount." />
      <Breakdown title="Credit installments due this month" items={metrics.creditItems.map(item => ({ ...item, title: item.agreementTitle, date: item.dueDate }))}
        currency={currency} onOpen={item => onOpenAgreement?.(item.agreementId)} empty="No unpaid installments are scheduled in this month." />
      <Breakdown title="Other recurring expenses included" items={metrics.expenseItems} currency={currency}
        empty="No other active recurring expenses are included." />
      {remainingUnavailable && <p className="f-alert" role="status">The estimate is unavailable because an active Credit Purchase schedule or recurring expense cadence is incomplete.</p>}
    </details>
    <div className="f-commitment-columns">
      <section className="f-commitment-panel"><h3>Upcoming Credit Purchase payments</h3>
        <p className="f-help">Sorted from {monthLabel(month)} onward. Overdue installments remain visible until their linked balance is paid.</p>
        <div className="f-commitment-horizons">{result.horizons.map(item => <div key={item.months}><span>Next {item.months} months</span><strong><Money amount={item.amount} currency={currency}/></strong></div>)}</div>
        {result.overdueInstallments.length > 0 && <p className="f-alert" role="status">{result.overdueInstallments.length} installment{result.overdueInstallments.length === 1 ? '' : 's'} overdue across active plans. These are separate from later scheduled amounts.</p>}
        {result.creditCommitmentsAvailable && result.creditCommitments === 0 && result.upcomingInstallments.length > 0
          && <p className="f-help">No installment is due in {monthLabel(month)}. The next scheduled payment is {dateLabel(result.upcomingInstallments[0].dueDate)} for <Money amount={result.upcomingInstallments[0].amount} currency={currency}/>; outstanding credit includes later payments.</p>}
        {result.upcomingInstallments.length ? <>
          <ul className={'f-commitment-list' + (showAllPayments ? ' is-expanded' : '')}>{visiblePayments.map(item =>
            <li key={item.agreementId + ':' + item.installmentId}>
              <button type="button" onClick={() => onOpenAgreement?.(item.agreementId)}>
                <span><strong>{item.agreementTitle}</strong><small>{dateLabel(item.dueDate)}{item.dueDate < new Date().toISOString().slice(0, 10) ? ' ? Overdue' : ''}</small></span>
                <strong><Money amount={item.amount} currency={currency}/></strong>
              </button>
            </li>)}</ul>
          {result.upcomingInstallments.length > 6 && <button type="button" className="f-button" aria-expanded={showAllPayments}
            onClick={() => setShowAllPayments(value => !value)}>{showAllPayments ? 'Show fewer' : 'View all (' + result.upcomingInstallments.length + ')'}</button>}
        </> : <p className="f-empty">No unpaid installments are scheduled from {monthLabel(month)} onward.</p>}
      </section>
      <section className="f-commitment-panel"><h3>Credit purchase breakdown</h3>
        {result.purchaseBreakdown.length ? <ul className="f-commitment-list f-commitment-purchases">{result.purchaseBreakdown.map(item =>
          <li key={item.agreementId}><button type="button" onClick={() => onOpenAgreement?.(item.agreementId)}>
            <span><strong>{item.title}</strong><small>Typical installment: <Money amount={item.typicalInstallment} currency={currency}/></small>
              <small>Next due: {item.nextDueDate ? dateLabel(item.nextDueDate) : 'No remaining scheduled installment'} ? Expected completion: {item.completionMonth ? monthLabel(item.completionMonth) : 'Unavailable'}</small></span>
            <strong><Money amount={item.balance} currency={currency}/><small> remaining</small></strong>
          </button></li>)}</ul> : <p className="f-empty">No active Credit Purchase plans.</p>}
        {result.milestones.length > 0 && <p className="f-help">Expected final scheduled payment month: {result.debtFreeMonth ? monthLabel(result.debtFreeMonth) : 'Unavailable because one or more schedules do not reconcile to the current balance.'}</p>}
      </section>
    </div>
    <p className="f-help">Early payments reduce the installment they are linked to. Outstanding principal is separate from each month?s scheduled payments. Income projections do not guarantee future income.</p>
  </section>;
}

function Metric({ label, amount, currency, suffix = '', hint, emptyLabel = 'N/A' }) {
  return <article className="f-commitment-metric"><span>{label}<span className="f-info" title={hint} aria-label={hint}>?</span></span>
    <strong>{amount == null ? emptyLabel : currency ? <Money amount={amount} currency={currency}/> : amount + suffix}</strong><small>{hint}</small></article>;
}

function Breakdown({ title, items, currency, onOpen, empty }) {
  return <section className="f-commitment-breakdown"><h3>{title}</h3>
    {items.length ? <ul>{items.map((item, index) => <li key={item.id || item.installmentId || index}>
      {onOpen ? <button type="button" onClick={() => onOpen(item)}><span>{item.title}{item.date ? ' ? ' + dateLabel(item.date) : ''}</span><strong><Money amount={item.amount} currency={currency}/></strong></button>
        : <span>{item.title}{item.date ? ' ? ' + dateLabel(item.date) : ''}<strong><Money amount={item.amount} currency={currency}/></strong></span>}
      {item.frequency && <small>{item.frequency === 'custom' ? 'Custom interval' : item.frequency} ? recurring plan</small>}
    </li>)}</ul> : <p className="f-help">{empty}</p>}
  </section>;
}
