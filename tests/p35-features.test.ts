import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFlashSchedule, MAX_FLASH_RTP } from '../src/shared/flash-sale.ts';
import {
  inspectSkinPattern,
  MAX_CHANGER_EDGE,
  MIN_CHANGER_EDGE,
  quoteSkinExchange,
} from '../src/shared/skin-changer.ts';
import { evaluateProfitValve } from '../src/shared/profit-valve.ts';
import { buildOwnerPnl } from '../src/shared/owner-pl.ts';

test('flash-sale: держит скидку строго внутри коридора RTP владельца и стоп-крана маржи', () => {
  const candidates = [
    { id: 'c1', name: 'Бюджет', basePrice: 60, ev: 54 },
    { id: 'c2', name: 'Средний', basePrice: 120, ev: 110 },
    { id: 'c3', name: 'Старший', basePrice: 300, ev: 276 },
    { id: 'c4', name: 'Премиум', basePrice: 800, ev: 736 },
    { id: 'tight', name: 'Тонкий', basePrice: 100, ev: 97.5 }, // слишком тонкая маржа — не должен попасть в скидку
  ];

  const schedule = buildFlashSchedule(candidates, {
    now: Date.UTC(2026, 10, 30, 12, 0, 0),
    enabled: true,
    targetRtp: 0.94,
    sellbackRate: 0.9,
  });

  assert.equal(schedule.active, true);
  assert.ok(schedule.deals.length > 0 && schedule.deals.length <= 4);
  assert.equal(
    schedule.deals.some((s) => s.caseId === 'tight'),
    false,
    'кейс с EV 97.5% не получает скидку',
  );

  for (const deal of schedule.deals) {
    assert.ok(deal.newPrice < deal.oldPrice);
    assert.ok(
      deal.rtpAfterDiscount <= 0.94 + 0.018 + 0.0001,
      `RTP ${deal.rtpAfterDiscount} обязан быть внутри коридора цели`,
    );
    assert.ok(deal.rtpAfterDiscount <= MAX_FLASH_RTP);
    assert.ok(deal.effectiveCashEdgePct >= 6);
  }

  const nextSlot = buildFlashSchedule(candidates, {
    now: Date.UTC(2026, 10, 30, 16, 0, 1),
    enabled: true,
    targetRtp: 0.94,
  });
  assert.notEqual(schedule.slot, nextSlot.slot);

  const pausedByMargin = buildFlashSchedule(candidates, {
    now: Date.now(),
    enabled: true,
    realizedOwnerMargin: 0.01,
  });
  assert.equal(pausedByMargin.active, false);
  assert.equal(pausedByMargin.pausedByMarginGuard, true);
  assert.equal(pausedByMargin.deals.length, 0);
});

test('skin-changer: исключает арбитраж, удерживает комиссию владельца и считает доплату/сдачу', () => {
  // Обмен с доплатой с баланса
  const topUpQuote = quoteSkinExchange({
    sourcePrices: [200, 300], // 500 gross -> 460 credit при 8%
    targetPrice: 600,
    userBalance: 500,
    changerEdge: 0.08,
    sellbackRate: 0.9,
  });
  assert.equal(topUpQuote.ok, true);
  assert.equal(topUpQuote.exchangeCredit, 460);
  assert.equal(topUpQuote.cashTopUp, 140);
  assert.equal(topUpQuote.cashChange, 0);
  assert.ok(topUpQuote.ownerProfit > 0, 'прибыль владельца на обмене строго положительна');

  // Обмен со сдачей на баланс без обхода sellback-дисконта
  const changeQuote = quoteSkinExchange({
    sourcePrices: [1000], // 920 credit
    targetPrice: 700,
    userBalance: 0,
    changerEdge: 0.08,
    sellbackRate: 0.9,
  });
  assert.equal(changeQuote.ok, true);
  assert.equal(changeQuote.cashTopUp, 0);
  assert.ok(changeQuote.cashChange > 0 && changeQuote.cashChange < 300 * 0.9);
  assert.ok(changeQuote.ownerProfit >= 70, 'владелец зарабатывает и комиссию обмена, и спред на сдаче');

  // Защита от обналичивания через копеечный скин
  const bypassAttempt = quoteSkinExchange({
    sourcePrices: [1000],
    targetPrice: 50,
    userBalance: 0,
    changerEdge: 0.08,
    sellbackRate: 0.9,
  });
  assert.equal(bypassAttempt.ok, false);
  assert.equal(bypassAttempt.reason, 'target_too_cheap');

  // Зажим границ комиссии
  const clampedLow = quoteSkinExchange({
    sourcePrices: [500],
    targetPrice: 480,
    userBalance: 100,
    changerEdge: -0.5,
  });
  assert.equal(clampedLow.feeRate, MIN_CHANGER_EDGE);

  const clampedHigh = quoteSkinExchange({
    sourcePrices: [500],
    targetPrice: 480,
    userBalance: 200,
    changerEdge: 0.99,
  });
  assert.equal(clampedHigh.feeRate, MAX_CHANGER_EDGE);
});

