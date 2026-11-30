const encoder = new TextEncoder();
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_API = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/calendar.calendarlist.readonly', 'https://www.googleapis.com/auth/calendar.events.readonly'];
const MAX_SELECTED_CALENDARS = 5;
const MAX_EVENTS_PER_CALENDAR = 500;
const MAX_CALENDAR_PAGES = 5;
const MAX_RANGE_MS = 9 * 24 * 60 * 60 * 1000;

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}

function b64url(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function fromB64url(value) { return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)), ch => ch.charCodeAt(0)); }
export function randomValue(length = 32) { const bytes = crypto.getRandomValues(new Uint8Array(length)); return b64url(bytes); }
export async function sha256(value) { return b64url(await crypto.subtle.digest('SHA-256', encoder.encode(value))); }

function appReturnUrl(env, result) {
  const raw = env('GOOGLE_APP_RETURN_URL');
  if (!raw) throw new Error('Google Calendar return URL is not configured.');
  const url = new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol) || (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) || url.username || url.password || url.search || url.hash) throw new Error('Google Calendar return URL is invalid.');
  url.searchParams.set('google-calendar', result);
  return url.toString();
}

function configuration(env) {
  const clientId = env('GOOGLE_CLIENT_ID');
  const clientSecret = env('GOOGLE_CLIENT_SECRET');
  const redirectUri = env('GOOGLE_REDIRECT_URI');
  const keyValue = env('GOOGLE_TOKEN_ENCRYPTION_KEY');
  if (!clientId || !clientSecret || !redirectUri || !keyValue) throw new Error('Google Calendar server configuration is incomplete.');
  const redirect = new URL(redirectUri);
  if (redirect.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(redirect.hostname)) throw new Error('Google Calendar callback must use HTTPS.');
  let key;
  try { key = Uint8Array.from(atob(keyValue), ch => ch.charCodeAt(0)); } catch { throw new Error('Google Calendar encryption key is invalid.'); }
  if (key.length !== 32) throw new Error('Google Calendar encryption key must contain 32 bytes.');
  return { clientId, clientSecret, redirectUri, encryptionKey: key };
}

async function cryptoKey(config) { return crypto.subtle.importKey('raw', config.encryptionKey, 'AES-GCM', false, ['encrypt', 'decrypt']); }
export async function encryptToken(token, config) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(config), encoder.encode(token));
  return `v1.${b64url(iv)}.${b64url(ciphertext)}`;
}
export async function decryptToken(value, config) {
  const [version, iv, ciphertext] = String(value || '').split('.');
  if (version !== 'v1' || !iv || !ciphertext) throw new Error('Stored Google Calendar credentials cannot be read.');
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, await cryptoKey(config), fromB64url(ciphertext));
  return new TextDecoder().decode(clear);
}

function validInstant(value) { return typeof value === 'string' && value.length <= 40 && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(Date.parse(value)); }
function safeExternalUrl(value, hosts = null) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (hosts && !hosts.has(url.hostname))) return null;
    return url.toString();
  } catch { return null; }
}

export function projectGoogleEvent(event, calendar) {
  if (!event || event.status === 'cancelled' || typeof event.id !== 'string' || !event.id || event.id.length > 512) return null;
  const startDate = typeof event.start?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(event.start.date) ? event.start.date : null;
  const endDate = typeof event.end?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(event.end.date) ? event.end.date : null;
  const allDay = Boolean(startDate && endDate);
  const startAt = allDay ? null : validInstant(event.start?.dateTime) ? new Date(event.start.dateTime).toISOString() : null;
  const endAt = allDay ? null : validInstant(event.end?.dateTime) ? new Date(event.end.dateTime).toISOString() : null;
  if (allDay ? endDate <= startDate : !startAt || !endAt || Date.parse(endAt) <= Date.parse(startAt)) return null;
  const video = event.conferenceData?.entryPoints?.find(entry => entry.entryPointType === 'video' && safeExternalUrl(entry.uri));
  const meetingUrl = video ? safeExternalUrl(video.uri) : null;
  const googleUrl = safeExternalUrl(event.htmlLink, new Set(['calendar.google.com', 'www.google.com']));
  return {
    id: event.id,
    calendarId: calendar.id,
    calendarName: String(calendar.summary || calendar.id).slice(0, 120),
    title: String(event.summary || 'Untitled event').slice(0, 200),
    startAt,
    endAt,
    allDayStartDate: startDate,
    allDayEndDate: endDate,
    timeZone: String(event.start?.timeZone || '').slice(0, 100) || null,
    location: String(event.location || '').slice(0, 300) || null,
    meetingUrl,
    googleUrl,
    source: 'google-calendar',
  };
}

