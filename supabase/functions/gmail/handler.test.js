import test from 'node:test';
import assert from 'node:assert/strict';
import { createGmailHandler, GMAIL_SCOPE, MAX_MESSAGES } from './handler.js';
import { encryptToken } from '../google-calendar/handler.js';

const ownerA = '11111111-2222-4333-8444-555555555555';
const ownerB = '99999999-8888-4777-8666-555555555555';
const envValues = {
  SUPABASE_URL: 'https://project.example.test', SUPABASE_ANON_KEY: 'anon-test', SUPABASE_SERVICE_ROLE_KEY: 'server-key-test',
  GMAIL_CLIENT_ID: 'gmail-client-test', GMAIL_CLIENT_SECRET: 'gmail-secret-test',
  GMAIL_REDIRECT_URI: 'https://project.example.test/functions/v1/gmail/callback',
  GMAIL_APP_RETURN_URL: 'https://example.test/cboard/account', GMAIL_APP_ORIGINS: 'https://example.test,http://localhost:5173',
  GMAIL_TOKEN_ENCRYPTION_KEY: btoa('12345678901234567890123456789012'),
};
const env = key => envValues[key];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function makeStore() {
  const states = new Map(), connections = new Map();
  const admin = { from(table) {
    const store = table === 'gmail_oauth_states' ? states : connections;
    let operation = 'select', values = null, filters = [];
    const query = {
      select() { return query; },
      upsert(value) { operation = 'upsert'; values = value; return query; },
      update(value) { operation = 'update'; values = value; return query; },
      delete() { operation = 'delete'; return query; },
      eq(key, value) { filters.push([key, value]); return query; },
      is(key, value) { filters.push([key, value]); return query; },
      gt(key, value) { filters.push([key, value]); return query; },
      maybeSingle() { return execute(true); },
      then(resolve, reject) { return execute(false).then(resolve, reject); },
    };
    function execute(single) {
      if (operation === 'upsert') {
        const saved = { ...(store.get(values.user_id) || {}), ...values };
        store.set(saved.user_id, saved);
        return Promise.resolve({ data: single ? saved : null, error: null });
      }
      const row = [...store.values()].find(candidate => filters.every(([key, value]) => {
        if (key === 'consumed_at' && value === null) return candidate.consumed_at == null;
        if (key === 'expires_at') return candidate.expires_at > value;
        return candidate[key] === value;
      })) || null;
      if (!row) return Promise.resolve({ data: single ? null : null, error: null });
      if (operation === 'update') Object.assign(row, values);
      if (operation === 'delete') store.delete(row.user_id);
      return Promise.resolve({ data: single ? row : null, error: null });
    }
    return query;
  } };
  return { states, connections, admin };
}

function setup(fetchImpl = async () => json({}), authenticatedUserId = ownerA, sharedStore = null, functionEnv = env) {
  const store = sharedStore || makeStore();
  const createClient = (_url, key) => key === 'anon-test'
    ? { auth: { getUser: async () => ({ data: { user: { id: authenticatedUserId } }, error: null }) } }
    : store.admin;
  return { store, handler: createGmailHandler({ createClient, env: functionEnv, fetchImpl, now: () => new Date('2026-11-24T12:00:00Z') }) };
}

function post(action, owner = ownerA) {
  return new Request('https://project.example.test/functions/v1/gmail', {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', authorization: 'Bearer user-' + owner, 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
  });
}

