import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const env = readFileSync('.env.local', 'utf8');
const supabaseUrl = env.match(/^VITE_SUPABASE_URL=(.*)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '');
if (!supabaseUrl) throw new Error('VITE_SUPABASE_URL is required for the authenticated browser fixture.');
const userId = '5d72505b-8f2b-4d3c-8fe8-7f2a9b1e0001';
const authStorageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'today-dashboard@example.invalid', user_metadata: { username: 'Today Dashboard QA' }, app_metadata: { provider: 'email', providers: ['email'] }, created_at: new Date().toISOString() };

async function prepare(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(({ key, sessionUser }) => localStorage.setItem(key, JSON.stringify({
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI1ZDcyNTA1Yi04ZjJiLTRkM2MtOGZlOC03ZjJhOWIxZTAwMDEiLCJleHAiOjk5OTk5OTk5OTl9.signature',
    token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'today-test-token', user: sessionUser,
  })), { key: authStorageKey, sessionUser: user });
  const records = new Map();
  const tasks = new Map();
  let listCalls = 0;
  let bankingCalls = 0;
  let dashboardPreference = null;
  let failNextPreferenceWrite = false;
  let googleCalendarConnected = false;
  let googleCalendarEvents = [];
  let googleCalendarList = [];
  let selectedCalendarIds = [];
  let googleCalendarCalls = 0;
  let googleCalendarRange = null;
  let gmailConnected = false, gmailMessages = [], gmailInboxCalls = 0;
  let profileSaveCalls = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== new URL(supabaseUrl).hostname) return route.continue();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname.endsWith('/auth/v1/user')) return json(user);
    if (url.pathname.endsWith('/rest/v1/profiles')) {
      const method = route.request().method();
      const selection = url.searchParams.get('select');
      if (method === 'GET' && selection === 'avatar_path') return json([{ avatar_path: null }]);
      if (method === 'PATCH') { profileSaveCalls += 1; const body = route.request().postDataJSON(); return json({ ...body, created_at: user.created_at, avatar_path: null }); }
      return json([]);
    }
    if (url.pathname.endsWith('/functions/v1/banking')) { bankingCalls += 1; return json({ error: 'Bank service is temporarily unavailable.' }, 502); }
    if (url.pathname.endsWith('/functions/v1/gmail')) {
      const { action } = route.request().postDataJSON();
      if (action === 'status') return json({ connected: gmailConnected, accountEmail: gmailConnected ? 'inbox@example.invalid' : null, reauthorizationRequired: false });
      if (action === 'inbox') { gmailInboxCalls += 1; return json({ connected: gmailConnected, accountEmail: 'inbox@example.invalid', messages: gmailConnected ? gmailMessages : [] }); }
      if (action === 'disconnect') { gmailConnected = false; return json({ disconnected: true, providerRevocationRequested: false, providerRevocationSkipped: true }); }
      if (action === 'connect') return json({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fgmail.readonly' });
      return json({ error: 'Unsupported Gmail action.' }, 400);
    }
    if (url.pathname.endsWith('/functions/v1/google-calendar')) {
      googleCalendarCalls += 1;
      const { action } = route.request().postDataJSON();
      if (action === 'events') { const payload = route.request().postDataJSON(); googleCalendarRange = { startAt: payload.startAt, endAt: payload.endAt }; return json({ connected: googleCalendarConnected, selectedCalendarCount: selectedCalendarIds.length, events: googleCalendarConnected ? googleCalendarEvents : [], partial: false }); }
      if (action === 'status') return json({ connected: googleCalendarConnected, accountIdentifier: googleCalendarConnected ? 'primary@example.invalid' : null, selectedCalendarIds, reauthorizationRequired: false });
      if (action === 'calendars') return json({ connected: googleCalendarConnected, calendars: googleCalendarList, selectedCalendarIds });
      if (action === 'select-calendars') { selectedCalendarIds = route.request().postDataJSON().calendarIds; return json({ selectedCalendarIds }); }
      if (action === 'disconnect') { googleCalendarConnected = false; return json({ disconnected: true, providerRevocationRequested: false, providerRevocationSkipped: true }); }
      return json({ connected: googleCalendarConnected, calendars: googleCalendarList, selectedCalendarIds });
    }
    if (url.pathname.includes('/rest/v1/rpc/create_user_reminder')) {
      const args = route.request().postDataJSON();
      const row = records.get(args.p_id) || { id: args.p_id, title: args.p_title, due_at: args.p_due_at, completed_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      records.set(row.id, row);
      return json([row]);
    }
    if (url.pathname.includes('/rest/v1/rpc/create_user_task')) {
      const a=route.request().postDataJSON(),row=tasks.get(a.p_id)||{id:a.p_id,title:a.p_title,description:a.p_description,due_at:a.p_due_at,priority:a.p_priority,completed_at:null,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};tasks.set(row.id,row);return json([row]);
    }
    if (url.pathname.includes('/rest/v1/rpc/list_user_tasks')) {
      const a=route.request().postDataJSON(),rows=[...tasks.values()].filter(row=>(row.due_at&&row.due_at>=a.p_start_at&&row.due_at<a.p_end_at)||(!row.due_at&&a.p_include_undated));return json(rows.slice(0,a.p_limit+1));
    }
    if (url.pathname.includes('/rest/v1/rpc/complete_user_task')) { const {p_id}=route.request().postDataJSON(),row=tasks.get(p_id);if(row&&!row.completed_at){row.completed_at=new Date().toISOString();row.updated_at=row.completed_at;}return json(row?[row]:[]); }
    if (url.pathname.includes('/rest/v1/rpc/list_user_reminders')) {
      listCalls += 1;
      const args = route.request().postDataJSON();
      const rows = [...records.values()].filter(row => row.due_at >= args.p_start_at && row.due_at < args.p_end_at
        && (!args.p_after_due_at || row.due_at > args.p_after_due_at || (row.due_at === args.p_after_due_at && row.id > args.p_after_id)))
        .sort((a, b) => a.due_at.localeCompare(b.due_at) || a.id.localeCompare(b.id)).slice(0, args.p_limit + 1);
      return json(rows);
    }
    if (url.pathname.includes('/rest/v1/rpc/complete_user_reminder')) {
      const { p_id } = route.request().postDataJSON();
      const row = records.get(p_id);
      if (row && !row.completed_at) { row.completed_at = new Date().toISOString(); row.updated_at = row.completed_at; }
      return json(row ? [row] : []);
    }
    if (url.pathname.endsWith('/rest/v1/user_tool_preferences')) {
      const method = route.request().method();
      const body = method === 'POST' || method === 'PATCH' ? route.request().postDataJSON() : null;
      const key = (Array.isArray(body) ? body[0]?.key : body?.key) || url.searchParams.get('key')?.replace(/^eq\./, '');
      if (key === 'cboard:dashboard-widgets:v1') {
        if (method === 'GET') return json(dashboardPreference ? [dashboardPreference] : []);
        dashboardPreference = { user_id: userId, key, value: Array.isArray(body) ? body[0].value : body.value, updated_at: new Date().toISOString() };
        if (failNextPreferenceWrite) { failNextPreferenceWrite = false; return json({ message: 'Simulated lost save response' }, 503); }
        return json([dashboardPreference]);
      }
    }    if (url.pathname.includes('/rest/v1/')) return json([]);
    return route.continue();
  });
  return { records, tasks, listCalls: () => listCalls, bankingCalls: () => bankingCalls, googleCalendarCalls: () => googleCalendarCalls, calendarRange: () => googleCalendarRange, connectGoogleCalendar: (events = [], calendars = [{ id: 'primary', name: 'Personal', primary: true }]) => { googleCalendarConnected = true; googleCalendarEvents = events; googleCalendarList = calendars; selectedCalendarIds = calendars.length ? [calendars[0].id] : []; }, selectedCalendars: () => selectedCalendarIds, getDashboardPreference: () => dashboardPreference, simulateRemoteDashboardChange: value => { dashboardPreference = { user_id: userId, key: 'cboard:dashboard-widgets:v1', value, updated_at: new Date(Date.now() + 1000).toISOString() }; }, failNextPreferenceWrite: () => { failNextPreferenceWrite = true; }, gmailInboxCalls: () => gmailInboxCalls, profileSaveCalls: () => profileSaveCalls, connectGmail: (messages = []) => { gmailConnected = true; gmailMessages = messages; } };
}

