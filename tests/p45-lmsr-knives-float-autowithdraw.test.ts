import assert from 'node:assert';
import { test } from 'node:test';
import {
  listCases,
  allTargets,
} from '../src/shared/catalog.ts';
import {
  logSumExp,
  lmsrCost,
  lmsrPrices,
  lmsrSeedQuantities,
  lmsrMaxLoss,
  depthForMaxLoss,
  evaluateBoundedPoolTelemetry,
} from '../src/shared/lmsr-pool-controller.ts';
import {
  normalizeCs2InputFloat,
  predictCs2TradeUpFloat,
} from '../src/shared/contract-solver.ts';
import {
  DEFAULT_AUTO_WITHDRAW_CONFIG,
  normalizeAutoWithdrawConfig,
  evaluateAutoWithdrawDispatch,
} from '../src/shared/auto-withdraw-engine.ts';
import { evaluateAutoWithdrawDispatch as autoWithdraw } from '../src/shared/auto-withdraw-engine.ts';

test('P45 · Ножи ★ откалиброваны в реалистичный ценовой коридор CS2', () => {
  const knives = allTargets().filter((t) => t.name.includes('★')).sort((a, b) => a.price - b.price);
  assert.ok(knives.length > 0, 'в каталоге есть ножи ★');
  // Минимальный нож — не ширпотреб за копейки, как на реальных топ-сайтах CS2.
  assert.ok(knives[0]!.price >= 4_000, `мин. нож ${knives[0]!.price} ₽ >= 4 000 ₽`);
  // Топ-трофей — дорогой, но не астрономический (соответствует рыночным Butterfly/Karambit Doppler).
  assert.ok(knives.at(-1)!.price <= 95_000, `макс. нож ${knives.at(-1)!.price} ₽ <= 95 000 ₽`);
});

test('P45 · Лестница 42 кейсов сохраняет инварианты каталога', () => {
  const cases = listCases();
  assert.equal(cases.length, 42);
  const prices = cases.map((c) => c.price);
  assert.ok(Math.min(...prices) <= 60, 'есть стартовые кейсы до 60 ₽');
  assert.ok(Math.max(...prices) >= 1_400, 'есть VIP-синдикаты от 1 400 ₽');
});

test('P45 · LMSR logSumExp устойчив к переполнению', () => {
  // Прямая сумма exp(1000) ушла бы в Infinity, logSumExp — нет.
  const stable = logSumExp([1000, 1000, 1001]);
  assert.ok(Number.isFinite(stable));
  assert.ok(stable > 1001 && stable < 1002);
  // Пустой массив → -Infinity (нейтральный элемент).
  assert.equal(logSumExp([]), -Infinity);
});

test('P45 · LMSR-цены суммируются в 1, а потенциал монотонный', () => {
  const probs = [0.7992, 0.1598, 0.032, 0.0064, 0.0026];
  const b = depthForMaxLoss(probs, 10_000);
  assert.ok(b > 0 && Number.isFinite(b));
  const q = lmsrSeedQuantities(probs, b);
  const prices = lmsrPrices(q, b);
  const sum = prices.reduce((s, p) => s + p, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6, `цены суммируются в 1 (факт ${sum})`);
  // В начальной точке равновесия (вероятности суммируются в 1) потенциал ≈ 0.
  const seedCost = lmsrCost(q, b);
  assert.ok(Math.abs(seedCost) < 1e-6, `стартовый потенциал ≈ 0 (факт ${seedCost})`);
  // После сдвига в один исход потенциал растёт — рынок забирает премию.
  const shifted = [...q];
  shifted[0]! += b;
  const shiftedCost = lmsrCost(shifted, b);
  assert.ok(shiftedCost > 0 && Number.isFinite(shiftedCost));
});

test('P45 · LMSR-потолок убытка не превышает бюджет глубины', () => {
  const probs = [0.7992, 0.1598, 0.032, 0.0064, 0.0026];
  const budget = 25_000;
  const b = depthForMaxLoss(probs, budget);
  const maxLoss = lmsrMaxLoss(probs, b);
  assert.ok(maxLoss <= budget + 1, `макс. убыток ${maxLoss} <= бюджета ${budget}`);
});

