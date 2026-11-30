import { decryptToken, encryptToken, randomValue, sha256 } from '../google-calendar/handler.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const MAX_MESSAGES = 12;
const MAX_SNIPPET = 400;

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}

function configValue(env, key) {
  const raw = env(key);
  if (typeof raw !== 'string') return '';
  let value = raw.trim();
  const quote = value[0];
  if ((quote === '"' || quote === "'") && value.endsWith(quote)) value = value.slice(1, -1).trim();
  return value;
}

function gmailConfig(env) {
  const clientId = configValue(env, 'GMAIL_CLIENT_ID'), clientSecret = configValue(env, 'GMAIL_CLIENT_SECRET');
  const redirectUri = configValue(env, 'GMAIL_REDIRECT_URI'), keyValue = configValue(env, 'GMAIL_TOKEN_ENCRYPTION_KEY');
  if (!clientId || !clientSecret || !redirectUri || !keyValue) throw new Error('Gmail server configuration is incomplete.');
  const redirect = new URL(redirectUri);
  if (redirect.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(redirect.hostname)) throw new Error('Gmail callback must use HTTPS.');
  let encryptionKey;
  try { encryptionKey = Uint8Array.from(atob(keyValue), ch => ch.charCodeAt(0)); } catch { throw new Error('Gmail encryption key is invalid.'); }
  if (encryptionKey.length !== 32) throw new Error('Gmail encryption key must contain 32 bytes.');
  const returnUrl = new URL(configValue(env, 'GMAIL_APP_RETURN_URL'));
  if (!['https:', 'http:'].includes(returnUrl.protocol) || (returnUrl.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(returnUrl.hostname)) || returnUrl.username || returnUrl.password || returnUrl.search || returnUrl.hash) throw new Error('Gmail return URL is invalid.');
  return { clientId, clientSecret, redirectUri, encryptionKey, returnUrl };
}

function responseHeaders(request, env) {
  const headers = { 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS', 'cache-control': 'no-store', vary: 'Origin' };
  const origin = request.headers.get('origin');
  const origins = configValue(env, 'GMAIL_APP_ORIGINS').split(',').map(value => value.trim()).filter(Boolean);
  if (origin && origins.includes(origin)) headers['access-control-allow-origin'] = origin;
  return { headers, origin, origins };
}

async function authenticatedUser(request, createClient, env) {
  const bearer = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1];
  const url = env('SUPABASE_URL'), anon = env('SUPABASE_ANON_KEY');
  if (!bearer || !url || !anon) return null;
  const client = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.getUser();
  return error || !data?.user?.id ? null : data.user;
}

function adminClient(createClient, env) {
  const url = env('SUPABASE_URL'), secret = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !secret) throw new Error('Gmail connection storage is unavailable.');
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function readConnection(admin, userId) {
  const result = await admin.from('gmail_connections').select('user_id,account_email,refresh_token_ciphertext,reauthorization_required').eq('user_id', userId).maybeSingle();
  if (result.error) throw result.error;
  return result.data || null;
}

async function beginConnect(admin, userId, env, now) {
  const config = gmailConfig(env), state = randomValue(32), verifier = randomValue(48);
  const challenge = await sha256(verifier);
  const saved = await admin.from('gmail_oauth_states').upsert({ user_id: userId, state_hash: await sha256(state), code_verifier: verifier, expires_at: new Date(now().getTime() + 5 * 60_000).toISOString(), consumed_at: null }, { onConflict: 'user_id' });
  if (saved.error) throw saved.error;
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code', scope: GMAIL_SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' }).toString();
  return { authorizationUrl: url.toString() };
}

async function exchangeCode(code, verifier, config, fetchImpl) {
  const result = await fetchImpl(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: 'authorization_code', code_verifier: verifier }), signal: AbortSignal.timeout(10000) });
  const tokens = await result.json().catch(() => null);
  if (!result.ok || !tokens?.access_token || !tokens?.refresh_token || !String(tokens.scope || '').split(' ').includes(GMAIL_SCOPE)) throw new Error('Google did not grant the read-only Gmail permission required by CBoard.');
  return tokens;
}