async function fillLocalDueDate(page, offsetMinutes = 90) {
  const fields = await page.evaluate(minutes => {
    const due = new Date(Date.now() + minutes * 60_000);
    const pad = value => String(value).padStart(2, '0');
    return { date: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`, time: `${pad(due.getHours())}:${pad(due.getMinutes())}` };
  }, offsetMinutes);
  await page.locator('#quick-capture-reminder-date').fill(fields.date);
  await page.locator('#quick-capture-reminder-time').fill(fields.time);
}


test('dashboard startup does not request Banking or show a Banking error when disconnected', async ({ page }) => {
  const fixture = await prepare(page);
  await page.goto('/cboard/board');
  await expect(page.getByRole('heading', { name: 'Finance Overview' })).toBeVisible();
  await page.waitForTimeout(400);
  expect(fixture.bankingCalls()).toBe(0);
  await expect(page.getByText('Bank connections are temporarily unavailable.')).toHaveCount(0);
});
test('Today shows Quick Capture reminder, completes it, and preserves module navigation', async ({ page }) => {
  const fixture = await prepare(page);
  await page.goto('/cboard/board');
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Timeline/ })).toBeVisible();
  await page.getByRole('button', { name: 'Quick Capture', exact: true }).click();
  await page.getByRole('button', { name: 'Reminder', exact: true }).click();
  await page.locator('#quick-capture-reminder-title').fill('Review project notes');
  await fillLocalDueDate(page);
  const readsBeforeSave = fixture.listCalls();
  await page.getByRole('button', { name: 'Save reminder' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Reminder saved' })).toBeVisible();
  await expect(page.getByText('Review project notes', { exact: true }).first()).toBeVisible();
  expect(fixture.listCalls()).toBeGreaterThan(readsBeforeSave);
  await page.getByRole('button', { name: 'Mark Complete' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Reminder completed.' })).toBeVisible();
  await expect(page.locator('.today-reminder-list').getByText(/Reminder \\| Completed/)).toBeVisible();
  await page.getByRole('button', { name: 'Modules', exact: true }).click();
  await expect(page.getByRole('list', { name: 'CBoard workspaces' })).toBeVisible();
  expect(fixture.records.size).toBe(1);
});

test('overdue reminders take priority and dashboard refreshes on return to focus', async ({ page }) => {
  const fixture = await prepare(page);
  await page.goto('/cboard/board');
  const rows = await page.evaluate(() => {
    const now = new Date();
    return { overdue: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 8).toISOString(), today: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 22).toISOString() };
  });
  const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  fixture.records.set(ids[0], { id: ids[0], title: 'Past due task', due_at: rows.overdue, completed_at: null });
  fixture.records.set(ids[1], { id: ids[1], title: 'Later today task', due_at: rows.today, completed_at: null });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Past due task', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bring this back on track' })).toBeVisible();
  const before = fixture.listCalls();
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => fixture.listCalls()).toBeGreaterThan(before);
});

test('Quick Capture creates an undated title-only task', async ({ page }) => {
  const fixture=await prepare(page);
  await page.goto('/cboard/board');
  await page.getByRole('button',{name:'Quick Capture',exact:true}).click();
  await page.locator('#quick-capture-reminder-title').fill('Clean the car');
  await page.getByRole('button',{name:'Save task',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Task saved'})).toBeVisible();
  await page.getByRole('button',{name:'All Tasks',exact:true}).click();
  await expect(page.getByText('Clean the car',{exact:true})).toBeVisible();
  expect(fixture.records.size).toBe(0);
});
test('Today layout remains usable on desktop width', async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/cboard/board');
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quick Capture', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('selected Google Calendar events appear in the agenda and stay read-only', async ({ page }) => {
  const fixture = await prepare(page);
  const start = await page.evaluate(() => new Date(Date.now() + 60 * 60_000).toISOString());
  const end = await page.evaluate(() => new Date(Date.now() + 90 * 60_000).toISOString());
  fixture.connectGoogleCalendar([{ id: 'google-event-1', calendarId: 'primary', calendarName: 'Personal', title: 'Dentist appointment', startAt: start, endAt: end, source: 'google-calendar' }]);

  await page.goto('/cboard/board');
  const event = page.locator('[data-timeline-type="google-event"]');
  await expect(event.getByText('Dentist appointment')).toBeVisible();
  await expect(event.getByText('Google Calendar · Personal')).toBeVisible();
  await expect(event.getByRole('button')).toHaveCount(0);
  expect(fixture.googleCalendarCalls()).toBeGreaterThan(0);
  expect(Date.parse(fixture.calendarRange().endAt) - Date.parse(fixture.calendarRange().startAt)).toBeLessThanOrEqual(9 * 24 * 60 * 60 * 1000);

  await page.getByRole('button', { name: 'All Tasks', exact: true }).click();
  await expect(page.getByText('Dentist appointment', { exact: true })).toHaveCount(0);
});

test('Gmail remains optional, appears only when its dashboard widget is enabled, and creates a task on confirmation', async ({ page }) => {
  const fixture = await prepare(page);
  fixture.connectGmail([{
    id: 'mail-1', sender: 'Accounts <accounts@example.test>', subject: 'Invoice payment due Friday',
    receivedAt: new Date().toISOString(), snippet: 'Your invoice is due. Amount £42.',
    labels: ['INBOX'], gmailUrl: 'https://mail.google.com/mail/u/0/?authuser=inbox%40example.invalid#all/mail-1',
  }]);
  await page.goto('/cboard/board');
  expect(fixture.gmailInboxCalls()).toBe(0);
  fixture.simulateRemoteDashboardChange({
    version: 1,
    widgets: [
      { id: 'next-action', size: 'compact' }, { id: 'today-agenda', size: 'expanded' },
      { id: 'needs-attention', size: 'compact' }, { id: 'finance-overview', size: 'compact' },
      { id: 'goals-progress', size: 'compact' }, { id: 'training', size: 'compact' },
      { id: 'pinned-tools', size: 'compact' }, { id: 'gmail-inbox', size: 'compact' },
    ],
    pinnedTools: [],
  });
  await page.reload();
  const widget = page.locator('[data-dashboard-widget="gmail-inbox"]');
  await expect(widget.getByText('Invoice payment due Friday')).toBeVisible();
  expect(fixture.gmailInboxCalls()).toBeGreaterThan(0);
  await expect(page.locator('[data-dashboard-widget="needs-attention"]').getByText('Invoice payment due Friday')).toBeVisible();
  await page.getByRole('link', { name: 'Open Inbox' }).click();
  await expect(page.getByRole('heading', { name: 'Gmail', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in Gmail' })).toHaveAttribute('href', /authuser=inbox%40example.invalid/);
  await page.getByRole('button', { name: 'Create Task' }).click();
  await expect(page.getByRole('heading', { name: 'Create task' })).toBeVisible();
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Task saved' })).toBeVisible();
  expect(fixture.tasks.size).toBe(1);
  expect([...fixture.tasks.values()][0].description).toContain('mail.google.com');
});
test('Account settings lists selected calendars and saves changes', async ({ page }) => {
  const fixture = await prepare(page);
  fixture.connectGoogleCalendar([], [
    { id: 'primary', name: 'Personal', primary: true },
    { id: 'work', name: 'Work', primary: false },
  ]);
  await page.goto('/cboard/account');
  await expect(page.getByRole('heading', { name: 'Google Calendar' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
  await page.locator('.google-calendar-disclosure > summary').click();
  await page.getByRole('checkbox', { name: /Work/ }).check();
  await page.getByRole('button', { name: 'Save calendars' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Calendar selection saved.' })).toBeVisible();
  expect(fixture.selectedCalendars()).toEqual(['primary', 'work']);
});

test('disconnecting Gmail or Calendar preserves the other integration after refresh', async ({ page }) => {
  const fixture = await prepare(page);
  fixture.connectGmail();
  fixture.connectGoogleCalendar();
  await page.goto('/cboard/account');

  const gmail = page.locator('.gmail-settings');
  const calendar = page.locator('.google-calendar-settings');
  await expect(gmail.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
  await expect(calendar.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
  await gmail.getByRole('button', { name: 'Disconnect Gmail' }).click();
  await expect(gmail.getByRole('status').filter({ hasText: 'Gmail was disconnected from CBoard' })).toBeVisible();
  await expect(calendar.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
  await page.reload();
  await expect(gmail.getByRole('button', { name: 'Connect Gmail' })).toBeVisible();
  await expect(calendar.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();

  fixture.connectGmail();
  await page.reload();
  await calendar.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(calendar.getByRole('status').filter({ hasText: 'Google Calendar was disconnected from CBoard' })).toBeVisible();
  await expect(gmail.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
  await page.reload();
  await expect(calendar.getByRole('button', { name: 'Connect Google Calendar' })).toBeVisible();
  await expect(gmail.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
});




test('My Life presents connected module summaries and remains usable on mobile and desktop', async ({ page }) => {
  await prepare(page);
  await page.goto('/cboard/board');
  await page.getByRole('button', { name: 'My Life', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My Life' })).toBeVisible();
  for (const name of ['Finance', 'Health & Food', 'Weight', 'Training', 'Goals & Habits', 'Groceries']) {
    await expect(page.getByRole('region', { name })).toBeVisible();
  }
  for (const name of ['Calories', 'Protein', 'Carbohydrates', 'Fat']) await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByText('Your shopping list is clear.')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});
test('Dashboard widgets can be customized, pinned, and restored after refresh on phone and desktop', async ({ page }) => {
  const fixture = await prepare(page);
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/cboard/board');
    await expect(page.locator('[data-dashboard-widget="today-agenda"]')).toBeVisible();
    await page.getByRole('button', { name: 'Customize Dashboard' }).click();
    await expect(page.getByRole('heading', { name: 'Customize Dashboard' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Groceries widget visibility' }).click();
    await page.getByRole('checkbox', { name: 'Finance Overview widget visibility' }).click();
    await page.getByLabel('Training size').selectOption('expanded');
    await page.getByRole('button', { name: 'Move Training up' }).click();
    await page.getByLabel('Search calculators and modules').fill('Percentage');
    await page.getByRole('checkbox', { name: 'Percentage Calculator pin' }).check();
    await expect(page.locator('[data-dashboard-widget="groceries"]')).toBeVisible();
    await expect(page.locator('[data-dashboard-widget="finance-overview"]')).toHaveCount(0);
    await expect(page.locator('[data-dashboard-widget="training"]')).toHaveAttribute('data-widget-size', 'expanded');
    await expect(page.getByRole('link', { name: 'Percentage Calculator' })).toHaveAttribute('href', /calculators\/percentage/);
    await expect(page.getByText(/Previewing edits/)).toBeVisible();
    await page.getByRole('button', { name: 'Save layout' }).click();
    await expect(page.getByRole('button', { name: 'Customize Dashboard' })).toBeVisible();
    await expect.poll(() => fixture.getDashboardPreference()?.value).not.toBeNull();
    await page.reload();
    await page.getByRole('button', { name: 'Customize Dashboard' }).click();
    await expect(page.getByRole('checkbox', { name: 'Groceries widget visibility' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Finance Overview widget visibility' })).not.toBeChecked();
    await expect(page.getByLabel('Training size')).toHaveValue('expanded');
    await expect(page.getByRole('checkbox', { name: 'Percentage Calculator pin' })).toBeChecked();
    await expect(page.locator('[data-dashboard-widget="groceries"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    await page.getByRole('button', { name: 'Restore default layout' }).click();
    await expect(page.getByText(/Previewing edits/)).toBeVisible();
    await page.getByRole('button', { name: 'Save layout' }).click();
    await expect(page.getByRole('button', { name: 'Customize Dashboard' })).toBeVisible();
    await expect.poll(() => fixture.getDashboardPreference()?.value).not.toBeNull();
    await page.reload();
  }
  expect(fixture.records.size).toBe(0);
});

test('dashboard default reset restores the seven safe widgets and removes pinned tools', async ({ page }) => {
  const fixture = await prepare(page);
  await page.goto('/cboard/board');
  await page.getByRole('button', { name: 'Customize Dashboard' }).click();
  await page.getByRole('checkbox', { name: 'Groceries widget visibility' }).click();
  await page.getByLabel('Search calculators and modules').fill('Percentage');
  await page.getByRole('checkbox', { name: 'Percentage Calculator pin' }).check();
  await page.getByRole('button', { name: 'Restore default layout' }).click();
  await expect(page.locator('[data-dashboard-widget="groceries"]')).toHaveCount(0);
  await expect(page.locator('[data-dashboard-widget="pinned-tools"]')).toContainText('Pin calculators or modules');
  await expect(page.locator('.today-dashboard-grid [data-dashboard-widget]')).toHaveCount(7);
  await page.getByRole('button', { name: 'Save layout' }).click();
    await expect(page.getByRole('button', { name: 'Customize Dashboard' })).toBeVisible();
    await expect.poll(() => fixture.getDashboardPreference()?.value).not.toBeNull();
  await page.reload();
  await expect(page.locator('.today-dashboard-grid [data-dashboard-widget]')).toHaveCount(7);
});

test('uncertain dashboard save remains idempotent after refresh', async ({ page }) => {
  const fixture = await prepare(page);
  await page.goto('/cboard/board');
  await page.getByRole('button', { name: 'Customize Dashboard' }).click();
  await page.getByRole('checkbox', { name: 'Groceries widget visibility' }).click();
  fixture.failNextPreferenceWrite();
  await page.getByRole('button', { name: 'Save layout' }).click();
  await expect.poll(() => fixture.getDashboardPreference()?.value?.widgets.some(widget => widget.id === 'groceries')).toBe(true);
  await page.reload();
  await expect(page.locator('[data-dashboard-widget="groceries"]')).toBeVisible();
  expect(fixture.getDashboardPreference().key).toBe('cboard:dashboard-widgets:v1');
});
test('a stale layout save leaves the newer cross-device preference untouched', async ({ page }) => {
  const fixture = await prepare(page);
  await page.goto('/cboard/board');
  await page.getByRole('button', { name: 'Customize Dashboard' }).click();
  await page.getByRole('checkbox', { name: 'Groceries widget visibility' }).click();
  const remote = { version: 1, widgets: [{ id: 'today-agenda', size: 'expanded' }, { id: 'needs-attention', size: 'compact' }], pinnedTools: [] };
  fixture.simulateRemoteDashboardChange(remote);
  await page.getByRole('button', { name: 'Save layout' }).click();
  await expect(page.getByRole('region', { name: 'Notifications alt+T' }).getByText(/Another device saved a newer dashboard layout/)).toBeVisible();
  await expect(page.locator('[data-dashboard-widget="groceries"]')).toHaveCount(0);
  await expect(page.locator('[data-dashboard-widget="finance-overview"]')).toHaveCount(0);
  expect(fixture.getDashboardPreference().value.widgets.some(widget => widget.id === 'groceries')).toBe(false);
});

test('Profile settings stay usable across phone, tablet, desktop, and Matrix theme', async ({ page }) => {
  const fixture = await prepare(page);
  await page.goto('/cboard/account');
  await expect(page.getByRole('heading', { name: 'Profile & security' })).toBeVisible();
  for (const width of [390, 768, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('link', { name: 'Data & backup' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  }
  await page.getByLabel('Display name').fill('Ayyaz QA');
  await page.getByLabel('Username').fill('today_qa');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect.poll(() => fixture.profileSaveCalls()).toBe(1);
  await page.getByLabel('Current password').fill('current-password');
  await page.getByLabel('New password', { exact: true }).fill('new-password');
  await page.getByLabel('Confirm new password').fill('different-password');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByText('The new passwords do not match.').first()).toBeVisible();
  await page.getByRole('link', { name: 'Connected apps' }).click();
  await expect(page.locator('#connected-apps')).toBeInViewport();
  await page.locator('.gmail-privacy-disclosure > summary').click();
  await expect(page.getByText('Requested permission: read-only Gmail access.')).toBeVisible();
  await page.locator('#data-section').scrollIntoViewIfNeeded();
  await page.locator('.backup-disclosure > summary').first().click();
  await expect(page.getByRole('button', { name: 'Review selected apps' })).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'matrix'; });
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.account-section-nav')).backgroundColor)).toBeTruthy();
  await page.locator('html').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus-visible')).toHaveCount(1);
});