function responseHeaders(request, env) {
  const headers = { 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS', 'cache-control': 'no-store' };
  const origin = request.headers.get('origin');
  const allowed = (env('GOOGLE_APP_ORIGINS') || '').split(',').map(value => value.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) { headers['access-control-allow-origin'] = origin; headers.vary = 'Origin'; }
  return { headers, origin, allowed };
}

async function googleJson(url, accessToken, fetchImpl, { params = null, maxRetries = 1 } = {}) {
  const target = new URL(url);
  if (params) for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') target.searchParams.set(key, String(value));
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const result = await fetchImpl(target, { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (result.ok) return result.json();
    if (result.status === 401) throw Object.assign(new Error('Google Calendar authorization expired.'), { providerStatus: 401 });
    if (attempt < maxRetries && (result.status === 429 || result.status >= 500)) {
      const retryAfter = Number(result.headers.get('retry-after'));
      await new Promise(resolve => setTimeout(resolve, Math.min(1500, retryAfter > 0 ? retryAfter * 1000 : 250)));
      continue;
    }
    throw Object.assign(new Error('Google Calendar could not complete the request.'), { providerStatus: result.status });
  }
  throw new Error('Google Calendar could not complete the request.');
}

async function getAuthenticatedUser(request, createClient, env) {
  const bearer = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1];
  const url = env('SUPABASE_URL'), anon = env('SUPABASE_ANON_KEY');
  if (!bearer || !url || !anon) return null;
  const client = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.getUser();
  return error || !data?.user?.id ? null : data.user;
}

function createAdmin(createClient, env) {
  const url = env('SUPABASE_URL'), secret = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !secret) throw new Error('Google Calendar server storage is unavailable.');
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function readConnection(admin, userId) {
  const result = await admin.from('google_calendar_connections').select('user_id,account_identifier,refresh_token_ciphertext,selected_calendar_ids,reauthorization_required').eq('user_id', userId).maybeSingle();
  if (result.error) throw result.error;
  return result.data || null;
}

async function getAccessToken(admin, userId, config, fetchImpl) {
  const connection = await readConnection(admin, userId);
  if (!connection) return { connection: null, accessToken: null };
  if (connection.reauthorization_required) throw Object.assign(new Error('Reconnect Google Calendar to continue.'), { reconnectRequired: true });
  const refreshToken = await decryptToken(connection.refresh_token_ciphertext, config);
  const response = await fetchImpl(GOOGLE_TOKEN, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    if (payload?.error === 'invalid_grant') {
      await admin.from('google_calendar_connections').update({ reauthorization_required: true, updated_at: new Date().toISOString() }).eq('user_id', userId);
      throw Object.assign(new Error('Reconnect Google Calendar to continue.'), { reconnectRequired: true });
    }
    throw new Error('Google Calendar is temporarily unavailable.');
  }
  if (payload.refresh_token) {
    const encrypted = await encryptToken(payload.refresh_token, config);
    const saved = await admin.from('google_calendar_connections').update({ refresh_token_ciphertext: encrypted, updated_at: new Date().toISOString() }).eq('user_id', userId);
    if (saved.error) throw saved.error;
  }
  return { connection, accessToken: payload.access_token };
}

async function exchangeCode(code, verifier, config, fetchImpl) {
  const response = await fetchImpl(GOOGLE_TOKEN, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: 'authorization_code', code_verifier: verifier }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Google authorization could not be completed.');
  const tokens = await response.json();
  const scopes = String(tokens.scope || '').split(' ').filter(Boolean);
  if (!tokens.access_token || !tokens.refresh_token || GOOGLE_SCOPES.some(scope => !scopes.includes(scope))) throw new Error('Google did not grant the read-only Calendar permissions required by CBoard.');
  return tokens;
}

async function listGoogleCalendars(accessToken, fetchImpl) {
  const calendars = [];
  let pageToken = null;
  for (let page = 0; page < MAX_CALENDAR_PAGES; page += 1) {
    const result = await googleJson(`${GOOGLE_API}/users/me/calendarList`, accessToken, fetchImpl, { params: { maxResults: 250, showHidden: false, pageToken } });
    for (const row of Array.isArray(result.items) ? result.items : []) {
      if (!row?.id || row.deleted || !['owner', 'writer', 'reader', 'freeBusyReader'].includes(row.accessRole)) continue;
      calendars.push({ id: String(row.id).slice(0, 512), name: String(row.summary || row.id).slice(0, 120), primary: row.primary === true, accessRole: row.accessRole });
    }
    pageToken = result.nextPageToken || null;
    if (!pageToken) break;
  }
  return calendars;
}

async function listEventsForCalendar(calendar, accessToken, startAt, endAt, fetchImpl) {
  const events = [];
  let pageToken = null;
  let truncated = false;
  const endpoint = `${GOOGLE_API}/calendars/${encodeURIComponent(calendar.id)}/events`;
  for (let page = 0; page < MAX_EVENTS_PER_CALENDAR / 250; page += 1) {
    const result = await googleJson(endpoint, accessToken, fetchImpl, { params: { maxResults: 250, timeMin: startAt, timeMax: endAt, singleEvents: true, showDeleted: false, orderBy: 'startTime', pageToken } });
    for (const item of Array.isArray(result.items) ? result.items : []) {
      const projection = projectGoogleEvent(item, calendar);
      if (projection) events.push(projection);
    }
    pageToken = result.nextPageToken || null;
    if (!pageToken) break;
    if (page === MAX_EVENTS_PER_CALENDAR / 250 - 1) truncated = true;
  }
  return { events, truncated };
}

export function createGoogleCalendarHandler({ createClient, env = key => Deno.env.get(key), fetchImpl = fetch, now = () => new Date() }) {
  return async request => {
    const { headers, origin, allowed } = responseHeaders(request, env);
    const path = new URL(request.url).pathname;
    if (request.method === 'OPTIONS') return origin && !allowed.includes(origin) ? json(403, { error: 'This app origin is not allowed.' }) : new Response('ok', { headers });
    if (path.endsWith('/callback')) return callback(request, headers);
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' }, headers);
    if (!origin || !allowed.includes(origin)) return json(403, { error: 'This app origin is not allowed.' }, headers);
    let body;
    try { body = await request.json(); } catch { return json(400, { error: 'Invalid Calendar request.' }, headers); }
    const user = await getAuthenticatedUser(request, createClient, env);
    if (!user) return json(401, { error: 'Sign in to use Google Calendar.' }, headers);
    try {
      const admin = createAdmin(createClient, env);
      if (body.action === 'connect') return json(200, await beginConnect(admin, user.id, env), headers);
      if (body.action === 'status') {
        const connection = await readConnection(admin, user.id);
        return json(200, { connected: Boolean(connection), accountIdentifier: connection?.account_identifier || null, selectedCalendarIds: Array.isArray(connection?.selected_calendar_ids) ? connection.selected_calendar_ids : [], reauthorizationRequired: Boolean(connection?.reauthorization_required) }, headers);
      }
      if (body.action === 'disconnect') return json(200, await disconnect(admin, user.id), headers);
      const config = configuration(env);
      const { connection, accessToken } = await getAccessToken(admin, user.id, config, fetchImpl);
      if (!connection) return json(200, { connected: false, events: [], calendars: [] }, headers);
      if (body.action === 'calendars') {
        const calendars = await listGoogleCalendars(accessToken, fetchImpl);
        const available = new Set(calendars.map(calendar => calendar.id));
        const selectedCalendarIds = (Array.isArray(connection.selected_calendar_ids) ? connection.selected_calendar_ids : []).filter(id => available.has(id));
        if (selectedCalendarIds.length !== (connection.selected_calendar_ids || []).length) {
          const saved = await admin.from('google_calendar_connections').update({ selected_calendar_ids: selectedCalendarIds, updated_at: now().toISOString() }).eq('user_id', user.id);
          if (saved.error) throw saved.error;
        }
        return json(200, { connected: true, calendars: calendars.map(({ id, name, primary }) => ({ id, name, primary })), selectedCalendarIds }, headers);
      }
      if (body.action === 'select-calendars') {
        const selected = body.calendarIds;
        if (!Array.isArray(selected) || selected.length > MAX_SELECTED_CALENDARS || selected.some(id => typeof id !== 'string' || !id || id.length > 512) || new Set(selected).size !== selected.length) return json(400, { error: `Choose up to ${MAX_SELECTED_CALENDARS} valid calendars.` }, headers);
        const available = await listGoogleCalendars(accessToken, fetchImpl);
        const availableIds = new Set(available.map(calendar => calendar.id));
        if (selected.some(id => !availableIds.has(id))) return json(400, { error: 'One or more selected calendars are no longer available. Refresh the calendar list.' }, headers);
        const result = await admin.from('google_calendar_connections').update({ selected_calendar_ids: selected, updated_at: now().toISOString() }).eq('user_id', user.id).select('selected_calendar_ids').maybeSingle();
        if (result.error) throw result.error;
        return json(200, { selectedCalendarIds: result.data?.selected_calendar_ids || [] }, headers);
      }
      if (body.action === 'events') {
        if (!validInstant(body.startAt) || !validInstant(body.endAt) || Date.parse(body.startAt) >= Date.parse(body.endAt) || Date.parse(body.endAt) - Date.parse(body.startAt) > MAX_RANGE_MS) return json(400, { error: 'Choose a valid calendar range of up to nine days.' }, headers);
        const selectedIds = (Array.isArray(connection.selected_calendar_ids) ? connection.selected_calendar_ids : []).slice(0, MAX_SELECTED_CALENDARS);
        if (!selectedIds.length) return json(200, { connected: true, selectedCalendarCount: 0, events: [], partial: false }, headers);
        const calendars = await listGoogleCalendars(accessToken, fetchImpl);
        const available = new Map(calendars.map(calendar => [calendar.id, calendar]));
        const selected = selectedIds.map(id => available.get(id)).filter(Boolean);
        if (selected.length !== selectedIds.length) {
          const selectedCalendarIds = selected.map(calendar => calendar.id);
          const saved = await admin.from('google_calendar_connections').update({ selected_calendar_ids: selectedCalendarIds, updated_at: now().toISOString() }).eq('user_id', user.id);
          if (saved.error) throw saved.error;
        }
        const results = await Promise.allSettled(selected.map(calendar => listEventsForCalendar(calendar, accessToken, body.startAt, body.endAt, fetchImpl)));
        if (results.some(result => result.status === 'rejected' && result.reason?.providerStatus === 401)) {
          await admin.from('google_calendar_connections').update({ reauthorization_required: true, updated_at: now().toISOString() }).eq('user_id', user.id);
          return json(200, { connected: true, reauthorizationRequired: true, error: 'Reconnect Google Calendar to continue.', events: [] }, headers);
        }
        const events = [], failed = [];
        results.forEach((result, index) => { if (result.status === 'fulfilled') events.push(...result.value.events); else failed.push(selected[index]?.name || 'a calendar'); });
        events.sort((a, b) => (a.startAt || `${a.allDayStartDate}T00:00:00Z`).localeCompare(b.startAt || `${b.allDayStartDate}T00:00:00Z`) || a.calendarId.localeCompare(b.calendarId) || a.id.localeCompare(b.id));
        return json(200, { connected: true, selectedCalendarCount: selected.length, events, partial: selected.length !== selectedIds.length || failed.length > 0 || results.some(result => result.status === 'fulfilled' && result.value.truncated), failedCalendarCount: failed.length + selectedIds.length - selected.length }, headers);
      }
      return json(400, { error: 'Unsupported Google Calendar action.' }, headers);
    } catch (error) {
      if (error?.reconnectRequired || error?.providerStatus === 401) return json(200, { connected: true, reauthorizationRequired: true, error: 'Reconnect Google Calendar to continue.', events: [] }, headers);
      const status = error?.providerStatus === 400 ? 400 : 502;
      return json(status, { error: status === 400 ? error.message : 'Google Calendar is temporarily unavailable. Try again shortly.' }, headers);
    }

    async function beginConnect(admin, userId, functionEnv) {
      const config = configuration(functionEnv);
      appReturnUrl(functionEnv, 'connected');
      const state = randomValue(32), verifier = randomValue(48);
      const challenge = await sha256(verifier);
      const inserted = await admin.from('google_calendar_oauth_states').upsert({ user_id: userId, state_hash: await sha256(state), code_verifier: verifier, expires_at: new Date(now().getTime() + 5 * 60 * 1000).toISOString(), consumed_at: null }, { onConflict: 'user_id' });
      if (inserted.error) throw inserted.error;
      const authorization = new URL(GOOGLE_AUTH);
      authorization.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code', scope: GOOGLE_SCOPES.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', include_granted_scopes: 'true', prompt: 'consent' }).toString();
      return { authorizationUrl: authorization.toString() };
    }

    async function callback(req, callbackHeaders) {
      const query = new URL(req.url).searchParams, state = query.get('state'), code = query.get('code');
      if (!state || state.length < 40 || state.length > 128) return new Response('Invalid or expired Google Calendar authorization. Return to CBoard and try again.', { status: 400, headers: callbackHeaders });
      let config, admin;
      try { config = configuration(env); admin = createAdmin(createClient, env); } catch { return new Response('Google Calendar is not configured.', { status: 503, headers: callbackHeaders }); }
      let stateHash;
      try { stateHash = await sha256(state); } catch { return new Response('Invalid Google Calendar authorization.', { status: 400, headers: callbackHeaders }); }
      const consumed = await admin.from('google_calendar_oauth_states').update({ consumed_at: now().toISOString() }).eq('state_hash', stateHash).is('consumed_at', null).gt('expires_at', now().toISOString()).select('user_id,code_verifier').maybeSingle();
      if (consumed.error || !consumed.data) return new Response('Invalid, expired, or already used Google Calendar authorization. Return to CBoard and try again.', { status: 400, headers: callbackHeaders });
      if (query.has('error') || !code) return Response.redirect(appReturnUrl(env, 'cancelled'), 303);
      try {
        const tokens = await exchangeCode(code, consumed.data.code_verifier, config, fetchImpl);
        const calendars = await listGoogleCalendars(tokens.access_token, fetchImpl);
        const primary = calendars.find(calendar => calendar.primary);
        const previous = await readConnection(admin, consumed.data.user_id);
        const refreshCiphertext = await encryptToken(tokens.refresh_token, config);
        const sameAccount = previous?.account_identifier === (primary?.id || '');
        const result = await admin.from('google_calendar_connections').upsert({
          user_id: consumed.data.user_id,
          account_identifier: primary?.id || 'Google account connected',
          refresh_token_ciphertext: refreshCiphertext,
          selected_calendar_ids: sameAccount ? previous.selected_calendar_ids : (primary ? [primary.id] : []),
          reauthorization_required: false,
          updated_at: now().toISOString(),
        }, { onConflict: 'user_id' });
        if (result.error) throw result.error;
        return Response.redirect(appReturnUrl(env, 'connected'), 303);
      } catch {
        return Response.redirect(appReturnUrl(env, 'error'), 303);
      }
    }

    async function disconnect(admin, userId) {
      const deletedStates = await admin.from('google_calendar_oauth_states').delete().eq('user_id', userId);
      if (deletedStates.error) throw deletedStates.error;
      const removed = await admin.from('google_calendar_connections').delete().eq('user_id', userId);
      if (removed.error) throw removed.error;
      return { disconnected: true, providerRevocationRequested: false, providerRevocationSkipped: true };
    }
  };
}