async function googleRequest(url, accessToken, fetchImpl, options = {}) {
  const result = await fetchImpl(url, { ...options, headers: { accept: 'application/json', authorization: `Bearer ${accessToken}`, ...(options.headers || {}) }, signal: AbortSignal.timeout(10000) });
  if (result.status === 401) throw Object.assign(new Error('Gmail access expired. Reconnect Gmail.'), { reconnectRequired: true });
  if (result.status === 429) throw Object.assign(new Error('Gmail is rate limiting requests. Try again shortly.'), { status: 429 });
  if (!result.ok) throw Object.assign(new Error('Gmail could not complete the request.'), { status: result.status });
  return result.json();
}

async function accessToken(admin, userId, config, fetchImpl) {
  const connection = await readConnection(admin, userId);
  if (!connection) return { connection: null, token: null };
  if (connection.reauthorization_required) throw Object.assign(new Error('Reconnect Gmail to continue.'), { reconnectRequired: true });
  const refreshToken = await decryptToken(connection.refresh_token_ciphertext, config);
  const response = await fetchImpl(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }), signal: AbortSignal.timeout(10000) });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.access_token) {
    if (body?.error === 'invalid_grant') {
      await admin.from('gmail_connections').update({ reauthorization_required: true, updated_at: new Date().toISOString() }).eq('user_id', userId);
      throw Object.assign(new Error('Reconnect Gmail to continue.'), { reconnectRequired: true });
    }
    throw new Error('Gmail is temporarily unavailable. Try again shortly.');
  }
  if (body.refresh_token) {
    const cipher = await encryptToken(body.refresh_token, config);
    const saved = await admin.from('gmail_connections').update({ refresh_token_ciphertext: cipher, updated_at: new Date().toISOString() }).eq('user_id', userId);
    if (saved.error) throw saved.error;
  }
  return { connection, token: body.access_token };
}

function headerValue(headers, name) {
  const item = (Array.isArray(headers) ? headers : []).find(header => String(header?.name || '').toLowerCase() === name.toLowerCase());
  return typeof item?.value === 'string' ? item.value.replace(/[\r\n\0]/g, ' ').trim().slice(0, 500) : '';
}

function cleanMessage(row, accountEmail = "") {
  if (!row || typeof row.id !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(row.id)) return null;
  const headers = row.payload?.headers;
  const date = Number(row.internalDate);
  if (!Number.isFinite(date) || date <= 0) return null;
  return {
    id: row.id,
    sender: headerValue(headers, 'from') || 'Unknown sender',
    subject: headerValue(headers, 'subject') || '(No subject)',
    receivedAt: new Date(date).toISOString(),
    snippet: String(row.snippet || '').replace(/[\r\n\0]/g, ' ').slice(0, MAX_SNIPPET),
    labels: (Array.isArray(row.labelIds) ? row.labelIds : []).filter(label => ['INBOX', 'UNREAD', 'IMPORTANT', 'STARRED'].includes(label)),
    gmailUrl: `https://mail.google.com/mail/u/0/?authuser=${encodeURIComponent(accountEmail)}#all/${encodeURIComponent(row.id)}`,
  };
}

async function listInbox(token, fetchImpl, accountEmail = "") {
  const query = new URL(`${API_URL}/messages`);
  query.search = new URLSearchParams({ maxResults: String(MAX_MESSAGES), q: 'in:inbox newer_than:30d -in:spam -in:trash -category:promotions -category:social -category:forums' }).toString();
  const listed = await googleRequest(query, token, fetchImpl);
  const ids = (Array.isArray(listed.messages) ? listed.messages : []).slice(0, MAX_MESSAGES).map(row => row?.id).filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,512}$/.test(id));
  const results = [];
  for (let index = 0; index < ids.length; index += 4) {
    const group = await Promise.all(ids.slice(index, index + 4).map(id => googleRequest(`${API_URL}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Reply-To`, token, fetchImpl)));
    results.push(...group);
  }
  return results.map(row => cleanMessage(row, accountEmail)).filter(Boolean).sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
}