test('skin-changer: инспектор паттерна стабильно определяет износ, seed и редкие фазы', () => {
  const a = inspectSkinPattern('uid-karambit-fade-01', 0.0124, '★ Karambit | Fade');
  const b = inspectSkinPattern('uid-karambit-fade-01', 0.0124, '★ Karambit | Fade');
  assert.deepEqual(a, b);
  assert.equal(a.wearCode, 'FN');
  assert.ok(a.paintSeed >= 1 && a.paintSeed <= 1000);
  assert.ok(a.specialTag?.includes('% Fade'));

  const doppler = inspectSkinPattern('uid-m9-doppler', 0.08, '★ M9 Bayonet | Doppler');
  assert.equal(doppler.wearCode, 'MW');
  assert.ok(Boolean(doppler.specialTag));
});

test('profit-valve: автоматически дросселирует бесплатные раздачи при перерасходе бюджета', () => {
  const healthy = evaluateProfitValve({
    stakes24h: 50_000,
    bonuses24h: 1_000, // 2% при капе 4%
    bonusBudgetCapPct: 0.04,
    baseDailyBonus: 20,
  });
  assert.equal(healthy.bonusThrottleActive, false);
  assert.equal(healthy.promoRedeemAllowed, true);
  assert.equal(healthy.effectiveDailyBonus, 20);

  const throttled = evaluateProfitValve({
    stakes24h: 20_000,
    bonuses24h: 1_500, // 7.5% > 4%
    bonusBudgetCapPct: 0.04,
    baseDailyBonus: 20,
  });
  assert.equal(throttled.bonusThrottleActive, true);
  assert.equal(throttled.promoRedeemAllowed, false);
  assert.equal(throttled.effectiveDailyBonus, 5);
});

test('owner-pl: обмены скинов (Апгрейд, Контракты, Обменник) не раздувают денежный выплаченный приз', () => {
  const report = buildOwnerPnl(
    [
      {
        id: 'u-real',
        name: 'Игрок Арены',
        balance: 200,
        inventoryValue: 900,
        depositedTotal: 2000,
        withdrawnDone: 0,
        withdrawnPending: 0,
        spent: 1800,
        // 1600 выбито из кейсов + 500 из контракта + 900 из обменника = 3000 в кумулятивном stats.won
        won: 3000,
        upgradeWon: 0,
        contractWon: 500,
        changerWon: 900,
        soldValue: 700,
        soldPayout: 630,
        bonusValue: 50,
        freeCaseValue: 0,
        referralEarned: 0,
        modes: {
          cases: { stake: 1800, payout: 1600 },
          contract: { stake: 1520, payout: 1400 },
        },
        ledger: [],
      },
    ],
    { days: 7, targetRtp: 0.92 },
  );

  assert.equal(report.turnover - report.grossGgr, 1600);
  assert.equal(report.grossGgr, 200);
  assert.equal(report.sellbackProfit, 70);
  assert.equal(report.exchangeBurnProfit, 120);
  assert.ok(report.netRevenue > 0);
});
