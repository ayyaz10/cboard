import test from 'node:test';
import assert from 'node:assert/strict';
import { createBankingHandler, fetchAllTransactions, pendingBookingMatch, transactionIdentity, transactionProjection } from './handler.js';

test('transaction pagination continues across an empty page with a continuation key', async () => {
  const pages = [
    { transactions: [{ entry_reference: 'one' }], continuation_key: 'page-2' },
    { transactions: [], continuation_key: 'page-3' },
    { transactions: [{ entry_reference: 'two' }] },
  ];
  const requests = [];
  const all = await fetchAllTransactions({}, 'bank-account-uid', null, '2026-10-01', async (_config, path) => {
    requests.push(path);
    return pages.shift();
  });
  assert.deepEqual(all.map(item => item.entry_reference), ['one', 'two']);
  assert.match(requests[0], /date_from=2026-10-01/);
  assert.match(requests[1], /continuation_key=page-2/);
  assert.match(requests[2], /continuation_key=page-3/);
});

test('pagination fails closed if the provider repeats a continuation key', async () => {
  await assert.rejects(fetchAllTransactions({}, 'account', null, null, async () => ({ transactions: [], continuation_key: 'same' })), /repeated/);
});

test('entry_reference is primary identity and never transaction_id', () => {
  const first = transactionIdentity({ entry_reference: 'entry-1', transaction_id: 'volatile-a' });
  const second = transactionIdentity({ entry_reference: 'entry-1', transaction_id: 'volatile-b' });
  assert.deepEqual(first, second);
});

test('fallback identity refuses to merge amount/date-only lookalikes', () => {
  const tx = { transaction_amount: { amount: '10.00', currency: 'GBP' }, credit_debit_indicator: 'DBIT', transaction_date: '2026-10-01' };
  assert.equal(transactionIdentity(tx).fallback, null);
  assert.equal(transactionIdentity({ ...tx, creditor: { name: 'Tesco' } }).fallback, null);
  assert.notEqual(transactionIdentity({ ...tx, creditor: { name: 'Tesco' }, remittance_information: ['CARD PURCHASE 1234'] }).fallback, null);
});

test('pending to booked reconciliation requires exact attributes and close dates', () => {
  const pending = { status: 'PDNG', transaction: { status: 'PDNG', transaction_amount: { amount: '34.72', currency: 'GBP' }, credit_debit_indicator: 'DBIT', transaction_date: '2026-10-01', creditor: { name: 'Tesco' } } };
  const booked = { status: 'BOOK', transaction_amount: { amount: '34.72', currency: 'GBP' }, credit_debit_indicator: 'DBIT', booking_date: '2026-10-03', creditor: { name: 'Tesco' } };
  assert.equal(pendingBookingMatch(pending, booked), true);
  assert.equal(pendingBookingMatch(pending, { ...booked, transaction_amount: { amount: '35.00', currency: 'GBP' } }), false);
  assert.equal(pendingBookingMatch(pending, { ...booked, debtor: { name: 'Different merchant' }, creditor: undefined }), false);
});

test('transaction projection maps CRDT to positive income and excludes unsettled amounts from reports', () => {
  const row = { id: 'row-1', connection_id: 'connection', bank_account_id: 'account', entry_reference: 'ref', status: 'PDNG', created_at: '2026-10-01T00:00:00Z', last_synced_at: '2026-10-01T00:00:00Z', transaction: { transaction_amount: { amount: '500.00', currency: 'GBP' }, credit_debit_indicator: 'CRDT', status: 'PDNG', transaction_date: '2026-10-01', debtor: { name: 'Employer' } } };
  const projected = transactionProjection(row);
  assert.equal(projected.type, 'income');
  assert.equal(projected.amount, 50000);
  assert.equal(projected.title, 'Employer');
  assert.equal(projected.providerStatus, 'PDNG');
});