function providerFetch({ invalidGrant = false } = {}) {
  const requests = [];
  const fetchImpl = async (input, options = {}) => {
    const url = new URL(input); requests.push({ url, options });
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/token') {
      const form = new URLSearchParams(options.body);
      if (form.get('grant_type') === 'authorization_code') return json({ access_token: 'access-secret', refresh_token: 'refresh-secret', scope: GMAIL_SCOPE });
      if (invalidGrant) return json({ error: 'invalid_grant' }, 400);
      return json({ access_token: 'new-access-token', expires_in: 3600 });
    }
    if (url.pathname.endsWith('/users/me/profile')) return json({ emailAddress: 'connected@example.test', messagesTotal: 12500, threadsTotal: 7000 });
    if (url.pathname.endsWith('/users/me/messages')) return json({ messages: Array.from({ length: 30 }, (_, index) => ({ id: 'message-' + index })) });
    if (url.pathname.includes('/users/me/messages/')) {
      const id = url.pathname.split('/').at(-1);
      return json({ id, internalDate: '1795521600000', snippet: '<b>Invoice due</b> this month', labelIds: ['INBOX', 'IMPORTANT'], payload: { headers: [
        { name: 'From', value: 'Clinic <clinic@example.test>' },
        { name: 'Subject', value: 'Appointment invoice due' },
        { name: 'Date', value: 'Tue, 24 Nov 2026 12:00:00 +0000' },
      ] } });
    }
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/revoke') return new Response('', { status: 200 });
    throw new Error('Unexpected Gmail API call: ' + url.toString());
  };
  return Object.assign(fetchImpl, { requests });
}

