import test from 'node:test';
import assert from 'node:assert/strict';
import { createGmailInboxLoader } from './gmailService.js';

test('Gmail inbox cache deduplicates concurrent loads and scopes cache per account', async () => {
  let now = 100, calls = 0;
  const resolvers = new Map();
  const loader = createGmailInboxLoader({ now: () => now, ttlMs: 50, request: userId => { calls += 1; return new Promise(resolve => resolvers.set(userId, resolve)); } });
  const first = loader.load('user-a'), deduplicated = loader.load('user-a'), other = loader.load('user-b');
  await Promise.resolve();
  assert.equal(calls, 2);
  resolvers.get('user-a')({ connected: true, messages: [] });
  resolvers.get('user-b')({ connected: true, accountEmail: 'b@example.test', messages: [] });
  await Promise.all([first, deduplicated, other]);
  assert.equal((await loader.load('user-a')).connected, true);
  assert.equal((await loader.load('user-b')).accountEmail, 'b@example.test');
  assert.equal(calls, 2);
});

test('Gmail inbox data is refreshed after the short cache expires and cleared on account exit', async () => {
  let now = 100, calls = 0;
  const loader = createGmailInboxLoader({ now: () => now, ttlMs: 50, request: async userId => ({ connected: true, messages: [{ id: String(++calls), snippet: userId }] }) });
  await loader.load('user-a');
  now = 151;
  assert.equal((await loader.load('user-a')).messages[0].id, '2');
  loader.clear('user-a');
  await loader.load('user-a');
  assert.equal(calls, 3);
});

test('an in-flight response cannot repopulate a cache after logout or account switch', async () => {
  let resolveRequest, calls = 0;
  const loader = createGmailInboxLoader({ request: () => { calls += 1; return new Promise(resolve => { resolveRequest = resolve; }); } });
  const pending = loader.load('user-a');
  await Promise.resolve();
  loader.clear('user-a');
  resolveRequest({ connected: true, messages: [{ id: 'private' }] });
  await pending;
  const next = loader.load('user-a');
  await Promise.resolve();
  assert.equal(calls, 2);
  resolveRequest({ connected: true, messages: [] });
  await next;
});