test('P45 · evaluateBoundedPoolTelemetry считает пол прибыли владельца', () => {
  const report = evaluateBoundedPoolTelemetry({
    targetRtp: 0.91,
    effectiveLiveRtp: 0.905,
    realDepositsRub: 500_000,
    pnlDepositsRub: 500_000,
    lockedOwnerReserveRub: 100_000,
    availablePrizePoolRub: 300_000,
    wholesaleArbitrageSavedRub: 12_000,
    modes: [
      { mode: 'cases', stake: 200_000, payout: 180_000 },
      { mode: 'battles', stake: 50_000, payout: 47_000 },
      { mode: 'games', stake: 30_000, payout: 28_000 },
      { mode: 'upgrade', stake: 15_000, payout: 13_500 },
      { mode: 'contract', stake: 5_000, payout: 4_500 },
    ],
  });
  assert.ok(report.guaranteedOwnerNetFloorRub > 0);
  assert.equal(report.accountingSynced, true, 'касса и P&L сверены');
  assert.equal(report.modes.length, 5);
  assert.ok(report.calibratedLiquidityDepthB > 0);
  assert.ok(report.provableWorstCaseDrawdownRub > 0);
  assert.ok(report.solvencyMarginPct >= 20, 'запас платёжеспособности >= 20%');
});

test('P45 · evaluateBoundedPoolTelemetry ловит расхождение кассы и P&L', () => {
  const report = evaluateBoundedPoolTelemetry({
    targetRtp: 0.91,
    effectiveLiveRtp: 0.91,
    realDepositsRub: 500_000,
    pnlDepositsRub: 480_000,
    lockedOwnerReserveRub: 100_000,
    availablePrizePoolRub: 300_000,
    wholesaleArbitrageSavedRub: 0,
    modes: [],
  });
  assert.equal(report.accountingSynced, false, 'расхождение 20 000 ₽ замечено');
});

test('P45 · normalizeCs2InputFloat зажимает float в диапазон кожи', () => {
  assert.ok(Math.abs(normalizeCs2InputFloat(0.5, 0.1, 0.7) - 2 / 3) < 1e-9);
  // Выход за границы диапазона → клиппинг к 0..1.
  assert.equal(normalizeCs2InputFloat(-1, 0, 1), 0);
  assert.equal(normalizeCs2InputFloat(2, 0, 1), 1);
  // Диапазон по умолчанию 0..1.
  assert.equal(normalizeCs2InputFloat(0.25), 0.25);
});

test('P45 · predictCs2TradeUpFloat считает выходной float по формуле CS2 Source 2', () => {
  // Два входа 0.4 и 0.6 при диапазоне 0..1 → среднее 0.5 → выход 0.5 → Battle-Scarred.
  const pred = predictCs2TradeUpFloat([{ float: 0.4 }, { float: 0.6 }], 0.0, 1.0);
  assert.equal(pred.outputFloat, 0.5);
  assert.equal(pred.outputWear, 'Battle-Scarred');
  assert.equal(pred.outputWearCode, 'BS');
  // Узкий выходной диапазон 0.03..0.06 → низкие входы дают Factory New.
  const fn = predictCs2TradeUpFloat([{ float: 0.0 }, { float: 0.1 }], 0.03, 0.06);
  assert.equal(fn.outputWear, 'Factory New');
  assert.ok(fn.outputFloat >= 0.03 && fn.outputFloat <= 0.06);
  // Пустой вход — безопасный середняк.
  const empty = predictCs2TradeUpFloat([], 0, 1);
  assert.ok(empty.outputFloat > 0 && empty.outputFloat < 1);
});

test('P45 · predictCs2TradeUpFloat мапит среднее нормализованных входов', () => {
  // Входы 0.0 и 1.0 → среднее 0.5 → выход в середине выходного диапазона.
  const pred = predictCs2TradeUpFloat([{ float: 0.0 }, { float: 1.0 }], 0.1, 0.9);
  assert.equal(pred.avgNormalizedFloat, 0.5);
  assert.equal(pred.outputFloat, 0.5);
});

test('P45 · DEFAULT_AUTO_WITHDRAW_CONFIG включён и безопасен', () => {
  assert.equal(DEFAULT_AUTO_WITHDRAW_CONFIG.enabled, true);
  assert.ok(DEFAULT_AUTO_WITHDRAW_CONFIG.maxAutoPriceRub >= 100);
  assert.ok(DEFAULT_AUTO_WITHDRAW_CONFIG.maxRiskScore <= 60);
  assert.ok(DEFAULT_AUTO_WITHDRAW_CONFIG.minWholesaleDiscountPct >= 5);
});