test('Gmail preflight allows only exact origins and authenticated requests retain CORS headers', async () => {
  const { handler } = setup();
  const allowed = await handler(new Request('https://project.example.test/functions/v1/gmail', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173' } }));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const denied = await handler(new Request('https://project.example.test/functions/v1/gmail', { method: 'OPTIONS', headers: { origin: 'http://localhost:51730' } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  const unauthenticated = await handler(new Request('https://project.example.test/functions/v1/gmail', { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: '{"action":"inbox"}' }));
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.headers.get('access-control-allow-origin'), 'http://localhost:5173');
});

test('Gmail OAuth requests only Gmail readonly with PKCE and binds single-use state to CBoard owner', async () => {
  const { handler, store } = setup();
  const response = await handler(post('connect'));
  const result = await response.json(), authorization = new URL(result.authorizationUrl);
  assert.equal(response.status, 200);
  assert.equal(authorization.origin, 'https://accounts.google.com');
  assert.equal(authorization.searchParams.get('scope'), GMAIL_SCOPE);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(store.states.get(ownerA).user_id, ownerA);
  assert.notEqual(store.states.get(ownerA).state_hash, authorization.searchParams.get('state'));
  assert.doesNotMatch(JSON.stringify(result), /refresh_token|access-secret/);
});

test('Gmail OAuth trims whitespace and matching quotes from server configuration', async () => {
  const quoted = {
    ...envValues,
    GMAIL_CLIENT_ID: ` "${envValues.GMAIL_CLIENT_ID}" `,
    GMAIL_CLIENT_SECRET: ` '${envValues.GMAIL_CLIENT_SECRET}' `,
    GMAIL_REDIRECT_URI: ` "${envValues.GMAIL_REDIRECT_URI}" `,
    GMAIL_TOKEN_ENCRYPTION_KEY: ` "${envValues.GMAIL_TOKEN_ENCRYPTION_KEY}" `,
    GMAIL_APP_RETURN_URL: ` "${envValues.GMAIL_APP_RETURN_URL}" `,
  };
  const functionEnv = key => quoted[key];
  const { handler } = setup(undefined, ownerA, null, functionEnv);
  const response = await handler(post('connect'));
  const result = await response.json();
  const authorization = new URL(result.authorizationUrl);
  assert.equal(response.status, 200);
  assert.equal(authorization.searchParams.get('client_id'), envValues.GMAIL_CLIENT_ID);
  assert.equal(authorization.searchParams.get('redirect_uri'), envValues.GMAIL_REDIRECT_URI);
  assert.doesNotMatch(JSON.stringify(result), /gmail-secret-test/);
});
test('Gmail OAuth cancellation consumes state and returns to account settings', async () => {
  const { handler, store } = setup();
  const start = await (await handler(post('connect'))).json();
  const authorization = new URL(start.authorizationUrl), state = authorization.searchParams.get('state');
  const callback = await handler(new Request('https://project.example.test/functions/v1/gmail/callback?error=access_denied&state=' + state));
  assert.equal(callback.status, 303);
  assert.match(callback.headers.get('location'), /gmail=cancelled/);
  assert.ok(store.states.get(ownerA).consumed_at);
  assert.equal(store.connections.size, 0);
});

test('Gmail callback encrypts credentials, stores only the account and reads bounded metadata', async () => {
  const fetchImpl = providerFetch(), { handler, store } = setup(fetchImpl);
  const start = await (await handler(post('connect'))).json();
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  const callback = await handler(new Request('https://project.example.test/functions/v1/gmail/callback?code=auth-code&state=' + state));
  assert.equal(callback.status, 303);
  assert.match(callback.headers.get('location'), /gmail=connected/);
  const connection = store.connections.get(ownerA);
  assert.equal(connection.account_email, 'connected@example.test');
  assert.notEqual(connection.refresh_token_ciphertext, 'refresh-secret');
  const inbox = await handler(post('inbox'));
  const body = await inbox.json();
  assert.equal(body.messages.length, MAX_MESSAGES);
  assert.match(body.messages[0].gmailUrl, /authuser=connected%40example.test/);
  assert.equal(body.messages[0].sender, 'Clinic <clinic@example.test>');
  assert.equal(body.messages[0].snippet, '<b>Invoice due</b> this month');
  assert.ok(fetchImpl.requests.filter(item => item.url.hostname === 'gmail.googleapis.com' && item.url.pathname.includes('/messages/')).every(item => item.url.searchParams.get('format') === 'metadata'));
  assert.equal(fetchImpl.requests.some(item => item.url.hostname === 'gmail.googleapis.com' && item.options.method && item.options.method !== 'GET'), false);
  const replay = await handler(new Request('https://project.example.test/functions/v1/gmail/callback?code=auth-code&state=' + state));
  assert.equal(replay.status, 400);
});

test('Gmail connection cannot be read or disconnected by another CBoard account', async () => {
  const fetchImpl = providerFetch(), ownerSetup = setup(fetchImpl);
  const start = await (await ownerSetup.handler(post('connect'))).json();
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  await ownerSetup.handler(new Request('https://project.example.test/functions/v1/gmail/callback?code=auth-code&state=' + state));
  const other = setup(fetchImpl, ownerB, ownerSetup.store);
  const status = await other.handler(post('status', ownerB));
  assert.deepEqual(await status.json(), { connected: false, accountEmail: null, reauthorizationRequired: false });
  const result = await other.handler(post('disconnect', ownerB));
  assert.equal((await result.json()).disconnected, true);
  assert.equal(ownerSetup.store.connections.has(ownerA), true);
});

test('Gmail disconnect removes only Gmail credentials without revoking the shared Google grant; reconnect works', async () => {
  const fetchImpl = providerFetch(), { handler, store } = setup(fetchImpl);
  const start = await (await handler(post('connect'))).json();
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  await handler(new Request('https://project.example.test/functions/v1/gmail/callback?code=auth-code&state=' + state));
  assert.equal(store.connections.has(ownerA), true);
  const providerCalls = fetchImpl.requests.length;
  const disconnected = await (await handler(post('disconnect'))).json();
  assert.deepEqual(disconnected, { disconnected: true, providerRevocationRequested: false, providerRevocationSkipped: true });
  assert.equal(store.connections.has(ownerA), false);
  assert.equal(store.states.has(ownerA), false);
  assert.equal(fetchImpl.requests.length, providerCalls);

  const reconnect = await (await handler(post('connect'))).json();
  const reconnectState = new URL(reconnect.authorizationUrl).searchParams.get('state');
  await handler(new Request('https://project.example.test/functions/v1/gmail/callback?code=auth-code&state=' + reconnectState));
  assert.equal(store.connections.has(ownerA), true);
});

test('expired Gmail authorization asks for reconnect and refreshes no email data', async () => {
  const fetchImpl = providerFetch({ invalidGrant: true }), { handler, store } = setup(fetchImpl);
  const encryptionKey = Uint8Array.from(atob(envValues.GMAIL_TOKEN_ENCRYPTION_KEY), char => char.charCodeAt(0));
  const ciphertext = await encryptToken('refresh-secret', { encryptionKey });
  store.connections.set(ownerA, { user_id: ownerA, account_email: 'connected@example.test', refresh_token_ciphertext: ciphertext, reauthorization_required: false });
  const response = await handler(post('inbox')), body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.reauthorizationRequired, true);
  assert.equal(store.connections.get(ownerA).reauthorization_required, true);
});
