export function gmailTaskDueAt(date, time) {
  if (!date && !time) return null;
  if (!date || !time || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('Choose both a valid date and time, or leave both blank.');
  const [year, month, day] = date.split('-').map(Number), [hour, minute] = time.split(':').map(Number);
  const value = new Date(year, month - 1, day, hour, minute);
  if (value.getFullYear() !== year || value.getMonth() !== month - 1 || value.getDate() !== day || value.getHours() !== hour || value.getMinutes() !== minute) throw new Error('That local date and time is invalid.');
  return value.toISOString();
}

export function createGmailTaskPayload({ id, title, description, priority = 'normal', date = '', time = '' }) {
  const cleanTitle = String(title || '').trim(), cleanDescription = String(description || '').trim();
  if (!id || !cleanTitle || cleanTitle.length > 120 || cleanDescription.length > 2000 || !['low', 'normal', 'high'].includes(priority)) throw new Error('Task details are invalid.');
  return { id, title: cleanTitle, description: cleanDescription, priority, dueAt: gmailTaskDueAt(date, time) };
}
