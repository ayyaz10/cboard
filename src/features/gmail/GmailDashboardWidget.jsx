import { useCallback, useEffect, useRef, useState } from 'react';
import { getAppHref } from '../../app/useRoute.js';
import { Button } from '../../components/ui/Button.jsx';
import { clearGmailCache, loadGmailInbox } from '../../services/gmailService.js';
import { selectActionableGmailMessages } from './gmailClassification.js';

export function GmailDashboardWidget({ userId, order, size, onMessages }) {
  const [state, setState] = useState({ status: 'loading', connected: false, messages: [], error: '' });
  const sequence = useRef(0);
  const load = useCallback(async (force = false) => {
    const seq = ++sequence.current;
    setState(current => ({ ...current, status: 'loading', error: '' }));
    try {
      const result = await loadGmailInbox(userId, force);
      if (sequence.current === seq) { const messages = selectActionableGmailMessages(result.messages); onMessages?.(messages); setState({ status: 'ready', connected: result.connected, reauthorizationRequired: result.reauthorizationRequired, messages, error: result.error }); }
    } catch (problem) {
      if (sequence.current === seq) setState(current => ({ ...current, status: 'error', error: problem?.message || 'Gmail is temporarily unavailable.' }));
    }
  }, [userId, onMessages]);
  useEffect(() => {
    void load();
    const disconnect = event => { if (event.detail?.userId === userId) { clearGmailCache(userId); onMessages?.([]); setState({ status: 'ready', connected: false, messages: [], error: '' }); } };
    window.addEventListener('cboard:gmail-disconnected', disconnect);
    return () => { sequence.current++; window.removeEventListener('cboard:gmail-disconnected', disconnect); };
  }, [load, userId, onMessages]);
  return <section data-dashboard-widget="gmail-inbox" data-widget-size={size} style={{ order }} className="today-card dashboard-summary-widget">
    <p className="today-card-eyebrow">Email</p><div className="today-card-heading"><h2>Gmail</h2>{state.status === 'ready' && state.connected && <span className="today-count">{state.messages.length}</span>}</div>
    {state.status === 'loading' && <p role="status" className="today-empty-copy">Checking your selected recent emails…</p>}
    {state.status === 'error' && <div role="alert" className="gmail-error"><span>{state.error}</span><Button onClick={() => load(true)}>Retry</Button></div>}
    {state.status === 'ready' && !state.connected && <p className="today-empty-copy">Connect Gmail in <a href={getAppHref('/account')}>Account Settings</a> to show actionable email suggestions.</p>}
    {state.status === 'ready' && state.reauthorizationRequired && <p className="today-empty-copy">Reconnect Gmail in <a href={getAppHref('/account')}>Account Settings</a>.</p>}
    {state.status === 'ready' && state.connected && !state.reauthorizationRequired && (state.messages.length ? <ul className="gmail-widget-list">{state.messages.slice(0, 3).map(message => <li key={message.id}><a href={message.gmailUrl} target="_blank" rel="noopener noreferrer">{message.subject}</a><span>{message.classification.categories[0]?.label || 'Important'}</span></li>)}</ul> : <p className="today-empty-copy">No recent email suggestions need attention.</p>)}
    <a className="today-attention-action" href={getAppHref('/inbox')}>Open Inbox</a>
  </section>;
}
