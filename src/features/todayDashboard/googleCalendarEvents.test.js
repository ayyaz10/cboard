import test from 'node:test';
import assert from 'node:assert/strict';
import { formatGoogleEventTime, googleEventOccurrenceKey, normalizeGoogleCalendarEvents } from './googleCalendarEvents.js';

test('event normalization drops malformed entries and deduplicates calendar occurrence identities', () => {
  const input = { events: [
    { source: 'google-calendar', id: 'occurrence-1', calendarId: 'work@example.test', calendarName: 'Work', startAt: '2026-11-22T09:00:00Z', endAt: '2026-11-22T10:00:00Z' },
    { source: 'google-calendar', id: 'occurrence-1', calendarId: 'work@example.test', startAt: '2026-11-22T09:00:00Z', endAt: '2026-11-22T10:00:00Z' },
    { source: 'google-calendar', id: 'bad-time', calendarId: 'work@example.test', startAt: 'nope', endAt: 'later' },
    { source: 'user-task', id: 'task', calendarId: 'work@example.test', startAt: '2026-11-22T09:00:00Z', endAt: '2026-11-22T10:00:00Z' },
  ] };
  const events = normalizeGoogleCalendarEvents(input);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'google-event');
  assert.equal(googleEventOccurrenceKey(events[0]), 'google:work@example.test:occurrence-1');
});

test('all-day multi-day event uses Google end date as an exclusive boundary', () => {
  const [event] = normalizeGoogleCalendarEvents({ events: [{ source: 'google-calendar', id: 'trip', calendarId: 'personal', allDayStartDate: '2026-11-22', allDayEndDate: '2026-11-24' }] });
  assert.match(formatGoogleEventTime(event, 'en-GB'), /^All day · 22 Nov–23 Nov$/);
});

test('timed event formatting follows device-local display from offset-aware instants', () => {
  const [event] = normalizeGoogleCalendarEvents({ events: [{ source: 'google-calendar', id: 'meeting', calendarId: 'work', startAt: '2026-11-22T09:00:00-05:00', endAt: '2026-11-22T10:00:00-05:00' }] });
  assert.match(formatGoogleEventTime(event, 'en-GB'), /–/);
  assert.equal(event.startAt, '2026-11-22T09:00:00-05:00');
});
