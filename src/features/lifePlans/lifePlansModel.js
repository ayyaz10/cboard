const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CURRENCIES = new Set(['GBP', 'USD', 'EUR', 'CAD', 'AUD', 'PKR', 'INR']);
export const WISHLIST_STATUSES = Object.freeze(['wanted', 'planning', 'ready_to_buy', 'purchased', 'archived']);
export const WISHLIST_PRIORITIES = Object.freeze(['low', 'normal', 'high']);
export const BIG_GOAL_STATUSES = Object.freeze(['active', 'paused', 'completed', 'archived']);

function optionalId(value, label) {
  if (!value) return null;
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError(`${label} is invalid.`);
  return value;
}
function optionalAmount(value) {
  if (value === '' || value === null || value === undefined) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 999999999999.99) throw new TypeError('Enter a valid non-negative estimated amount.');
  return Math.round(amount * 100) / 100;
}
function currencyCode(value) {
  const currency = String(value || 'GBP').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency) || !CURRENCIES.has(currency)) throw new TypeError('Choose a supported currency code.');
  return currency;
}
export function normalizeWishlistCategory(input) {
  const name = String(input?.name || '').trim();
  if (!name || name.length > 60) throw new TypeError('Category name must be 1-60 characters.');
  return { name };
}
export function normalizeWishlistItem(input) {
  const title = String(input?.title || '').trim();
  const description = String(input?.description || '').trim();
  if (!title || title.length > 120) throw new TypeError('Item name must be 1-120 characters.');
  if (description.length > 2000) throw new TypeError('Description must be under 2,000 characters.');
  const status = input.status || 'wanted', priority = input.priority || 'normal';
  if (!WISHLIST_STATUSES.includes(status)) throw new TypeError('Choose a valid wishlist status.');
  if (!WISHLIST_PRIORITIES.includes(priority)) throw new TypeError('Choose a valid priority.');
  let productUrl = String(input.productUrl || '').trim();
  if (productUrl) {
    if (productUrl.length > 2048) throw new TypeError('Product link must be under 2,048 characters.');
    let parsed;
    try { parsed = new URL(productUrl); } catch { throw new TypeError('Enter a valid product link.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new TypeError('Product link must use http or https.');
    productUrl = parsed.toString();
  }
  const areaId = optionalId(input.lifeAreaId, 'Life Area'), itemId = optionalId(input.lifeItemId, 'Project'),
    financeGoalId = optionalId(input.financeGoalId, 'Finance goal'), categoryId = optionalId(input.categoryId, 'Category');
  return { title, description, categoryId, estimatedAmount: optionalAmount(input.estimatedAmount), currency: currencyCode(input.currency), priority, productUrl, status, lifeAreaId: areaId, lifeItemId: itemId, financeGoalId };
}
export function normalizeBigGoal(input) {
  const title = String(input?.title || '').trim(), description = String(input?.description || '').trim();
  if (!title || title.length > 120) throw new TypeError('Big Goal name must be 1-120 characters.');
  if (description.length > 2000) throw new TypeError('Description must be under 2,000 characters.');
  const targetDate = String(input.targetDate || '').trim();
  if (targetDate && !isDateOnly(targetDate)) throw new TypeError('Enter a valid target date.');
  const status = input.status || 'active';
  if (!BIG_GOAL_STATUSES.includes(status)) throw new TypeError('Choose a valid Big Goal status.');
  return { title, description, targetDate: targetDate || null, estimatedAmount: optionalAmount(input.estimatedAmount), currency: currencyCode(input.currency), progressGoalId: optionalId(input.progressGoalId, 'Progress Tracker goal'), financeGoalId: optionalId(input.financeGoalId, 'Finance goal'), lifeAreaId: optionalId(input.lifeAreaId, 'Life Area'), lifeItemId: optionalId(input.lifeItemId, 'Project'), status };
}
export function isDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const [year, month, day] = value.split('-').map(Number), date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function dateInZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function validTimeZone(timeZone) {
  try { new Intl.DateTimeFormat('en-US', { timeZone }).format(0); return true; } catch { return false; }
}
export function normalizeCountdown(input) {
  const title = String(input?.title || '').trim(), targetDate = String(input?.targetDate || '').trim(),
    targetTime = String(input?.targetTime || '').trim(), timeZone = String(input?.timeZone || 'UTC').trim();
  if (!title || title.length > 120) throw new TypeError('Countdown name must be 1 to 120 characters.');
  if (!isDateOnly(targetDate)) throw new TypeError('Enter a valid countdown date.');
  if (targetTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(targetTime)) throw new TypeError('Enter a valid 24-hour time.');
  if (!validTimeZone(timeZone) || timeZone.length > 80) throw new TypeError('Enter a valid IANA timezone.');
  return { title, targetDate, targetTime: targetTime || null, timeZone, bigGoalId: optionalId(input.bigGoalId, 'Big Goal'), lifeAreaId: optionalId(input.lifeAreaId, 'Life Area'), status: input.status === 'archived' ? 'archived' : 'active' };
}
function zonedInstant(dateValue, timeValue, timeZone) {
  const [year, month, day] = dateValue.split('-').map(Number), [hour, minute] = timeValue.split(':').map(Number);
  const desired = [year, month, day, hour, minute];
  let guess = Date.UTC(year, month - 1, day, hour, minute);
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let i = 0; i < 8; i++) {
    const p = Object.fromEntries(format.formatToParts(new Date(guess)).map(x => [x.type, Number(x.value)]));
    const actual = [p.year, p.month, p.day, p.hour, p.minute];
    const delta = Date.UTC(...desired.slice(0, 3), desired[3], desired[4]) - Date.UTC(...actual.slice(0, 3), actual[3], actual[4]);
    if (delta === 0) return new Date(guess).toISOString();
    guess += delta;
  }
  throw new TypeError('That local time does not exist in the selected timezone because of a daylight-saving change. Choose another time.');
}
export function countdownRemaining(countdown, now = new Date()) {
  const { targetDate, targetTime, timeZone } = countdown;
  if (targetTime) {
    const dueAt = zonedInstant(targetDate, targetTime, timeZone);
    const delta = Date.parse(dueAt) - now.getTime();
    return { complete: delta <= 0, dueAt, days: Math.max(0, Math.ceil(delta / 86400000)) };
  }
  const today = dateInZone(now, timeZone);
  const target = Date.parse(`${targetDate}T00:00:00Z`), current = Date.parse(`${today}T00:00:00Z`);
  const days = Math.round((target - current) / 86400000);
  return { complete: days <= 0, dueAt: null, days: Math.max(0, days) };
}
export function validateVisionImage(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new TypeError('Choose a JPG, PNG, or WebP image.');
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) throw new TypeError('Image must be smaller than 5 MB.');
  return true;
}
export function visionImagePath(userId, imageId, file) {
  if (!UUID.test(userId) || !UUID.test(imageId)) throw new TypeError('Image owner or ID is invalid.');
  const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[file?.type];
  if (!extension) throw new TypeError('Image type is not supported.');
  return `${userId}/${imageId}.${extension}`;
}
