import test from 'node:test';
import assert from 'node:assert/strict';
import { listCases, getCase } from '../src/shared/catalog.ts';
import { evaluateSkinPriceManipulation, volumeWeightedMedian } from '../src/shared/cs2-venue-router.ts';
import { CURRENCY } from '../src/shared/currency.ts';
import { withdrawalEta } from '../src/shared/withdrawal-eta.ts';

test('P43: стратифицированная лестница 42 кейсов CS2 охватывает бюджет, про-сборки и VIP хайролл 1 400+ ₽', () => {
  const cases = listCases();
  assert.equal(cases.length, 42);
  const prices = cases.map((c) => c.price);
  assert.ok(Math.min(...prices) <= 60, 'есть доступные стартовые кейсы до 60 ₽');
  assert.ok(Math.max(...prices) >= 1400, 'есть элитные ножевые/перчаточные VIP-синдикаты от 1 400 ₽');

  const highroll = cases.filter((c) => c.price >= 245);
  assert.ok(highroll.length >= 10, `в хайролл-сегменте достаточно сборок (${highroll.length})`);

  // У VIP-синдикатов отрезан дешёвый Mil-Spec филлер, а шансы строго суммируются в 1.0
  const vip = getCase('crate-4880');
  assert.ok(vip);
  assert.equal(
    vip.contents.some((item) => item.rarity === 'Mil-Spec Grade' || item.rarity === 'Restricted'),
    false,
    'VIP-синдикат содержит только Засекреченное, Тайное и ★ Редкое',
  );
  const chanceSum = vip.contents.reduce((sum, item) => sum + item.chance, 0);
  assert.ok(Math.abs(chanceSum - 1) < 1e-6);

  // Нет ИИ-фиолетового акцента #a06bff в каталоге
  assert.equal(cases.some((c) => c.accent.toLowerCase() === '#a06bff'), false);
});

test('P43: MIT volumeWeightedMedian не сдвигается от одиночного wash-trade спайка (s96488-dev/cs-case-tracker)', () => {
  const median = volumeWeightedMedian([
    { priceRub: 960, volume: 18 },
    { priceRub: 1000, volume: 24 },
    { priceRub: 1040, volume: 12 },
    { priceRub: 8900, volume: 1 }, // одиночная манипулятивная сделка на Steam
  ]);
  assert.equal(median, 1000);
});

test('P43: evaluateSkinPriceManipulation отсекает памп StatTrak Well-Worn и сохраняет входную маржу владельца', () => {
  const pumped = evaluateSkinPriceManipulation({
    marketHashName: 'StatTrak™ MP9 | Food Chain (Well-Worn)',
    rawSteamPriceRub: 4800,
    catalogBaselineRub: 1200,
  });
  assert.equal(pumped.manipulated, true);
  assert.ok(pumped.fairLiquidMedianRub <= 1250);
  assert.ok(pumped.safeDepositCreditRub <= Math.round(pumped.fairLiquidMedianRub * 0.8));
  assert.ok(pumped.ownerDepositSpreadRub >= 200);

  const liquid = evaluateSkinPriceManipulation({
    marketHashName: 'AK-47 | Asiimov (Field-Tested)',
    rawSteamPriceRub: 3250,
    catalogBaselineRub: 3150,
  });
  assert.equal(liquid.manipulated, false);
  assert.ok(liquid.safeDepositCreditRub < liquid.fairLiquidMedianRub);
  assert.ok(liquid.ownerDepositSpreadRub > 0);
});

test('P43: единая валюта RUB/₽ и чистые коммерческие тексты статусов без пугающих оговорок', () => {
  assert.equal(CURRENCY.code, 'RUB');
  assert.equal(CURRENCY.short, '₽');

  const eta = withdrawalEta({
    status: 'pending',
    createdAt: new Date().toISOString(),
    etaHours: 12,
    queueAhead: 1,
  });
  assert.equal(eta.detail.includes('не гарантия'), false);
});
