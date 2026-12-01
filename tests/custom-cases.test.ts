import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUSTOM_CASE_ITEMS_MIN,
  CUSTOM_CASE_LIMIT,
  caseEconomy,
  caseCount,
  itemCount,
  customCaseSnapshot,
  findCustomCase,
  getCase,
  listCases,
  previewCustomCase,
  simulateCustomCase,
  syncCustomCases,
  type CustomCaseSpec,
} from '../src/shared/catalog.ts';

const ITEMS = [
  'skin-f945b5be9ee1', // PP-Bizon | Jungle Slipstream, Mil-Spec, 25
  'skin-91a429af4a60', // AK-47 | Redline, Classified, 105
  'skin-4f8d99d09ded', // AWP | Dragon Lore, Covert, 725
];

function spec(patch: Partial<CustomCaseSpec> = {}): CustomCaseSpec {
  return {
    id: 'custom-test-01',
    name: 'Тестовый кейс',
    itemIds: ITEMS,
    price: 0,
    published: false,
    createdAt: '2026-11-30T10:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
    ...patch,
  };
}

test('конструктор: EV, цена и RTP считаются от весов редкостей', () => {
  const preview = previewCustomCase(ITEMS, 0);
  assert.equal(preview.items, 3);
  assert.equal(preview.missing.length, 0);
  assert.ok(preview.ev > 0);
  assert.equal(preview.price, Math.max(25, Math.round(preview.ev / 0.94)));
  assert.equal(preview.rtp, Math.round((preview.ev / preview.price) * 1000) / 10);
  assert.ok(Math.abs(preview.rtp - 94) <= 2, `RTP ${preview.rtp}`);
  const totalChance = preview.tiers.reduce((sum, tier) => sum + tier.chance, 0);
  assert.ok(Math.abs(totalChance - 100) < 0.5, `сумма весов ${totalChance}`);
  assert.equal(preview.tiers.find((tier) => tier.tier === 'Covert')?.chance, 0.8);
});

test('конструктор: дешёвые редкости поднимаются в Mil-Spec и не выпадают', () => {
  const cheap = previewCustomCase(
    ['skin-430436880a99', 'skin-c2fe14e6707a', 'skin-91a429af4a60'], // Industrial/Consumer/Classified
    0,
  );
  assert.equal(cheap.items, 3);
  assert.ok(cheap.tiers.some((tier) => tier.tier === 'Mil-Spec Grade' && tier.count === 2));
  assert.equal(cheap.missing.length, 0);
});

test('конструктор: дубли, неизвестные id и ручная цена', () => {
  const duplicate = previewCustomCase([...ITEMS, ITEMS[0]], 0);
  assert.equal(duplicate.items, 3);
  const missing = previewCustomCase([ITEMS[0], 'skin-nope'], 999);
  assert.deepEqual(missing.missing, ['skin-nope']);
  assert.equal(missing.price, 999);
  assert.equal(missing.rtp, Math.round((missing.ev / 999) * 1000) / 10);
  const tiny = previewCustomCase(ITEMS, 1);
  assert.equal(tiny.price, 25, 'пол цены не даёт кейсу стоить дешевле 25 капель');
});

test('реестр: черновик скрыт от игроков, публикация открывает кейс', () => {
  try {
    syncCustomCases([spec()]);
    assert.equal(findCustomCase('custom-test-01')?.contents.length, 3);
    assert.equal(getCase('custom-test-01'), null);
    assert.equal(listCases().some((row) => row.id === 'custom-test-01'), false);
    assert.equal(listCases(undefined, { includeDrafts: true }).some((row) => row.id === 'custom-test-01'), true);

    const draft = caseEconomy({ includeDrafts: true }).find((row) => row.id === 'custom-test-01');
    assert.ok(draft);
    assert.equal(draft.custom, true);
    assert.equal(draft.published, false);

    const baseCases = caseCount();
    const baseItems = itemCount();
    syncCustomCases([spec({ published: true, price: 30 })]);
    assert.equal(caseCount(), baseCases + 1);
    assert.equal(itemCount(), baseItems + 3);
    assert.equal(getCase('custom-test-01')?.price, 30);
    assert.equal(listCases().some((row) => row.id === 'custom-test-01'), true);
    const snapshot = customCaseSnapshot().find((row) => row.id === 'custom-test-01');
    assert.equal(snapshot?.contents.length, 3);
    assert.equal(snapshot?.rtp, Math.round((snapshot!.ev / 30) * 1000) / 10);
  } finally {
    syncCustomCases([]);
  }
});

test('реестр: невалидные кейсы и лишние сверх лимита молча отбрасываются', () => {
  const many = Array.from({ length: CUSTOM_CASE_LIMIT + 3 }, (_, index) =>
    spec({ id: `custom-limit-${index}`, name: `Кейс ${index}` }),
  );
  const short = spec({ id: 'custom-short', name: 'Короткий', itemIds: ITEMS.slice(0, CUSTOM_CASE_ITEMS_MIN), price: 30 });
  try {
    syncCustomCases([...many, short, spec({ id: 'wrong-prefix', name: 'Мимо' })]);
    assert.equal(customCaseSnapshot().length, CUSTOM_CASE_LIMIT);
    assert.equal(findCustomCase('custom-short'), null);
    assert.equal(findCustomCase('wrong-prefix'), null);
  } finally {
    syncCustomCases([]);
  }
});

test('симулятор: детерминированный рил и вероятность топ-дропа', () => {
  const first = simulateCustomCase(ITEMS, 90, 3000, 'seed-a');
  const second = simulateCustomCase(ITEMS, 90, 3000, 'seed-a');
  assert.equal(first.rolls, 3000);
  assert.equal(first.topHits, second.topHits);
  assert.equal(first.topChance > 0, true);
  assert.equal(first.samples.length, 24);
  assert.ok(first.lossRate > 50);
  assert.ok(first.medianMultiple > 0);
  assert.ok(first.topChanceLow <= first.topObserved && first.topObserved <= first.topChanceHigh);
  assert.ok(first.topChanceMargin > 0 && first.topChanceMargin < 100);
});
