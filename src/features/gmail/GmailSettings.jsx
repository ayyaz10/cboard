import { useCallback, useEffect, useState } from 'react';
import { getAppHref } from '../../app/useRoute.js';
import { clearGmailCache, gmailRequest } from '../../services/gmailService.js';

export function GmailSettings({ userId }) {
  const [status, setStatus] = useState({ loading: true, connected: false, accountEmail: null, reauthorizationRequired: false });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const callback = new URLSearchParams(window.location.search).get('gmail');

  const load = useCallback(async () => {
    setError(''); setStatus(current => ({ ...current, loading: true }));
    try { setStatus({ ...(await gmailRequest('status')), loading: false }); }
    catch (problem) { setStatus(current => ({ ...current, loading: false })); setError(problem?.message || 'Gmail connection status could not be loaded.'); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function connect() {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await gmailRequest('connect'), url = new URL(result.authorizationUrl);
      if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth' || !url.searchParams.get('scope')?.split(' ').includes('https://www.googleapis.com/auth/gmail.readonly')) throw new Error('Google authorization link was invalid.');
      window.location.assign(url.toString());
    } catch (problem) { setError(problem?.message || 'Gmail could not be connected.'); setBusy(false); }
  }

  async function disconnect() {
    setBusy(true); setError(''); setMessage('');
    try {
      await gmailRequest('disconnect');
      clearGmailCache(userId);
      window.dispatchEvent(new CustomEvent('cboard:gmail-disconnected', { detail: { userId } }));
      setStatus({ loading: false, connected: false, accountEmail: null, reauthorizationRequired: false });
      setMessage('Gmail was disconnected from CBoard and its saved messages were cleared. Google access was not revoked so other CBoard Google services keep working. To revoke CBoard access at Google, remove it in your Google Account settings; that may also disconnect other CBoard services.');
    } catch (problem) { setError(problem?.message || 'Gmail could not be disconnected.'); }
    finally { setBusy(false); }
  }

  return <section className="account-card gmail-settings" aria-labelledby="gmail-settings-heading">
    <header><div><h2 id="gmail-settings-heading" className="text-xl font-bold">Gmail</h2><p className="mt-1 text-sm font-semibold leading-6 text-[var(--color-text-muted)]">See a short list of potentially actionable emails and turn a message into a task when you choose.</p></div></header>
    {callback === 'connected' && <p role="status" className="gmail-message">Gmail connected. You can review messages in the Inbox.</p>}
    {callback === 'cancelled' && <p role="status" className="gmail-message">Google authorization was cancelled. Your Gmail connection was not changed.</p>}
    {callback === 'error' && <p role="alert" className="gmail-error">Gmail could not finish connecting. Check the server configuration and try again.</p>}
    <details className="gmail-privacy-disclosure"><summary>Read-only access details</summary><div className="gmail-privacy-note"><strong>Requested permission: read-only Gmail access.</strong><span>CBoard reads up to 12 recent message headers and short previews when you open the Inbox or show the Gmail dashboard widget. It does not send, edit, delete, mark messages read, or save message content in CBoard. Connection tokens are encrypted on the server.</span></div></details>
    {status.loading ? <p role="status">Checking Gmail connection…</p> : status.connected ? <>
      <p role="status" className="gmail-connected">Connected{status.accountEmail ? ' · ' + status.accountEmail : ''}{status.reauthorizationRequired ? ' · Reconnection required' : ''}</p>
      <div className="gmail-actions">
        {status.reauthorizationRequired ? <button type="button" className="auth-primary" disabled={busy} onClick={connect}>{busy ? 'Opening Google…' : 'Reconnect Gmail'}</button> : <><a className="account-secondary" href={getAppHref('/inbox')}>Open Inbox</a><button type="button" className="account-secondary" disabled={busy} onClick={connect}>{busy ? 'Opening Google…' : 'Reconnect'}</button><button type="button" className="account-secondary" disabled={busy} onClick={disconnect}>{busy ? 'Disconnecting…' : 'Disconnect Gmail'}</button></>}
      </div>
    </> : <button type="button" className="auth-primary" disabled={busy} onClick={connect}>{busy ? 'Opening Google…' : 'Connect Gmail'}</button>}
    <p className="gmail-settings-help">Gmail and Google Calendar connect separately, and may use different Google accounts. To show email summaries on Today, add the optional Gmail widget under <a href={getAppHref('/board')}>Customize Dashboard</a>.</p>
    {message && <p role="status" className="gmail-message">{message}</p>}
    {error && <div role="alert" className="gmail-error"><span>{error}</span><button type="button" className="account-text-button" onClick={load}>Retry</button></div>}
  </section>;
}
