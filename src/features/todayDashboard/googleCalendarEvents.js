function safeHttps(value, hostAllowlist = null) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && (!hostAllowlist || hostAllowlist.includes(url.hostname)) ? url.toString() : null; } catch { return null; }
}

export function normalizeGoogleCalendarEvents(response) {
  const events = new Map();
  for (const event of Array.isArray(response?.events) ? response.events : []) {
    if (event?.source !== 'google-calendar' || typeof event.id !== 'string' || typeof event.calendarId !== 'string') continue;
    const allDay = typeof event.allDayStartDate === 'string' && typeof event.allDayEndDate === 'string';
    const hasTimedRange = typeof event.startAt === 'string' && typeof event.endAt === 'string'
      && Number.isFinite(Date.parse(event.startAt)) && Number.isFinite(Date.parse(event.endAt))
      && Date.parse(event.endAt) > Date.parse(event.startAt);
    if (!allDay && !hasTimedRange) continue;
    if (allDay && (!/^\d{4}-\d{2}-\d{2}$/.test(event.allDayStartDate) || !/^\d{4}-\d{2}-\d{2}$/.test(event.allDayEndDate) || event.allDayEndDate <= event.allDayStartDate)) continue;
    const key = `${event.calendarId}:${event.id}`;
    if (!events.has(key)) events.set(key, { ...event, type: 'google-event', title: String(event.title || 'Untitled event').slice(0, 200), calendarName: String(event.calendarName || event.calendarId).slice(0, 120), googleUrl: safeHttps(event.googleUrl, ['calendar.google.com', 'www.google.com']), meetingUrl: safeHttps(event.meetingUrl) });
  }
  return [...events.values()];
}

export function formatGoogleEventDate(date, locale) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

export function formatGoogleEventTime(event, locale) {
  if (event.allDayStartDate) {
    const finalDay = new Date(`${event.allDayEndDate}T00:00:00`);
    finalDay.setDate(finalDay.getDate() - 1);
    const lastDate = `${finalDay.getFullYear()}-${String(finalDay.getMonth() + 1).padStart(2, '0')}-${String(finalDay.getDate()).padStart(2, '0')}`;
    const first = formatGoogleEventDate(event.allDayStartDate, locale);
    return lastDate === event.allDayStartDate ? `All day · ${first}` : `All day · ${first}–${formatGoogleEventDate(lastDate, locale)}`;
  }
  const formatter = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  return `${formatter.format(new Date(event.startAt))}–${formatter.format(new Date(event.endAt))}`;
}

export function googleEventOccurrenceKey(event) {
  return `google:${event.calendarId}:${event.id}`;
}
