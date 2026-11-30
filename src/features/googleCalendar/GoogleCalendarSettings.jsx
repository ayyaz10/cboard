import { useCallback, useEffect, useState } from 'react';
import { googleCalendarRequest } from '../../services/googleCalendarService.js';
import './googleCalendar.css';

export function GoogleCalendarSettings({ userId }) {
  const [status, setStatus] = useState({ loading: true, connected: false, accountIdentifier: null, reauthorizationRequired: false });
  const [calendars, setCalendars] = useState([]);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const callback = new URLSearchParams(window.location.search).get('google-calendar');

  const load = useCallback(async () => {
    setError('');
    setStatus(current => ({ ...current, loading: true }));
    try {
      const next = await googleCalendarRequest('status');
      if (!next.connected) {
        setStatus({ loading: false, connected: false, accountIdentifier: null, reauthorizationRequired: false });
        setCalendars([]);
        setSelected([]);
        return;
      }
      setStatus({ ...next, loading: false });
      setSelected(next.selectedCalendarIds || []);
      if (!next.reauthorizationRequired) {
        const result = await googleCalendarRequest('calendars');
        setCalendars(result.calendars || []);
        setSelected(result.selectedCalendarIds || []);
      } else {
        setCalendars([]);
      }
    } catch (problem) {
      setStatus(current => ({ ...current, loading: false }));
      setError(problem?.message || 'Google Calendar connection status could not be loaded.');
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function connect() {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await googleCalendarRequest('connect');
      const url = new URL(result.authorizationUrl);
      if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') throw new Error('Google authorization link was invalid.');
      window.location.assign(url.toString());
    } catch (problem) { setError(problem?.message || 'Google Calendar could not be connected.'); setBusy(false); }
  }

  async function saveSelection() {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await googleCalendarRequest('select-calendars', { calendarIds: selected });
      setSelected(result.selectedCalendarIds || []);
      setMessage('Calendar selection saved.');
    } catch (problem) { setError(problem?.message || 'Calendar selection could not be saved.'); }
    finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true); setError(''); setMessage('');
    try {
      await googleCalendarRequest('disconnect');
      setCalendars([]); setSelected([]);
      setStatus({ loading: false, connected: false, accountIdentifier: null, reauthorizationRequired: false });
      setMessage('Google Calendar was disconnected from CBoard. Google access was not revoked so other CBoard Google services keep working. To revoke CBoard access at Google, remove it in your Google Account settings; that may also disconnect other CBoard services. Your events and CBoard tasks remain unchanged.');
    } catch (problem) { setError(problem?.message || 'Google Calendar could not be disconnected.'); }
    finally { setBusy(false); }
  }

  return <section className="account-card google-calendar-settings" aria-labelledby="google-calendar-heading">
    <header><div><h2 id="google-calendar-heading" className="text-xl font-bold">Google Calendar</h2><p className="mt-1 text-sm font-semibold leading-6 text-[var(--color-text-muted)]">Show selected calendars in Today. CBoard only reads events; it does not copy, edit, or notify about them.</p></div></header>
    {callback === 'connected' && <p role="status" className="google-calendar-message">Google Calendar connected. Choose which calendars to show.</p>}
    {callback === 'cancelled' && <p role="status" className="google-calendar-message">Google authorization was cancelled. Your CBoard account is unchanged.</p>}
    {callback === 'error' && <p role="alert" className="google-calendar-error">Google Calendar could not finish connecting. Check the app configuration and try again.</p>}
    {status.loading ? <p role="status">Checking Google Calendar connection…</p> : status.connected ? <>
      <p className="google-calendar-connected" role="status">Connected{status.accountIdentifier ? ` · ${status.accountIdentifier}` : ''}{status.reauthorizationRequired ? ' · Reconnection required' : ''}</p>
      {status.reauthorizationRequired ? <button type="button" className="account-secondary" disabled={busy} onClick={connect}>{busy ? 'Opening Google…' : 'Reconnect Google Calendar'}</button> : <>
        <details className="google-calendar-disclosure"><summary><span>Calendars shown in Today</span><span className="google-calendar-count">{selected.length} selected</span></summary>
          <fieldset className="google-calendar-list" disabled={busy}>
            <legend className="sr-only">Calendars shown in Today (up to 5)</legend>
            {calendars.length ? calendars.map(calendar => <label key={calendar.id} className="google-calendar-option"><input type="checkbox" checked={selected.includes(calendar.id)} disabled={!selected.includes(calendar.id) && selected.length >= 5} onChange={event => setSelected(current => event.target.checked ? [...current, calendar.id] : current.filter(id => id !== calendar.id))}/><span><strong>{calendar.name}</strong>{calendar.primary && <small>Primary calendar</small>}</span></label>) : <p>No calendars are available to display.</p>}
          </fieldset>
        </details>        <div className="google-calendar-actions"><button type="button" className="auth-primary" disabled={busy || selected.length > 5} onClick={saveSelection}>{busy ? 'Saving…' : 'Save calendars'}</button><button type="button" className="account-secondary" disabled={busy} onClick={connect}>Reconnect</button><button type="button" className="account-secondary" disabled={busy} onClick={disconnect}>Disconnect</button></div>
      </>}
    </> : <button type="button" className="auth-primary" disabled={busy} onClick={connect}>{busy ? 'Opening Google…' : 'Connect Google Calendar'}</button>}
    {message && <p role="status" className="google-calendar-message">{message}</p>}
    {error && <div role="alert" className="google-calendar-error"><span>{error}</span><button type="button" className="account-text-button" onClick={load}>Retry</button></div>}
  </section>;
}
