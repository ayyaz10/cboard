import { useState } from 'react';
import { buildFinancialCommitments } from './financialCommitments.js';
import { formatMoney } from './financeMath.js';

const monthLabel = value => new Date(`${value}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const Money = ({ amount, currency }) => amount == null ? <>N/A</> : <>{formatMoney(amount, currency)}</>;

export function FinancialCommitments({ data, month, setMonth, onOpenAgreement }) {
  const result = buildFinancialCommitments(data, month);
  const [incomeBasis, setIncomeBasis] = useState('actual');
  const metrics = result.metrics(incomeBasis);
  const currency = data.settings.currency;
  const incomeAvailable = metrics.income != null;
  return <section className="f-commitments" aria-labelledby="financial-commitments-title">
    <header className="f-commitments-header">
      <div><span className="f-overview-eyebrow">Financial flexibility</span><h2 id="financial-commitments-title">Financial Commitments</h2>
        <p className="f-help">Scheduled Credit Purchase payments and the income basis you select for {monthLabel(month)}.</p></div>
      <label className="f-commitments-select">Reporting month<input type="month" value={month} onChange={event => { if (/^\\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) setMonth(event.target.value); }} /></label>
    </header>
    <div className="f-commitments-controls">
      <label>Income basis<select value={incomeBasis} onChange={event => setIncomeBasis(event.target.value)}>
        <option value="actual">Actual income recorded this month</option><option value="projected">Projected recurring income</option>
      </select></label>
      <span className="f-help">{incomeBasis === 'actual' ? 'Uses income transactions dated in the selected month.' : 'Uses active recurring income entries converted to a monthly equivalent.'}</span>
    </div>
    <div className="f-commitment-metrics">
      <Metric label="Monthly Income" amount={metrics.income} currency={currency} emptyLabel={incomeBasis === 'actual' ? 'Income not configured' : 'Income not configured'} hint={incomeAvailable ? metrics.incomeBasis : incomeBasis === 'actual' ? 'Income not configured for this month.' : 'No active recurring income is configured.'}/>
      <Metric label="Monthly Credit Commitments" amount={result.creditCommitments} currency={currency} hint="Unpaid portions of installments scheduled in the selected calendar month."/>
      <Metric label="Credit Burden" amount={metrics.burdenPercent == null ? null : Math.round(metrics.burdenPercent * 100) / 100} suffix="%" hint="Selected month installments divided by selected income basis."/>
      <Metric label="Outstanding Credit Balance" amount={result.outstanding} currency={currency} hint="Remaining balance across active Credit Purchase plans."/>
      <Metric label="Estimated Remaining Income" amount={metrics.estimatedRemaining} currency={currency} hint="Income less scheduled credit payments and configured recurring expenses. Excludes unrecorded costs and is not cash on hand."/>
    </div>
    {incomeAvailable && <div className="f-commitment-allocation" aria-label="Income allocation">
      <div className="f-commitment-allocation-head"><strong>Income allocation</strong><span>{metrics.incomeBasis}</span></div>
      <div className="f-commitment-bar" role="img" aria-label={`Credit Purchase payments of ${formatMoney(result.creditCommitments, currency)} from income of ${formatMoney(metrics.income, currency)}`}>
        <span style={{ width: `${Math.min(100, result.creditCommitments / metrics.income * 100)}%` }} />
      </div>
      <div className="f-commitment-allocation-legend"><span>Credit payments <Money amount={result.creditCommitments} currency={currency}/></span>
        <span>Other recurring expenses <Money amount={result.otherMonthlyCommitments} currency={currency}/></span></div>
    </div>}
    <div className="f-commitment-columns">
      <section className="f-commitment-panel"><h3>Upcoming Credit Purchase payments</h3>
        <div className="f-commitment-horizons">{result.horizons.map(item => <div key={item.months}><span>Next {item.months} months</span><strong><Money amount={item.amount} currency={currency}/></strong></div>)}</div>
        {result.overdueInstallments.length > 0 && <p className="f-alert" role="status">{result.overdueInstallments.length} installment{result.overdueInstallments.length === 1 ? '' : 's'} overdue across active plans. These are shown separately from this month’s scheduled amount.</p>}
        {result.upcomingInstallments.length ? <ul className="f-commitment-list">{result.upcomingInstallments.map(item => <li key={item.agreementId + ':' + item.installmentId}>
          <button type="button" onClick={() => onOpenAgreement(item.agreementId)}><span><strong>{item.agreementTitle}</strong><small>{item.dueDate}{item.dueDate < new Date().toISOString().slice(0,10) ? ' · Overdue' : ''}</small></span><strong><Money amount={item.amount} currency={currency}/></strong></button>
        </li>)}</ul> : <p className="f-empty">No upcoming installments on active schedules.</p>}
      </section>
      <section className="f-commitment-panel"><h3>Credit purchase breakdown</h3>
        {result.milestones.length ? <><p className="f-help">{result.debtFreeMonth ? `Scheduled payoff: ${monthLabel(result.debtFreeMonth)}.` : 'A payoff month is unavailable because one or more schedules do not match the current balance.'}</p>
          <ul className="f-commitment-list">{result.milestones.map(item => <li key={item.agreementId}><button type="button" onClick={() => onOpenAgreement(item.agreementId)}><span><strong>{item.agreementTitle}</strong><small>Expected final payment: {monthLabel(item.month)}</small></span><span>Open record →</span></button></li>)}</ul></>
          : <p className="f-empty">No active Credit Purchase plans.</p>}
      </section>
    </div>
    <p className="f-help">Payments are based on the saved installment schedule. Early payments reduce only the installment they are linked to. Monthly income projections do not guarantee future income.</p>
  </section>;
}

function Metric({ label, amount, currency, suffix = '', hint, emptyLabel = 'N/A' }) {
  return <article className="f-commitment-metric"><span>{label}<span className="f-info" title={hint} aria-label={hint}>ⓘ</span></span>
    <strong>{amount == null ? emptyLabel : currency ? <Money amount={amount} currency={currency}/> : `${amount}${suffix}`}</strong><small>{hint}</small></article>;
}
