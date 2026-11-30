import { assertSupabaseResult, getUserScopedClient, isUuid } from './supabaseCrud.js';
import { normalizeBigGoal, normalizeCountdown, normalizeWishlistCategory, normalizeWishlistItem, validateVisionImage, visionImagePath } from '../features/lifePlans/lifePlansModel.js';

const CATEGORY_FIELDS = 'id,user_id,name,sort_order,created_at';
const WISHLIST_FIELDS = 'id,user_id,title,description,category_id,estimated_amount,currency,priority,product_url,status,life_area_id,life_item_id,finance_goal_id,sort_order,created_at,updated_at';
const BIG_GOAL_FIELDS = 'id,user_id,title,description,target_date,estimated_amount,currency,progress_goal_id,finance_goal_id,life_area_id,life_item_id,status,created_at,updated_at';
const COUNTDOWN_FIELDS = 'id,user_id,title,target_date,target_time,time_zone,big_goal_id,life_area_id,status,created_at,updated_at';
const VISION_FIELDS = 'id,user_id,storage_path,caption,wishlist_item_id,big_goal_id,sort_order,created_at,updated_at';
const BUCKET = 'cboard-vision';
const owner = (row, userId, subject) => { if (!row || row.user_id !== userId) throw new Error(`${subject} could not be confirmed for this account.`); return row; };
const matchesPayload = (row, payload) => Object.entries(payload).every(([key, value]) => key === 'estimated_amount' ? Number(row[key]) === Number(value) : row[key] === value);
async function confirmOwnedCreate(client, table, fields, id, userId, payload, result, map, label) {
  if (!result.error) return map(owner(result.data, userId, label));
  const existing = await client.from(table).select(fields).eq('id', id).eq('user_id', userId).maybeSingle();
  if (!existing.error && existing.data && matchesPayload(existing.data, payload)) return map(owner(existing.data, userId, label));
  throw result.error;
}
const mapWishlist = row => ({ id: row.id, title: row.title, description: row.description, categoryId: row.category_id, estimatedAmount: row.estimated_amount === null ? null : Number(row.estimated_amount), currency: row.currency, priority: row.priority, productUrl: row.product_url, status: row.status, lifeAreaId: row.life_area_id, lifeItemId: row.life_item_id, financeGoalId: row.finance_goal_id, sortOrder: row.sort_order, createdAt: row.created_at, updatedAt: row.updated_at });
const mapBigGoal = row => ({ id: row.id, title: row.title, description: row.description, targetDate: row.target_date, estimatedAmount: row.estimated_amount === null ? null : Number(row.estimated_amount), currency: row.currency, progressGoalId: row.progress_goal_id, financeGoalId: row.finance_goal_id, lifeAreaId: row.life_area_id, lifeItemId: row.life_item_id, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at });
const mapCountdown = row => ({ id: row.id, title: row.title, targetDate: row.target_date, targetTime: row.target_time?.slice(0, 5) || '', timeZone: row.time_zone, bigGoalId: row.big_goal_id, lifeAreaId: row.life_area_id, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at });
const mapVision = row => ({ id: row.id, storagePath: row.storage_path, caption: row.caption, wishlistItemId: row.wishlist_item_id, bigGoalId: row.big_goal_id, sortOrder: row.sort_order, createdAt: row.created_at, updatedAt: row.updated_at });
const itemPayload = item => ({ title: item.title, description: item.description, category_id: item.categoryId, estimated_amount: item.estimatedAmount, currency: item.currency, priority: item.priority, product_url: item.productUrl, status: item.status, life_area_id: item.lifeAreaId, life_item_id: item.lifeItemId, finance_goal_id: item.financeGoalId });
const goalPayload = goal => ({ title: goal.title, description: goal.description, target_date: goal.targetDate, estimated_amount: goal.estimatedAmount, currency: goal.currency, progress_goal_id: goal.progressGoalId, finance_goal_id: goal.financeGoalId, life_area_id: goal.lifeAreaId, life_item_id: goal.lifeItemId, status: goal.status });
const countdownPayload = countdown => ({ title: countdown.title, target_date: countdown.targetDate, target_time: countdown.targetTime, time_zone: countdown.timeZone, big_goal_id: countdown.bigGoalId, life_area_id: countdown.lifeAreaId, status: countdown.status });

