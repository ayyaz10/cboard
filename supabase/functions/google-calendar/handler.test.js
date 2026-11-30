import test from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleCalendarHandler, projectGoogleEvent } from './handler.js';

const userId = '11111111-2222-4333-8444-555555555555';
const scopes = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.readonly';
const envValues = {
  SUPABASE_URL: 'https://project.example.test', SUPABASE_ANON_KEY: 'anon-test', SUPABASE_SERVICE_ROLE_KEY: 'server-key-test',
  GOOGLE_CLIENT_ID: 'client-id-test', GOOGLE_CLIENT_SECRET: 'client-secret-test',
  GOOGLE_REDIRECT_URI: 'https://project.example.test/functions/v1/google-calendar/callback',
  GOOGLE_APP_RETURN_URL: 'https://example.test/cboard/account', GOOGLE_APP_ORIGINS: 'https://example.test',
  GOOGLE_TOKEN_ENCRYPTION_KEY: btoa('12345678901234567890123456789012'),
};
const env = key => envValues[key];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function makeStore() {
  const states = new Map(), connections = new Map(), calls = [];
  const admin = { from(table) {
    let operation = 'select', values, filters = [];
    const query = {
      select() { return query; },
      upsert(value) { operation = 'upsert'; values = value; return query; },
      insert(value) { operation = 'insert'; values = value; return query; },
      update(value) { operation = 'update'; values = value; return query; },
      delete() { operation = 'delete'; return query; },
      eq(key, value) { filters.push([key, value]); return query; },
      is(key, value) { filters.push([key, value]); return query; },
      gt(key, value) { filters.push([key, value]); return query; },
      async maybeSingle() { return execute(true); },
      async single() { return execute(true); },
      then(resolve, reject) { return execute(false).then(resolve, reject); },
    };
    function execute(single) {
      const store = table === 'google_calendar_oauth_states' ? states : connections;
      const keyField = table === 'google_calendar_oauth_states' ? 'user_id' : 'user_id';
      if (operation === 'upsert' || operation === 'insert') {
        const row = { ...(store.get(values[keyField]) || {}), ...values };
        store.set(row[keyField], row); calls.push({ table, operation, values }); return Promise.resolve({ data: single ? row : null, error: null });
      }
      const [field, value] = filters.find(([name]) => name === keyField) || filters.find(([name]) => name === 'state_hash') || [];
      let row = field ? [...store.values()].find(item => item[field] === value) : null;
      for (const [filterKey, filterValue] of filters) {
        if (filterKey === 'consumed_at' && filterValue === null && row?.consumed_at != null) row = null;
        if (filterKey === 'expires_at' && row && !(row.expires_at > filterValue)) row = null;
      }
      if (operation === 'select') return Promise.resolve({ data: single ? row || null : row ? [row] : [], error: null });
      if (!row) return Promise.resolve({ data: single ? null : null, error: null });
      if (operation === 'update') Object.assign(row, values);
      if (operation === 'delete') store.delete(row.user_id);
      calls.push({ table, operation, values });
      return Promise.resolve({ data: single ? row : null, error: null });
    }
    return query;
  } };
  return { states, connections, calls, admin };
}

function setup(fetchImpl = async () => json({}), authenticatedUserId = userId, envReader = env) {
  const store = makeStore();
  const createClient = (_url, key) => key === 'anon-test' ? { auth: { getUser: async () => ({ data: { user: { id: authenticatedUserId } }, error: null }) } } : store.admin;
  return { store, handler: createGoogleCalendarHandler({ createClient, env: envReader, fetchImpl, now: () => new Date('2026-11-22T12:00:00.000Z') }) };
}
function userPost(action, payload = {}) { return new Request('https://project.example.test/functions/v1/google-calendar', { method: 'POST', headers: { origin: 'https://example.test', authorization: 'Bearer user-jwt', 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }) }); }