test('two same-merchant same-day transactions with distinct entry references remain distinct', () => {
  const first = transactionIdentity({ entry_reference: 'purchase-a', transaction_id: 'change-1' });
  const second = transactionIdentity({ entry_reference: 'purchase-b', transaction_id: 'change-2' });
  assert.notEqual(first.entryReference, second.entryReference);
});

test('Banking OPTIONS allows only exact configured origins and returns CORS headers', async () => {
  const values = { APP_ORIGIN: 'https://cboard.example', APP_CORS_ORIGINS: 'https://cboard.example,http://localhost:5173' };
  const handler = createBankingHandler({ createClient: () => { throw new Error('unexpected auth client'); }, env: key => values[key] });
  const allowed = await handler(new Request('https://project.example/functions/v1/banking', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,apikey,content-type' } }));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.match(allowed.headers.get('access-control-allow-headers'), /authorization/);
  assert.equal(allowed.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  const denied = await handler(new Request('https://project.example/functions/v1/banking', { method: 'OPTIONS', headers: { origin: 'http://localhost:51730', 'access-control-request-method': 'POST' } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});

test('Banking error responses keep CORS headers for an approved local origin', async () => {
  const values = { APP_ORIGIN: 'https://cboard.example', APP_CORS_ORIGINS: 'http://localhost:5173' };
  const handler = createBankingHandler({ createClient: () => { throw new Error('unexpected auth client'); }, env: key => values[key] });
  const malformed = await handler(new Request('https://project.example/functions/v1/banking', { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: '{' }));
  assert.equal(malformed.status, 400);
  assert.equal(malformed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const unauthenticated = await handler(new Request('https://project.example/functions/v1/banking', { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'list' }) }));
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.headers.get('access-control-allow-origin'), 'http://localhost:5173');
});
test('production origin is allowed and authenticated Banking list needs no provider credentials', async () => {
  const values = { APP_ORIGIN: 'https://cboard.example', SUPABASE_URL: 'https://project.example', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'server-key', BANKING_ALLOWED_USER_EMAIL: 'owner@example.test' };
  const calls = [];
  const createClient = (url, key, options) => {
    calls.push({ key, options });
    if (key === 'anon') return { auth: { getUser: async () => ({ data: { user: { id: 'owner-id', email: 'owner@example.test' } }, error: null }) } };
    return { from: () => {
      const query = { select: () => query, eq: () => query, neq: () => query, order: () => query, then: resolve => resolve({ data: [], error: null }) };
      return query;
    } };
  };
  const handler = createBankingHandler({ createClient, env: key => values[key] });
  const result = await handler(new Request('https://project.example/functions/v1/banking', { method: 'POST', headers: { origin: 'https://cboard.example', authorization: 'Bearer verified-session', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'list' }) }));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('access-control-allow-origin'), 'https://cboard.example');
  assert.deepEqual(await result.json(), { connections: [], accounts: [], transactions: [] });
  assert.equal(calls[0].options.global.headers.Authorization, 'Bearer verified-session');
  assert.equal(calls[1].key, 'server-key');
});

test('missing provider credentials fail only provider actions and retain allowed-origin CORS', async () => {
  const values = { APP_ORIGIN: 'https://cboard.example', SUPABASE_URL: 'https://project.example', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'server-key', BANKING_ALLOWED_USER_EMAIL: 'owner@example.test' };
  const createClient = (url, key) => key === 'anon'
    ? { auth: { getUser: async () => ({ data: { user: { id: 'owner-id', email: 'owner@example.test' } }, error: null }) } }
    : { from: () => { throw new Error('provider should not be called'); } };
  const handler = createBankingHandler({ createClient, env: key => values[key], fetchImpl: () => { throw new Error('provider should not be called'); } });
  const result = await handler(new Request('https://project.example/functions/v1/banking', { method: 'POST', headers: { origin: 'https://cboard.example', authorization: 'Bearer verified-session', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'aspsps' }) }));
  assert.equal(result.status, 502);
  assert.equal(result.headers.get('access-control-allow-origin'), 'https://cboard.example');
  assert.equal((await result.json()).error, 'Bank service is temporarily unavailable.');
});