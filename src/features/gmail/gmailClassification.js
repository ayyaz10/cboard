const promotionalLabels = new Set(['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'SPAM', 'TRASH']);
const billPattern = /\b(invoice|bill|statement|payment due|amount due|direct debit|renewal notice)\b/i;
const appointmentPattern = /\b(appointment|booking|reservation|check[- ]?in|ticket confirmation)\b/i;
const followUpPattern = /\?|\b(please reply|please confirm|can you|could you|let me know|action required)\b/i;
const automatedSenderPattern = /\b(no[-_. ]?reply|do[-_. ]?not[-_. ]?reply|notifications?@|mailer-daemon)\b/i;

export function classifyGmailMessage(message) {
  const labels = Array.isArray(message?.labels) ? message.labels : [];
  if (labels.some(label => promotionalLabels.has(label))) return { categories: [], important: false };
  const text = [message?.subject || '', message?.snippet || ''].join(' ');
  const categories = [];
  if (billPattern.test(text)) categories.push({ id: 'bill', label: 'Possible bill', reason: 'The subject or preview mentions a bill, statement, or payment.' });
  if (appointmentPattern.test(text)) categories.push({ id: 'appointment', label: 'Appointment or booking', reason: 'The subject or preview mentions an appointment or booking.' });
  if (!automatedSenderPattern.test(message?.sender || '') && followUpPattern.test(text)) categories.push({ id: 'follow-up', label: 'Possible follow-up', reason: 'The message appears to ask a question or request a response.' });
  return { categories, important: labels.includes('IMPORTANT') || labels.includes('STARRED') || categories.length > 0 };
}

export function selectActionableGmailMessages(messages = []) {
  return messages.flatMap(message => {
    const classification = classifyGmailMessage(message);
    return classification.important ? [{ ...message, classification }] : [];
  });
}