function googleFetch({ invalidGrant = false } = {}) {
  const requests = [];
  const fetchImpl = async (input, options = {}) => {
    const url = new URL(input); requests.push({ url: url.toString(), options });
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/token') {
      const form = new URLSearchParams(options.body);
      if (form.get('grant_type') === 'authorization_code') return json({ access_token: 'access-secret', refresh_token: 'refresh-secret', scope: scopes });
      if (invalidGrant) return json({ error: 'invalid_grant' }, 400);
      return json({ access_token: 'fresh-access-secret', expires_in: 3600 });
    }
    if (url.hostname === 'www.googleapis.com' && url.pathname.endsWith('/users/me/calendarList')) return json({ items: [
      { id: 'primary@example.test', summary: 'Personal', primary: true, accessRole: 'owner' },
      { id: 'work@example.test', summary: 'Work', accessRole: 'reader' },
    ] });
    if (url.hostname === 'www.googleapis.com' && url.pathname.includes('/events')) return json({ items: [
      { id: 'occurrence-1', summary: 'Appointment', start: { dateTime: '2026-11-22T13:00:00+01:00', timeZone: 'Europe/London' }, end: { dateTime: '2026-11-22T13:30:00+01:00' }, htmlLink: 'https://calendar.google.com/calendar/event?eid=1', location: 'Clinic' },
      { id: 'unsafe-link', summary: 'Web event', start: { dateTime: '2026-11-22T14:00:00Z' }, end: { dateTime: '2026-11-22T15:00:00Z' }, htmlLink: 'javascript:alert(1)', conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'javascript:alert(1)' }] } },
      { id: 'cancelled', status: 'cancelled', summary: 'Cancelled', start: { dateTime: '2026-11-22T15:00:00Z' }, end: { dateTime: '2026-11-22T16:00:00Z' } },
      { id: 'all-day', summary: 'Trip', start: { date: '2026-11-22' }, end: { date: '2026-11-24' } },
    ] });
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/revoke') return new Response('', { status: 200 });
    throw new Error('Unexpected provider request: ' + url.toString());
  };
  fetchImpl.requests = requests;
  return fetchImpl;
}

test('event projection handles timed/all-day occurrences, cancelled events, and unsafe links', () => {
  assert.equal(projectGoogleEvent({ id: 'c', status: 'cancelled' }, { id: 'p', summary: 'Personal' }), null);
  const timed = projectGoogleEvent({ id: 'x', summary: 'Call', start: { dateTime: '2026-11-22T10:00:00-05:00' }, end: { dateTime: '2026-11-22T10:30:00-05:00' }, htmlLink: 'javascript:alert(1)' }, { id: 'p', summary: 'Personal' });
  assert.equal(timed.startAt, '2026-11-22T15:00:00.000Z');
  assert.equal(timed.googleUrl, null);
  assert.equal(projectGoogleEvent({ id: 'bad', start: { dateTime: 'invalid' }, end: { dateTime: 'also-invalid' } }, { id: 'p' }), null);
});

test('OAuth start binds state and PKCE to the authenticated user without returning tokens', async () => {
  const { handler, store } = setup();
  const response = await handler(userPost('connect'));
  const result = await response.json();
  const authorization = new URL(result.authorizationUrl);
  assert.equal(response.status, 200);
  assert.equal(authorization.origin, 'https://accounts.google.com');
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorization.searchParams.get('access_type'), 'offline');
  assert.deepEqual(authorization.searchParams.get('scope').split(' '), scopes.split(' '));
  assert.equal(store.states.get(userId).user_id, userId);
  assert.notEqual(store.states.get(userId).state_hash, authorization.searchParams.get('state'));
  assert.doesNotMatch(JSON.stringify(result), /secret|refresh_token/);
});

test('invalid OAuth state is rejected before provider calls', async () => {
  const fetchImpl = googleFetch();
  const { handler } = setup(fetchImpl);
  const response = await handler(new Request('https://project.example.test/functions/v1/google-calendar/callback?state=invalid&code=secret'));
  assert.equal(response.status, 400);
  assert.equal(fetchImpl.requests.length, 0);
});

