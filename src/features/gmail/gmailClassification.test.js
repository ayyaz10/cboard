import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGmailMessage, selectActionableGmailMessages } from './gmailClassification.js';

test('Gmail bill suggestions require explicit bill evidence and never invent an amount or date', () => {
  const result = classifyGmailMessage({ subject: 'Your invoice is ready', snippet: 'View your account statement', labels: [] });
  assert.equal(result.categories[0].id, 'bill');
  assert.equal(result.categories[0].label, 'Possible bill');
  assert.equal('amount' in result, false);
  assert.equal('dueDate' in result, false);
});

test('Gmail appointment and reply suggestions are explainable and avoid automated senders', () => {
  const appointment = classifyGmailMessage({ subject: 'Booking confirmed', snippet: 'Your reservation is confirmed', sender: 'clinic@example.test', labels: [] });
  assert.ok(appointment.categories.some(item => item.id === 'appointment'));
  const automated = classifyGmailMessage({ subject: 'Your order is ready?', snippet: 'Please reply if there is an issue', sender: 'no-reply@shop.example', labels: [] });
  assert.equal(automated.categories.some(item => item.id === 'follow-up'), false);
  const direct = classifyGmailMessage({ subject: 'Can you confirm?', snippet: 'Please let me know', sender: 'Sam <sam@example.test>', labels: [] });
  assert.ok(direct.categories.some(item => item.id === 'follow-up'));
});

test('promotional mail is not promoted to important and only actionable messages are selected', () => {
  const messages = [
    { id: 'promo', subject: 'Invoice', labels: ['CATEGORY_PROMOTIONS'] },
    { id: 'normal', subject: 'Hello', labels: [] },
    { id: 'starred', subject: 'Hello', labels: ['STARRED'] },
  ];
  assert.deepEqual(selectActionableGmailMessages(messages).map(item => item.id), ['starred']);
});