export async function listLifePlans() {
  const { client, userId } = await getUserScopedClient();
  const [categoriesResult, wishlistResult, goalsResult, countdownsResult, imagesResult] = await Promise.all([
    client.from('wishlist_categories').select(CATEGORY_FIELDS).eq('user_id', userId).order('sort_order').order('name').limit(100),
    client.from('wishlist_items').select(WISHLIST_FIELDS).eq('user_id', userId).order('sort_order').order('created_at', { ascending: false }).limit(100),
    client.from('big_goal_plans').select(BIG_GOAL_FIELDS).eq('user_id', userId).order('updated_at', { ascending: false }).limit(50),
    client.from('life_countdowns').select(COUNTDOWN_FIELDS).eq('user_id', userId).order('target_date').order('target_time', { nullsFirst: true }).limit(100),
    client.from('vision_board_images').select(VISION_FIELDS).eq('user_id', userId).order('sort_order').order('created_at', { ascending: false }).limit(50),
  ]);
  [categoriesResult, wishlistResult, goalsResult, countdownsResult, imagesResult].forEach(assertSupabaseResult);
  const images = (imagesResult.data || []).map(mapVision), signed = await signVisionImages(client, images, userId);
  return { userId, categories: (categoriesResult.data || []).map(row => ({ id: row.id, name: row.name, sortOrder: row.sort_order })), wishlist: (wishlistResult.data || []).map(mapWishlist), bigGoals: (goalsResult.data || []).map(mapBigGoal), countdowns: (countdownsResult.data || []).map(mapCountdown), visionImages: signed };
}

async function signVisionImages(client, images, userId) {
  if (!images.length) return [];
  const safe = images.filter(row => row.storagePath.startsWith(`${userId}/`));
  if (!safe.length) return [];
  const result = await client.storage.from(BUCKET).createSignedUrls(safe.map(row => row.storagePath), 3600);
  assertSupabaseResult(result);
  const urls = new Map((result.data || []).map(row => [row.path, row.signedUrl]));
  return safe.map(row => ({ ...row, signedUrl: urls.get(row.storagePath) || '' }));
}

export async function createWishlistCategory(input) {
  const { client, userId } = await getUserScopedClient(), values = normalizeWishlistCategory(input), id = input?.id;
  if (!isUuid(id)) throw new TypeError('Category ID must be a UUID.');
  const result = await client.from('wishlist_categories').insert({ id, user_id: userId, ...values }).select(CATEGORY_FIELDS).single();
  if (result.error?.code === '23505') {
    const existing = await client.from('wishlist_categories').select(CATEGORY_FIELDS).eq('id', id).eq('user_id', userId).maybeSingle();
    assertSupabaseResult(existing);
    if (existing.data?.name === values.name) return { id: existing.data.id, name: existing.data.name, sortOrder: existing.data.sort_order };
  }
  assertSupabaseResult(result); const row = owner(result.data, userId, 'Category');
  return { id: row.id, name: row.name, sortOrder: row.sort_order };
}