test('OAuth callback encrypts refresh token; events are read-only and disconnect stays integration-local', async () => {
  const fetchImpl = googleFetch();
  const { handler, store } = setup(fetchImpl);
  const start = await handler(userPost('connect'));
  const authorization = new URL((await start.json()).authorizationUrl);
  const callback = await handler(new Request('https://project.example.test/functions/v1/google-calendar/callback?' + new URLSearchParams({ state: authorization.searchParams.get('state'), code: 'authorization-code' })));
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), 'https://example.test/cboard/account?google-calendar=connected');
  const providerCallsAfterConnect = fetchImpl.requests.length;
  const replay = await handler(new Request('https://project.example.test/functions/v1/google-calendar/callback?' + new URLSearchParams({ state: authorization.searchParams.get('state'), code: 'replayed-code' })));
  assert.equal(replay.status, 400);
  assert.equal(fetchImpl.requests.length, providerCallsAfterConnect);
  const connection = store.connections.get(userId);
  assert.ok(connection.refresh_token_ciphertext.startsWith('v1.'));
  assert.doesNotMatch(connection.refresh_token_ciphertext, /refresh-secret/);
  assert.deepEqual(connection.selected_calendar_ids, ['primary@example.test']);
  const status = await handler(userPost('status'));
  assert.deepEqual(await status.json(), { connected: true, accountIdentifier: 'primary@example.test', selectedCalendarIds: ['primary@example.test'], reauthorizationRequired: false });
  const eventsResponse = await handler(userPost('events', { startAt: '2026-11-22T00:00:00Z', endAt: '2026-11-23T00:00:00Z' }));
  const events = await eventsResponse.json();
  assert.equal(events.events.length, 3);
  assert.equal(events.events[0].source, 'google-calendar');
  assert.equal(events.events.find(event => event.id === 'all-day').allDayEndDate, '2026-11-24');
  assert.equal(events.events.find(event => event.id === 'unsafe-link').googleUrl, null);
  assert.equal(events.events.find(event => event.id === 'unsafe-link').meetingUrl, null);
  assert.equal(store.calls.some(call => call.table === 'user_tasks' || call.table === 'user_reminders'), false);
  const providerCallsBeforeDisconnect = fetchImpl.requests.length;
  const disconnected = await handler(userPost('disconnect'));
  assert.deepEqual(await disconnected.json(), { disconnected: true, providerRevocationRequested: false, providerRevocationSkipped: true });
  assert.equal(store.connections.has(userId), false);
  assert.equal(store.states.has(userId), false);
  assert.equal(fetchImpl.requests.length, providerCallsBeforeDisconnect);

  const reconnect = await handler(userPost('connect'));
  const reconnectState = new URL((await reconnect.json()).authorizationUrl).searchParams.get('state');
  await handler(new Request('https://project.example.test/functions/v1/google-calendar/callback?' + new URLSearchParams({ state: reconnectState, code: 'reconnect-code' })));
  assert.equal(store.connections.has(userId), true);
});

test('invalid_grant marks the connection for user reconnection', async () => {
  const fetchImpl = googleFetch();
  const { handler, store } = setup(fetchImpl);
  const start = await handler(userPost('connect'));
  const authorization = new URL((await start.json()).authorizationUrl);
  await handler(new Request('https://project.example.test/functions/v1/google-calendar/callback?' + new URLSearchParams({ state: authorization.searchParams.get('state'), code: 'authorization-code' })));
  const failing = setup(googleFetch({ invalidGrant: true }));
  failing.store.connections.set(userId, store.connections.get(userId));
  const response = await failing.handler(userPost('events', { startAt: '2026-11-22T00:00:00Z', endAt: '2026-11-23T00:00:00Z' }));
  const data = await response.json();
  assert.equal(data.reauthorizationRequired, true);
  assert.equal(failing.store.connections.get(userId).reauthorization_required, true);
});

