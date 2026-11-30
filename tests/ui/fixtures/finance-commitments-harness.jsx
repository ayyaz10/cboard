import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { initialFinanceState } from '../../../src/features/finance/financeData.js';
import { createCreditAgreement } from '../../../src/features/finance/creditPurchases.js';
import { FinancialCommitments } from '../../../src/features/finance/FinancialCommitments.jsx';
import '../../../src/features/finance/finance.css';
import '../../../src/styles/design-tokens.css';
import '../../../src/styles/shared-ui.css';
import '../../../src/styles/midnight.css';

function Harness() {
  const [data] = useState(() => {
    const state = initialFinanceState();
    state.settings.configured = true;
    state.settings.currency = 'GBP';
    state.transactions.push({ id: 'nov-income', title: 'November salary', type: 'income', amount: 67500, date: '2026-11-05' });
    state.recurring.push({ id: 'rent-plan', title: 'Rent', type: 'expense', amount: 8960, frequency: 'monthly', active: true });
    createCreditAgreement(state, { id: 'fixture-laptop', title: 'Laptop plan', purchaseDate: '2026-10-01', cashPrice: 8000, deposit: 0, financedAmount: 8000, term: 8, financeMode: 'zero', frequency: 'monthly', firstPaymentDate: '2026-12-15' });
    return state;
  });
  const [month, setMonth] = useState('2026-11');
  const [opened, setOpened] = useState('');
  return <main className="finance" style={{ maxWidth: 1100, margin: '0 auto', padding: 16 }}>
    <FinancialCommitments data={data} month={month} setMonth={setMonth} onConfigureRecurringIncome={() => setOpened("recurring-settings")} onOpenTransaction={id => setOpened(id)} onOpenAgreement={id => setOpened(id)} />
    {opened && <output role="status">Opened {opened}</output>}
  </main>;
}
createRoot(document.getElementById('root')).render(<Harness />);