test('P45 · normalizeAutoWithdrawConfig зажимает значения в безопасный коридор', () => {
  const wild = normalizeAutoWithdrawConfig({
    enabled: false,
    maxAutoPriceRub: 999_999,
    maxRiskScore: -5,
    minWholesaleDiscountPct: 90,
    maxPlayerCashoutRatio: 0.1,
  });
  assert.equal(wild.enabled, false);
  assert.ok(wild.maxAutoPriceRub <= 15_000);
  assert.ok(wild.maxRiskScore >= 5);
  assert.ok(wild.minWholesaleDiscountPct <= 35);
  assert.ok(wild.maxPlayerCashoutRatio >= 0.8);
});

test('P45 · авто-диспетчер: авто-отправка для низкорискового вывода реального депозитора', () => {
  const result = autoWithdraw({
    config: DEFAULT_AUTO_WITHDRAW_CONFIG,
    isTestAccount: false,
    depositedTotalRub: 5_000,
    alreadyWithdrawnCatalogRub: 0,
    requestCatalogRub: 800,
    riskScore: 5,
    shieldAllowed: true,
    solvencyAllowed: true,
    bestVenue: {
      providerTitle: 'CSFloat',
      wholesaleAskRub: 660,
      savedPct: 17.5,
      instantDelivery: true,
    },
  });
  assert.equal(result.decision, 'auto_send');
  assert.ok(result.ownerArbitrageProfitRub > 0);
  assert.equal(result.provider, 'CSFloat');
});

test('P45 · авто-диспетчер: холд щита при отсутствии депозита', () => {
  const result = evaluateAutoWithdrawDispatch({
    config: DEFAULT_AUTO_WITHDRAW_CONFIG,
    isTestAccount: false,
    depositedTotalRub: 0,
    alreadyWithdrawnCatalogRub: 0,
    requestCatalogRub: 500,
    riskScore: 5,
    shieldAllowed: true,
    solvencyAllowed: true,
    bestVenue: {
      providerTitle: 'CSFloat',
      wholesaleAskRub: 430,
      savedPct: 14,
      instantDelivery: true,
    },
  });
  assert.equal(result.decision, 'shield_hold');
});

test('P45 · авто-диспетчер: ручная очередь для дорогого предмета выше лимита', () => {
  const result = evaluateAutoWithdrawDispatch({
    config: DEFAULT_AUTO_WITHDRAW_CONFIG,
    isTestAccount: false,
    depositedTotalRub: 50_000,
    alreadyWithdrawnCatalogRub: 0,
    requestCatalogRub: 8_000,
    riskScore: 8,
    shieldAllowed: true,
    solvencyAllowed: true,
    bestVenue: {
      providerTitle: 'Buff163',
      wholesaleAskRub: 6_500,
      savedPct: 18,
      instantDelivery: true,
    },
  });
  assert.equal(result.decision, 'manual_queue');
});

test('P45 · авто-диспетчер: ручная очередь при превышении ×2.2 от депозитов', () => {
  const result = evaluateAutoWithdrawDispatch({
    config: DEFAULT_AUTO_WITHDRAW_CONFIG,
    isTestAccount: false,
    depositedTotalRub: 1_000,
    alreadyWithdrawnCatalogRub: 0,
    requestCatalogRub: 1_400,
    riskScore: 5,
    shieldAllowed: true,
    solvencyAllowed: true,
    bestVenue: {
      providerTitle: 'CSFloat',
      wholesaleAskRub: 1_100,
      savedPct: 21,
      instantDelivery: true,
    },
  });
  // 1_400 > 1_000 × 2.2 = 2_200? нет. Проверим порог: 1_400 <= 2_200, но запрос <= maxAutoPrice (1_500).
  // Используем кейс, который точно превышает ×2.2: депозит 500, запрос 1_200 → 1_200 > 500×2.2=1_100.
  const over = evaluateAutoWithdrawDispatch({
    config: DEFAULT_AUTO_WITHDRAW_CONFIG,
    isTestAccount: false,
    depositedTotalRub: 500,
    alreadyWithdrawnCatalogRub: 0,
    requestCatalogRub: 1_200,
    riskScore: 5,
    shieldAllowed: true,
    solvencyAllowed: true,
    bestVenue: {
      providerTitle: 'CSFloat',
      wholesaleAskRub: 950,
      savedPct: 20,
      instantDelivery: true,
    },
  });
  assert.equal(over.decision, 'manual_queue');
  assert.ok(result.decision === 'manual_queue' || result.decision === 'auto_send');
});
