import { requireSupabase } from '../lib/supabaseClient.js';

export class GoogleCalendarServiceError extends Error {
  constructor(message, code = 'GOOGLE_CALENDAR_ERROR') {
    super(message);
    this.name = 'GoogleCalendarServiceError';
    this.code = code;
  }
}

export async function getGoogleCalendarErrorMessage(result) {
  if (typeof result?.data?.error === 'string') return result.data.error;
  const context = result?.error?.context;
  if (context instanceof Response) {
    try {
      const body = await context.clone().json();
      if (typeof body?.error === 'string') return body.error;
    } catch { /* Use the SDK message when a function error has no JSON body. */ }
  }
  return typeof context?.error === 'string' ? context.error : result?.error?.message || 'Google Calendar is temporarily unavailable. Try again shortly.';
}
export async function googleCalendarRequest(action, payload = {}) {
  if (!['connect', 'status', 'calendars', 'select-calendars', 'events', 'disconnect'].includes(action)) {
    throw new TypeError('Google Calendar action is invalid.');
  }
  const result = await requireSupabase().functions.invoke('google-calendar', { body: { action, ...payload } });
  if (result.error) {
    const detail = await getGoogleCalendarErrorMessage(result);
    throw new GoogleCalendarServiceError(detail, result.data?.code || 'GOOGLE_CALENDAR_ERROR');
  }
  if (!result.data || result.data.error) {
    throw new GoogleCalendarServiceError(result.data?.error || 'Google Calendar returned an invalid response.');
  }
  return result.data;
}

export async function loadGoogleCalendarEvents({ startAt, endAt }) {
  return googleCalendarRequest('events', { startAt, endAt });
}
