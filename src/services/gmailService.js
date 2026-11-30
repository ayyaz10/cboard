import { requireSupabase } from '../lib/supabaseClient.js';

const CACHE_TTL_MS = 60_000;
export class GmailServiceError extends Error {
  constructor(message, code = 'GMAIL_ERROR') { super(message); this.name = 'GmailServiceError'; this.code = code; }
}

export function createGmailInboxLoader({ request, now = () => Date.now(), ttlMs = CACHE_TTL_MS }) {
  const cache = new Map(), pending = new Map(), generations = new Map();
  return {
    async load(userId, force = false) {
      if (typeof userId !== 'string' || !userId) throw new TypeError('A signed-in account is required to load Gmail.');
      const key = userId, generation = generations.get(key) || 0, current = cache.get(key);
      if (!force && current && now() - current.savedAt < ttlMs) return current.data;
      if (!force && pending.has(key)) return pending.get(key);
      const operation = Promise.resolve().then(() => request(userId)).then(data => {
        if (!data || typeof data !== 'object' || !Array.isArray(data.messages)) throw new GmailServiceError('Gmail returned an invalid inbox response.');
        const safe = {
          connected: data.connected === true,
          accountEmail: typeof data.accountEmail === 'string' ? data.accountEmail.slice(0, 320) : null,
          reauthorizationRequired: data.reauthorizationRequired === true,
          error: typeof data.error === 'string' ? data.error.slice(0, 240) : '',
          messages: data.messages.slice(0, 12).filter(message => message && typeof message.id === 'string').map(message => ({
            id: message.id.slice(0, 512), sender: String(message.sender || 'Unknown sender').slice(0, 500),
            subject: String(message.subject || '(No subject)').slice(0, 500), receivedAt: String(message.receivedAt || ''),
            snippet: String(message.snippet || '').slice(0, 400),
            labels: Array.isArray(message.labels) ? message.labels.filter(label => typeof label === 'string').slice(0, 8) : [],
            gmailUrl: typeof message.gmailUrl === 'string' && message.gmailUrl.startsWith('https://mail.google.com/mail/') ? message.gmailUrl : '',
          })),
        };
        if ((generations.get(key) || 0) === generation) cache.set(key, { data: safe, savedAt: now() });
        return safe;
      }).finally(() => { if (pending.get(key) === operation) pending.delete(key); });
      pending.set(key, operation);
      return operation;
    },
    clear(userId) {
      if (userId) { cache.delete(userId); pending.delete(userId); generations.set(userId, (generations.get(userId) || 0) + 1); }
      else {
        cache.clear(); pending.clear();
        for (const key of generations.keys()) generations.set(key, generations.get(key) + 1);
      }
    },
  };
}

async function invokeGmail(action) {
  if (!['connect', 'status', 'inbox', 'disconnect'].includes(action)) throw new TypeError('Gmail action is invalid.');
  const result = await requireSupabase().functions.invoke('gmail', { body: { action } });
  if (result.error) {
    const context = result.error.context;
    if (context instanceof Response) {
      try { const body = await context.clone().json(); if (typeof body?.error === 'string') throw new GmailServiceError(body.error); } catch (error) { if (error instanceof GmailServiceError) throw error; }
    }
    throw new GmailServiceError(result.error.message || 'Gmail is temporarily unavailable. Try again shortly.');
  }
  if (!result.data || result.data.error) throw new GmailServiceError(result.data?.error || 'Gmail returned an invalid response.');
  return result.data;
}

const inboxLoader = createGmailInboxLoader({ request: () => invokeGmail('inbox') });
export const gmailRequest = invokeGmail;
export const loadGmailInbox = (userId, force = false) => inboxLoader.load(userId, force);
export function clearGmailCache(userId) { inboxLoader.clear(userId); }