test('unapproved browser origins and unauthenticated users are rejected', async () => {
  const { handler } = setup();
  const badOrigin = userPost('status');
  const headers = new Headers(badOrigin.headers); headers.set('origin', 'https://evil.example');
  const forbidden = await handler(new Request(badOrigin, { headers }));
  assert.equal(forbidden.status, 403);
  const noSession = createGoogleCalendarHandler({ createClient: (_url, key) => key === 'anon-test' ? { auth: { getUser: async () => ({ data: { user: null }, error: new Error('bad token') }) } } : makeStore().admin, env });
  const unauthorized = await noSession(userPost('status'));
  assert.equal(unauthorized.status, 401);
});

test('a different authenticated user cannot read or disconnect another user connection', async () => {
  const { store } = setup();
  store.connections.set(userId, { user_id: userId, account_identifier: 'private-account@example.test', refresh_token_ciphertext: 'encrypted-token', selected_calendar_ids: ['private-calendar'], reauthorization_required: false });
  const secondUser = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const other = setup(async () => json({}), secondUser);
  other.store.connections.set(userId, store.connections.get(userId));

  const status = await other.handler(userPost('status'));
  assert.deepEqual(await status.json(), { connected: false, accountIdentifier: null, selectedCalendarIds: [], reauthorizationRequired: false });
  const disconnected = await other.handler(userPost('disconnect'));
  assert.equal((await disconnected.json()).disconnected, true);
  assert.deepEqual(other.store.connections.get(userId), store.connections.get(userId));
});

test('OAuth cancellation consumes state and returns to settings without provider access', async () => {
  const fetchImpl = googleFetch();
  const { handler } = setup(fetchImpl);
  const start = await handler(userPost('connect'));
  const authorization = new URL((await start.json()).authorizationUrl);
  const cancellationUrl = 'https://project.example.test/functions/v1/google-calendar/callback?' + new URLSearchParams({ state: authorization.searchParams.get('state'), error: 'access_denied' });
  const cancelled = await handler(new Request(cancellationUrl));
  assert.equal(cancelled.status, 303);
  assert.equal(cancelled.headers.get('location'), 'https://example.test/cboard/account?google-calendar=cancelled');
  assert.equal(fetchImpl.requests.length, 0);
});

test('Google Calendar CORS answers local and denied preflights explicitly', async () => {
  const localEnv = key => key === 'GOOGLE_APP_ORIGINS' ? 'https://example.test,http://localhost:5173' : env(key);
  const { handler } = setup(async () => json({}), userId, localEnv);
  const allowed = await handler(new Request('https://project.example.test/functions/v1/google-calendar', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,apikey,content-type' } }));
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const denied = await handler(new Request('https://project.example.test/functions/v1/google-calendar', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});

test('Google Calendar returns the exact bounded-range error with CORS headers', async () => {
  const fetchImpl = googleFetch();
  const { handler } = setup(fetchImpl);
  const start = await handler(userPost('connect'));
  const authorization = new URL((await start.json()).authorizationUrl);
  await handler(new Request('https://project.example.test/functions/v1/google-calendar/callback?' + new URLSearchParams({ state: authorization.searchParams.get('state'), code: 'authorization-code' })));
  const response = await handler(userPost('events', { startAt: '2025-11-23T00:00:00Z', endAt: '2026-11-24T00:00:00Z' }));
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://example.test');
  assert.deepEqual(await response.json(), { error: 'Choose a valid calendar range of up to nine days.' });
});

test('Google Calendar malformed JSON and unauthenticated calls include allowed-origin CORS headers', async () => {
  const { handler } = setup();
  const malformed = await handler(new Request('https://project.example.test/functions/v1/google-calendar', { method: 'POST', headers: { origin: 'https://example.test', authorization: 'Bearer user-jwt', 'content-type': 'application/json' }, body: '{' }));
  assert.equal(malformed.status, 400);
  assert.equal(malformed.headers.get('access-control-allow-origin'), 'https://example.test');
  const request = userPost('status');
  const headers = new Headers(request.headers); headers.delete('authorization');
  const unauthorized = await handler(new Request(request, { headers }));
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get('access-control-allow-origin'), 'https://example.test');
});