import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAttentionItems, summarizeWeightEntries, summarizeFoodDay, summarizeShoppingList } from './lifeOverview.js';
import { emptyDay, foodItem, newMeal } from '../diary/diaryData.js';

const now = new Date('2026-11-21T10:00:00Z');

test('attention prioritizes overdue commitments before due-today actions', () => {
  const rows = buildAttentionItems({ now, items: [
    { type: 'task', id: 'today', title: 'Call dentist', dueAt: '2026-11-21T12:00:00Z' },
    { type: 'reminder', id: 'late', title: 'Submit form', dueAt: '2026-11-20T12:00:00Z' },
  ] });
  assert.deepEqual(rows.map(row => row.id), ['shared:reminder:late', 'shared:task:today']);
});

test('attention suppresses a module bill duplicated by a shared reminder', () => {
  const rows = buildAttentionItems({ now,
    items: [{ type: 'reminder', id: 'bill', title: 'Car payment payment', dueAt: '2026-11-19T08:00:00Z' }],
    finance: { overduePayments: [{ id: 'bill', title: 'Car payment', dueDate: '2026-11-19' }] },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'Reminders');
});

test('attention omits future tasks without a supported near-term signal and keeps stable actions', () => {
  const rows = buildAttentionItems({ now, items: [
    { type: 'task', id: 'future', title: 'Later', dueAt: '2026-11-25T12:00:00Z' },
  ], finance: { upcomingPayments: [{ id: 'payment-1', title: 'Insurance', dueDate: '2026-11-22' }] },
    training: { todayPlan: { date: '2026-11-21', name: 'Push', exercises: 3 } },
  });
  assert.deepEqual(rows.map(row => row.id), ['training:2026-11-21', 'finance:payment-1']);
  assert.equal(rows[0].href, '/training');
});

test('weight summary shows the latest measurement and change from its prior entry', () => {
  const [latest, previous] = summarizeWeightEntries([
    { date: '2026-11-24', weight_kg: '81.2' },
    { date: '2026-11-20', weight_kg: '82' },
  ]);
  assert.equal(latest.date, '2026-11-24');
  assert.equal(latest.weightKg, 81.2);
  assert.ok(Math.abs(latest.changeKg + 0.8) < 1e-10);
  assert.equal(previous.changeKg, null);
  assert.deepEqual(summarizeWeightEntries([]), []);
});

test('food summary uses authoritative diary totals and only configured targets', () => {
  const item = foodItem({ quantity: 100, unit: 'g', calories: 200, protein: 10, carbs: 20, fat: 4 }, 'Meal');
  const meal = { ...newMeal('Lunch'), items: [item] };
  const result = summarizeFoodDay({ date: '2026-11-24', day: { ...emptyDay('2026-11-24'), meals: [meal] },
    targets: { calories: 2000, protein: 120, carbs: null, fat: 60 } });
  assert.equal(result.foodCount, 1);
  assert.equal(result.mealCount, 1);
  assert.deepEqual(result.nutrients.calories, { value: 200, missing: 0, target: 2000 });
  assert.deepEqual(result.nutrients.protein, { value: 10, missing: 0, target: 120 });
  assert.equal(result.nutrients.carbs.target, null);
  assert.equal(result.nutrients.fat.value, 4);
});

test('food summary preserves partial nutrition and empty-day states', () => {
  const unknown = foodItem({ quantity: 1, unit: 'servings' }, 'Unknown');
  const day = { ...emptyDay('2026-11-24'), meals: [{ ...newMeal('Breakfast'), items: [unknown] }] };
  const partial = summarizeFoodDay({ date: day.date, day, targets: { calories: 1800 } });
  assert.equal(partial.foodCount, 1);
  assert.equal(partial.nutrients.calories.value, null);
  assert.equal(partial.nutrients.calories.missing, 1);
  assert.equal(summarizeFoodDay({ date: day.date }).foodCount, 0);
  assert.equal(summarizeFoodDay({ date: day.date }).nutrients.protein.value, null);
});

test('shopping summary counts active entries and previews only explicitly unchecked items', () => {
  assert.deepEqual(summarizeShoppingList([
    { name: 'Apples' }, { name: 'Milk', checked: true }, { name: 'Bread', checked: false },
    { name: 'Rice' }, { name: 'Tea' },
  ]), { activeCount: 4, preview: ['Apples', 'Bread', 'Rice'] });
  assert.deepEqual(summarizeShoppingList([]), { activeCount: 0, preview: [] });
});