export function createGmailHandler({ createClient, env = key => Deno.env.get(key), fetchImpl = fetch, now = () => new Date() }) {
  return async request => {
    const { headers, origin, origins } = responseHeaders(request, env);
    const path = new URL(request.url).pathname;
    if (request.method === 'OPTIONS') return origin && !origins.includes(origin) ? json(403, { error: 'This app origin is not allowed.' }) : new Response(null, { status: 204, headers });
    if (path.endsWith('/callback')) return callback(request, headers);
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' }, headers);
    if (!origin || !origins.includes(origin)) return json(403, { error: 'This app origin is not allowed.' }, headers);
    let body;
    try { body = await request.json(); } catch { return json(400, { error: 'Invalid Gmail request.' }, headers); }
    const user = await authenticatedUser(request, createClient, env);
    if (!user) return json(401, { error: 'Sign in to use Gmail.' }, headers);
    let admin;
    try {
      admin = adminClient(createClient, env);
      if (body.action === 'connect') return json(200, await beginConnect(admin, user.id, env, now), headers);
      if (body.action === 'status') {
        const connection = await readConnection(admin, user.id);
        return json(200, { connected: Boolean(connection), accountEmail: connection?.account_email || null, reauthorizationRequired: Boolean(connection?.reauthorization_required) }, headers);
      }
      if (body.action === 'disconnect') return json(200, await disconnect(admin, user.id), headers);
      if (body.action !== 'inbox') return json(400, { error: 'Unsupported Gmail action.' }, headers);
      const config = gmailConfig(env), { connection, token } = await accessToken(admin, user.id, config, fetchImpl);
      if (!connection) return json(200, { connected: false, messages: [] }, headers);
      const messages = await listInbox(token, fetchImpl, connection.account_email);
      return json(200, { connected: true, accountEmail: connection.account_email, messages }, headers);
    } catch (error) {
      if (error?.reconnectRequired) return json(200, { connected: true, reauthorizationRequired: true, error: 'Reconnect Gmail to continue.', messages: [] }, headers);
      const status = error?.status === 429 ? 429 : error?.status === 400 ? 400 : 502;
      return json(status, { error: error?.message || 'Gmail is temporarily unavailable. Try again shortly.' }, headers);
    }

    async function callback(req, callbackHeaders) {
      const query = new URL(req.url).searchParams, state = query.get('state'), code = query.get('code');
      if (!state || state.length < 40 || state.length > 128) return new Response('Invalid or expired Gmail authorization. Return to CBoard and try again.', { status: 400, headers: callbackHeaders });
      let config, admin;
      try { config = gmailConfig(env); admin = adminClient(createClient, env); } catch { return new Response('Gmail is not configured.', { status: 503, headers: callbackHeaders }); }
      let stateHash;
      try { stateHash = await sha256(state); } catch { return new Response('Invalid Gmail authorization.', { status: 400, headers: callbackHeaders }); }
      const consumed = await admin.from('gmail_oauth_states').update({ consumed_at: now().toISOString() }).eq('state_hash', stateHash).is('consumed_at', null).gt('expires_at', now().toISOString()).select('user_id,code_verifier').maybeSingle();
      if (consumed.error || !consumed.data) return new Response('Invalid, expired, or already used Gmail authorization. Return to CBoard and try again.', { status: 400, headers: callbackHeaders });
      const destination = config.returnUrl;
      if (query.has('error') || !code) { destination.searchParams.set('gmail', 'cancelled'); return Response.redirect(destination.toString(), 303); }
      try {
        const tokens = await exchangeCode(code, consumed.data.code_verifier, config, fetchImpl);
        const profile = await googleRequest(`${API_URL}/profile`, tokens.access_token, fetchImpl);
        const email = String(profile.emailAddress || '').trim().slice(0, 320);
        if (!email || !email.includes('@')) throw new Error('Google did not return a Gmail account address.');
        const ciphertext = await encryptToken(tokens.refresh_token, config);
        const saved = await admin.from('gmail_connections').upsert({ user_id: consumed.data.user_id, account_email: email, refresh_token_ciphertext: ciphertext, reauthorization_required: false, updated_at: now().toISOString() }, { onConflict: 'user_id' });
        if (saved.error) throw saved.error;
        destination.searchParams.set('gmail', 'connected');
        return Response.redirect(destination.toString(), 303);
      } catch {
        destination.searchParams.set('gmail', 'error');
        return Response.redirect(destination.toString(), 303);
      }
    }

    async function disconnect(adminClientValue, userId) {
      const deletedStates = await adminClientValue.from('gmail_oauth_states').delete().eq('user_id', userId);
      if (deletedStates.error) throw deletedStates.error;
      const removed = await adminClientValue.from('gmail_connections').delete().eq('user_id', userId);
      if (removed.error) throw removed.error;
      return { disconnected: true, providerRevocationRequested: false, providerRevocationSkipped: true };
    }
  };
}

export { cleanMessage, listInbox, GMAIL_SCOPE, MAX_MESSAGES };
