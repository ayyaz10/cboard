import test from 'node:test';
import assert from 'node:assert/strict';
import { getGoogleCalendarErrorMessage } from './googleCalendarService.js';

test('Google Calendar service extracts a safe Edge Function error body', async () => {
  const message = await getGoogleCalendarErrorMessage({ error: { message: 'Edge Function returned a non-2xx status code', context: new Response(JSON.stringify({ error: 'Choose a valid calendar range of up to nine days.' }), { status: 400 }) } });
  assert.equal(message, 'Choose a valid calendar range of up to nine days.');
});

test('Google Calendar service falls back safely when an Edge Function has no JSON error', async () => {
  const message = await getGoogleCalendarErrorMessage({ error: { message: 'Failed to send a request to the Edge Function', context: new TypeError('Failed to fetch') } });
  assert.equal(message, 'Failed to send a request to the Edge Function');
});