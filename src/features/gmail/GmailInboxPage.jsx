import { useCallback, useEffect, useRef, useState } from 'react';
import { getAppHref } from '../../app/useRoute.js';
import { AppNavigation } from '../../components/layout/AppNavigation.jsx';
import { PageShell } from '../../components/layout/PageShell.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { gmailRequest, loadGmailInbox } from '../../services/gmailService.js';
import { selectActionableGmailMessages } from './gmailClassification.js';
import { GmailTaskDialog } from './GmailTaskDialog.jsx';
import './gmail.css';

const FILTERS = [['all', 'Important'], ['bill', 'Possible bills'], ['appointment', 'Appointments'], ['follow-up', 'Possible follow-ups']];

export function GmailInboxPage({ userId }) {
  const [status, setStatus] = useState({ state: 'loading', connected: false, accountEmail: null, reauthorizationRequired: false });
  const [messages, setMessages] = useState([]), [error, setError] = useState(''), [filter, setFilter] = useState('all'), [dismissed, setDismissed] = useState(() => new Set()), [taskMessage, setTaskMessage] = useState(null), [notice, setNotice] = useState('');
  const sequence = useRef(0);

  const load = useCallback(async (force = false) => {
    const seq = ++sequence.current; setError('');
    setStatus(current => ({ ...current, state: 'loading' }));
    try {
      const connection = await gmailRequest('status');
      if (seq !== sequence.current) return;
      if (!connection.connected || connection.reauthorizationRequired) {
        setMessages([]); setStatus({ ...connection, state: 'ready' }); return;
      }
      setStatus({ ...connection, state: 'loading' });
      const result = await loadGmailInbox(userId, force);
      if (seq !== sequence.current) return;
      setMessages(selectActionableGmailMessages(result.messages || []));
      setStatus({ ...connection, ...result, state: 'ready' });
    } catch (problem) {
      if (seq === sequence.current) { setStatus(current => ({ ...current, state: 'error' })); setError(problem?.message || 'Gmail could not be loaded. Try again shortly.'); }
    }
  }, [userId]);

  useEffect(() => { void load(); return () => { sequence.current++; }; }, [load]);
  useEffect(() => {
    const onDisconnected = event => { if (event.detail?.userId === userId) { setMessages([]); setStatus({ state: 'ready', connected: false, accountEmail: null }); setTaskMessage(null); } };
    window.addEventListener('cboard:gmail-disconnected', onDisconnected);
    return () => window.removeEventListener('cboard:gmail-disconnected', onDisconnected);
  }, [userId]);

  const visible = messages.filter(message => !dismissed.has(message.id) && (filter === 'all' || message.classification.categories.some(category => category.id === filter)));
  const reconnect = () => void gmailRequest('connect').then(result => { const url = new URL(result.authorizationUrl); if (url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth') window.location.assign(url.toString()); }).catch(problem => setError(problem?.message || 'Reconnect Gmail from Account Settings.'));

  return <PageShell><section className="panel gmail-page"><AppNavigation activePath="/inbox"/><header className="gmail-page-heading"><div><p className="gmail-eyebrow">A focused inbox</p><h1>Gmail</h1><p>Review a small set of recent emails that may need your attention.</p></div><Button disabled={status.state === 'loading'} onClick={() => load(true)}>Refresh</Button></header>
    <p className="gmail-data-note">CBoard uses transparent subject and preview rules. Labels such as “Possible bill” and “Possible follow-up” are suggestions, not confirmed obligations. Gmail messages remain unchanged.</p>
    {status.state === 'loading' && <p role="status">Loading Gmail… CBoard tasks and reminders remain available.</p>}
    {status.state === 'error' && <div className="gmail-error" role="alert"><span>{error}</span><Button onClick={() => load(true)}>Retry</Button></div>}
    {status.state === 'ready' && !status.connected && <section className="gmail-empty"><h2>Connect Gmail to see important emails</h2><p>Gmail is optional and connects separately from Google Calendar.</p><a className="account-secondary" href={getAppHref('/account')}>Connect Gmail in Account Settings</a></section>}
    {status.state === 'ready' && status.connected && status.reauthorizationRequired && <div className="gmail-error" role="alert"><span>Gmail authorization expired or was revoked. Reconnect to continue.</span><Button onClick={reconnect}>Reconnect Gmail</Button></div>}
    {status.state === 'ready' && status.connected && !status.reauthorizationRequired && <>
      <p className="gmail-account-line" role="status">Connected as {status.accountEmail || 'your Gmail account'}</p>
      <nav className="gmail-filters" aria-label="Email categories">{FILTERS.map(([id, label]) => <Button key={id} variant={filter === id ? 'primary' : 'secondary'} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</Button>)}</nav>
      {visible.length ? <ul className="gmail-message-list">{visible.map(message => <li key={message.id}>
        <article className="gmail-message-card"><div className="gmail-message-heading"><div><p className="gmail-sender">{message.sender}</p><h2>{message.subject}</h2></div><time dateTime={message.receivedAt}>{new Date(message.receivedAt).toLocaleString()}</time></div>
          {message.snippet && <p className="gmail-snippet">{message.snippet}</p>}
          {message.classification.categories.length > 0 && <div className="gmail-tags">{message.classification.categories.map(category => <span key={category.id} title={category.reason}>{category.label}</span>)}</div>}
          <div className="gmail-actions">{message.gmailUrl && <a href={message.gmailUrl} target="_blank" rel="noopener noreferrer" className="account-secondary">Open in Gmail</a>}<Button variant="primary" onClick={() => setTaskMessage(message)}>Create Task</Button><Button onClick={() => setDismissed(current => new Set(current).add(message.id))}>Dismiss suggestion</Button></div>
        </article>
      </li>)}</ul> : <section className="gmail-empty"><h2>{messages.length ? 'No emails in this category' : 'No recent emails need attention'}</h2><p>We do not mark unread mail as urgent automatically. Refresh to check again.</p></section>}
    </>}
  </section>{taskMessage && <GmailTaskDialog key={taskMessage.id} message={taskMessage} onClose={() => setTaskMessage(null)} onSaved={() => { setNotice('Task saved. It will appear in your CBoard task timeline.'); void load(true); }}/>}{notice && <p className="gmail-saved-status" role="status">{notice}</p>}</PageShell>;
}
