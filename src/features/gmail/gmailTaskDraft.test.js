import test from 'node:test';
import assert from 'node:assert/strict';
import { createGmailTaskPayload, gmailTaskDueAt } from './gmailTaskDraft.js';

test('Gmail task draft retains original message link without copying email preview', () => {
  const payload = createGmailTaskPayload({ id: 'stable-task-id', title: ' Review bill ', description: 'From: sender@example.test\nOriginal Gmail message: https://mail.google.com/mail/u/0/#all/abc', priority: 'high' });
  assert.equal(payload.id, 'stable-task-id');
  assert.equal(payload.title, 'Review bill');
  assert.match(payload.description, /mail.google.com/);
  assert.equal(payload.dueAt, null);
});

test('Gmail task date and time use validated device-local time', () => {
  assert.throws(() => gmailTaskDueAt('2026-02-30', '10:00'), /invalid/);
  assert.throws(() => gmailTaskDueAt('2026-11-24', ''), /both/);
  assert.equal(new Date(gmailTaskDueAt('2026-11-24', '10:15')).getMinutes(), 15);
});

test('retry payload can reuse same task ID and original details exactly', () => {
  const form = { id: 'stable-task-id', title: 'Call clinic', description: 'Original Gmail message: https://mail.google.com/mail/u/0/#all/abc', priority: 'normal', date: '2026-11-24', time: '10:15' };
  assert.deepEqual(createGmailTaskPayload(form), createGmailTaskPayload(form));
});