export async function createWishlistItem(input) {
  const { client, userId } = await getUserScopedClient(), values = normalizeWishlistItem(input), id = input?.id;
  if (!isUuid(id)) throw new TypeError('Wishlist item ID must be a UUID.');
  const payload = itemPayload(values), result = await client.from('wishlist_items').insert({ id, user_id: userId, ...payload }).select(WISHLIST_FIELDS).single();
  if (result.error?.code === '23505') {
    const existing = await client.from('wishlist_items').select(WISHLIST_FIELDS).eq('id', id).eq('user_id', userId).maybeSingle();
    assertSupabaseResult(existing);
    if (existing.data && matchesPayload(existing.data, payload)) return mapWishlist(existing.data);
  }
  assertSupabaseResult(result); return mapWishlist(owner(result.data, userId, 'Wishlist item'));
}
export async function updateWishlistItem(id, input, expectedUpdatedAt) {
  if (!isUuid(id) || !expectedUpdatedAt) throw new TypeError('Wishlist item ID and version are required.');
  const { client, userId } = await getUserScopedClient(), payload = itemPayload(normalizeWishlistItem(input));
  const result = await client.from('wishlist_items').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).select(WISHLIST_FIELDS).maybeSingle();
  assertSupabaseResult(result); if (!result.data) throw new Error('This wishlist item changed elsewhere. Refresh before editing.'); return mapWishlist(owner(result.data, userId, 'Wishlist item'));
}
export async function setWishlistStatus(id, status, expectedUpdatedAt) {
  if (!isUuid(id) || !['wanted','planning','ready_to_buy','purchased','archived'].includes(status) || !expectedUpdatedAt) throw new TypeError('Wishlist status update is invalid.');
  const { client, userId } = await getUserScopedClient();
  const result = await client.from('wishlist_items').update({ status, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).select(WISHLIST_FIELDS).maybeSingle();
  assertSupabaseResult(result); if (!result.data) throw new Error('This wishlist item changed elsewhere. Refresh before updating its status.'); return mapWishlist(result.data);
}
export async function reorderWishlist(ids) {
  if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => !isUuid(id)) || new Set(ids).size !== ids.length) throw new TypeError('Wishlist order is invalid.');
  const { client } = await getUserScopedClient(), result = await client.rpc('reorder_wishlist_items', { p_ids: ids });
  assertSupabaseResult(result); if (result.data !== true) throw new Error('Wishlist order could not be confirmed.');
}export async function createBigGoal(input) {
  const { client, userId } = await getUserScopedClient(), values = normalizeBigGoal(input), id = input?.id;
  if (!isUuid(id)) throw new TypeError('Big Goal ID must be a UUID.');
  const payload = goalPayload(values), result = await client.from('big_goal_plans').insert({ id, user_id: userId, ...payload }).select(BIG_GOAL_FIELDS).single();
  return confirmOwnedCreate(client, 'big_goal_plans', BIG_GOAL_FIELDS, id, userId, payload, result, mapBigGoal, 'Big Goal');
}
export async function updateBigGoal(id, input, expectedUpdatedAt) {
  if (!isUuid(id) || !expectedUpdatedAt) throw new TypeError('Big Goal ID and version are required.');
  const { client, userId } = await getUserScopedClient(), payload = goalPayload(normalizeBigGoal(input));
  const result = await client.from('big_goal_plans').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).select(BIG_GOAL_FIELDS).maybeSingle();
  assertSupabaseResult(result); if (!result.data) throw new Error('This Big Goal changed elsewhere. Refresh before editing.'); return mapBigGoal(owner(result.data, userId, 'Big Goal'));
}
export async function setBigGoalStatus(id, status, expectedUpdatedAt) {
  if (!isUuid(id) || !['active','paused','completed','archived'].includes(status) || !expectedUpdatedAt) throw new TypeError('Big Goal status update is invalid.');
  const { client, userId } = await getUserScopedClient();
  const result = await client.from('big_goal_plans').update({ status, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).select(BIG_GOAL_FIELDS).maybeSingle();
  assertSupabaseResult(result); if (!result.data) throw new Error('This Big Goal changed elsewhere. Refresh before updating its status.'); return mapBigGoal(result.data);
}
export async function listBigGoalTasks(bigGoalId) {
  if (!isUuid(bigGoalId)) throw new TypeError('Big Goal ID is invalid.');
  const { client } = await getUserScopedClient(), result = await client.rpc('list_big_goal_tasks', { p_big_goal_id: bigGoalId, p_limit: 50 });
  assertSupabaseResult(result); return (result.data || []).map(row => ({ id: row.id, title: row.title, description: row.description, dueAt: row.due_at, priority: row.priority, completedAt: row.completed_at, updatedAt: row.updated_at }));
}
export async function linkBigGoalTask(bigGoalId, taskId) {
  if (!isUuid(bigGoalId) || !isUuid(taskId)) throw new TypeError('Big Goal or task ID is invalid.');
  const { client } = await getUserScopedClient(), result = await client.rpc('link_big_goal_task', { p_big_goal_id: bigGoalId, p_task_id: taskId });
  assertSupabaseResult(result); if (result.data !== true) throw new Error('Milestone task link could not be confirmed.');
}
export async function createCountdown(input) {
  const { client, userId } = await getUserScopedClient(), values = normalizeCountdown(input), id = input?.id;
  if (!isUuid(id)) throw new TypeError('Countdown ID must be a UUID.');
  const payload = countdownPayload(values), result = await client.from('life_countdowns').insert({ id, user_id: userId, ...payload }).select(COUNTDOWN_FIELDS).single();
  return confirmOwnedCreate(client, 'life_countdowns', COUNTDOWN_FIELDS, id, userId, payload, result, mapCountdown, 'Countdown');
}
export async function updateCountdown(id, input, expectedUpdatedAt) {
  if (!isUuid(id) || !expectedUpdatedAt) throw new TypeError('Countdown ID and version are required.');
  const { client, userId } = await getUserScopedClient(), payload = countdownPayload(normalizeCountdown(input));
  const result = await client.from('life_countdowns').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).select(COUNTDOWN_FIELDS).maybeSingle();
  assertSupabaseResult(result); if (!result.data) throw new Error('This countdown changed elsewhere. Refresh before editing.'); return mapCountdown(result.data);
}
export async function createVisionBoardImage({ id, file, caption = '', wishlistItemId = null, bigGoalId = null }) {
  validateVisionImage(file);
  if (!isUuid(id)) throw new TypeError('Vision image ID must be a UUID.');
  const { client, userId } = await getUserScopedClient(), storagePath = visionImagePath(userId, id, file), cleanCaption = String(caption).trim();
  if (cleanCaption.length > 240 || (wishlistItemId && !isUuid(wishlistItemId)) || (bigGoalId && !isUuid(bigGoalId))) throw new TypeError('Vision image details are invalid.');
  const existing = await client.from('vision_board_images').select(VISION_FIELDS).eq('id', id).eq('user_id', userId).maybeSingle();
  assertSupabaseResult(existing);
  if (existing.data) {
    if (existing.data.storage_path !== storagePath || existing.data.caption !== cleanCaption || existing.data.wishlist_item_id !== wishlistItemId || existing.data.big_goal_id !== bigGoalId) throw new Error('This Vision image ID is already used by another image.');
    return (await signVisionImages(client, [mapVision(existing.data)], userId))[0];
  }
  const upload = await client.storage.from(BUCKET).upload(storagePath, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
  assertSupabaseResult(upload);
  const payload = { id, user_id: userId, storage_path: storagePath, caption: cleanCaption, wishlist_item_id: wishlistItemId, big_goal_id: bigGoalId };
  const saved = await client.from('vision_board_images').insert(payload).select(VISION_FIELDS).single();
  if (saved.error?.code === '23505') {
    const retry = await client.from('vision_board_images').select(VISION_FIELDS).eq('id', id).eq('user_id', userId).maybeSingle();
    assertSupabaseResult(retry);
    if (retry.data && retry.data.storage_path === storagePath && retry.data.caption === cleanCaption && retry.data.wishlist_item_id === wishlistItemId && retry.data.big_goal_id === bigGoalId) return (await signVisionImages(client, [mapVision(retry.data)], userId))[0];
  }
  assertSupabaseResult(saved); return (await signVisionImages(client, [mapVision(owner(saved.data, userId, 'Vision image'))], userId))[0];
}export async function updateVisionBoardImage(id, { caption, wishlistItemId, bigGoalId }, expectedUpdatedAt) {
  if (!isUuid(id) || !expectedUpdatedAt) throw new TypeError('Vision image ID and version are required.');
  const cleanCaption = String(caption || '').trim();
  if (cleanCaption.length > 240 || wishlistItemId && !isUuid(wishlistItemId) || bigGoalId && !isUuid(bigGoalId)) throw new TypeError('Vision image update is invalid.');
  const { client, userId } = await getUserScopedClient();
  const result = await client.from('vision_board_images').update({ caption: cleanCaption, wishlist_item_id: wishlistItemId || null, big_goal_id: bigGoalId || null, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).select(VISION_FIELDS).maybeSingle();
  assertSupabaseResult(result); if (!result.data) throw new Error('This Vision Board image changed elsewhere. Refresh before editing.'); return (await signVisionImages(client, [mapVision(result.data)], userId))[0];
}
export async function reorderVisionBoard(ids) {
  if (!Array.isArray(ids) || ids.length > 50 || ids.some(id => !isUuid(id)) || new Set(ids).size !== ids.length) throw new TypeError('Vision Board order is invalid.');
  const { client } = await getUserScopedClient(), result = await client.rpc('reorder_vision_board_images', { p_ids: ids });
  assertSupabaseResult(result); if (result.data !== true) throw new Error('Vision Board order could not be confirmed.');
}

export async function deleteVisionBoardImage(id, expectedUpdatedAt) {
  if (!isUuid(id) || !expectedUpdatedAt) throw new TypeError('Vision image ID and version are required.');
  const { client, userId } = await getUserScopedClient();
  const found = await client.from('vision_board_images').select('id,storage_path,updated_at').eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).maybeSingle();
  assertSupabaseResult(found); if (!found.data) throw new Error('This Vision Board image changed elsewhere. Refresh before removing it.');
  const storage = await client.storage.from(BUCKET).remove([found.data.storage_path]);
  if (storage.error) throw new Error('The private image file could not be removed. Retry after reconnecting.');
  const removed = await client.from('vision_board_images').delete().eq('id', id).eq('user_id', userId).eq('updated_at', expectedUpdatedAt).select('id').maybeSingle();
  assertSupabaseResult(removed); if (!removed.data) throw new Error('The image file was removed but its record changed elsewhere. Refresh before retrying.');
}
export async function loadLifePlansDashboardData(widgetIds) {
  const ids = new Set(Array.isArray(widgetIds) ? widgetIds : []);
  const { client, userId } = await getUserScopedClient(), result = {};
  const requests = [];
  if (ids.has('wishlist-priorities')) requests.push(client.from('wishlist_items').select('id,title,status,priority,estimated_amount,currency,updated_at').eq('user_id', userId).in('priority', ['high','normal']).neq('status', 'archived').neq('status', 'purchased').order('updated_at', { ascending: false }).limit(5).then(response => { assertSupabaseResult(response); result.wishlist = response.data || []; }));
  if (ids.has('big-goal-progress')) requests.push(client.from('big_goal_plans').select('id,title,status,target_date,finance_goal_id,progress_goal_id,updated_at').eq('user_id', userId).in('status', ['active','paused']).order('updated_at', { ascending: false }).limit(4).then(response => { assertSupabaseResult(response); result.bigGoals = response.data || []; }));
  if (ids.has('upcoming-countdowns')) requests.push(client.from('life_countdowns').select('id,title,target_date,target_time,time_zone,big_goal_id,status').eq('user_id', userId).eq('status', 'active').gte('target_date', [new Date().getFullYear(), String(new Date().getMonth()+1).padStart(2,'0'), String(new Date().getDate()).padStart(2,'0')].join('-')).order('target_date').order('target_time', { nullsFirst: true }).limit(5).then(response => { assertSupabaseResult(response); result.countdowns = response.data || []; }));
  if (ids.has('vision-board-preview')) requests.push(client.from('vision_board_images').select(VISION_FIELDS).eq('user_id', userId).order('sort_order').order('created_at', { ascending: false }).limit(4).then(async response => { assertSupabaseResult(response); result.visionImages = await signVisionImages(client, (response.data || []).map(mapVision), userId); }));
  await Promise.all(requests);
  return result;
}
