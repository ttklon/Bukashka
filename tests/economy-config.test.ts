import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_ECONOMY,
  caseMargin,
  casePriceOf,
  caseRtp,
  contractRtp,
  normalizeEconomyConfig,
  publicEconomy,
  type EconomyConfig,
} from '../src/shared/economy-config.ts';

test('настройки по умолчанию валидны и дают целевую маржу', () => {
  const { config, warnings } = normalizeEconomyConfig(DEFAULT_ECONOMY);
  assert.deepEqual(warnings, []);
  assert.equal(config.targetRtp, 0.94);
  assert.equal(config.casePriceMode, 'target-rtp');
  assert.ok(config.sellbackRate > 0.5 && config.sellbackRate <= 1);
  assert.ok(contractRtp(config) > 0 && contractRtp(config) < 1);
});

test('цена кейса в режиме target-rtp держится около целевого возврата', () => {
  const config = { ...DEFAULT_ECONOMY, targetRtp: 0.94 };
  const price = casePriceOf('c1', 100, 1000, config);
  assert.equal(price, 1064); // 1000 / 0.94 ≈ 1063,8; округляем до капли
  const rtp = caseRtp(1000, price);
  assert.ok(rtp > 0.93 && rtp < 0.95, `RTP ${rtp}`);
  assert.ok(caseMargin(1000, price) > 5 && caseMargin(1000, price) < 7);
});

test('ручная цена важнее режима, а каталог — запасной вариант', () => {
  const manual: EconomyConfig = {
    ...DEFAULT_ECONOMY,
    casePriceOverrides: { 'c1': 777 },
  };
  // Ручная цена ниже пола не может продавать кейс в минус: 1000 / 0,98 = 1021.
  assert.equal(casePriceOf('c1', 100, 1000, manual), 1021);
  const catalog: EconomyConfig = { ...DEFAULT_ECONOMY, casePriceMode: 'catalog' };
  assert.equal(casePriceOf('c1', 123, 80, catalog), 123);
});

test('нормализация чинит мусор и объясняет, что не так', () => {
  const { config, warnings } = normalizeEconomyConfig({
    targetRtp: 99,
    sellbackRate: 0.1,
    upgradeEdge: 5,
    minesEdge: 5,
    plinkoEdge: 5,
    diceEdge: 5,
    wheelEdge: 5,
    contractBandLow: 0.95,
    contractBandHigh: 0.4,
    dailyBonus: -100,
    welcomeBonus: 'abc',
    casePriceOverrides: { good: 250, bad: -4, wow: 'x' },
    vipBoost: 9,
    referralPercent: 999,
  });
  assert.equal(config.targetRtp, 0.98);
  assert.equal(config.sellbackRate, 0.5);
  assert.equal(config.upgradeEdge, 0.3);
  assert.equal(config.minesEdge, 0.3);
  assert.equal(config.plinkoEdge, 0.3);
  assert.equal(config.diceEdge, 0.3);
  assert.equal(config.wheelEdge, 0.3);
  assert.ok(config.contractBandHigh >= config.contractBandLow + 0.05);
  assert.equal(config.dailyBonus, 0);
  assert.equal(config.welcomeBonus, DEFAULT_ECONOMY.welcomeBonus);
  assert.deepEqual(config.casePriceOverrides, { good: 250 });
  assert.equal(config.vipBoost, 2);
  assert.equal(config.referralPercent, 20);
  assert.ok(warnings.length > 0);
});

test('публичная часть не отдаёт служебные поля', () => {
  const view = publicEconomy(DEFAULT_ECONOMY);
  assert.equal('updatedBy' in view, false);
  assert.equal('casePriceOverrides' in view, false);
  assert.equal(view.referralL2Percent, DEFAULT_ECONOMY.referralL2Percent);
});

test('цена своего кейса не подменяется глобальным целевым RTP', () => {
  const config = { ...DEFAULT_ECONOMY, casePriceMode: 'target-rtp' as const, targetRtp: 0.94 };
  assert.equal(casePriceOf('custom-abc', 120, 80, config), 120);
  assert.equal(casePriceOf('crate-4880', 120, 80, config), Math.max(25, Math.round(80 / 0.94)));
  assert.equal(casePriceOf('custom-abc', 120, 80, { ...config, casePriceOverrides: { 'custom-abc': 135 } }), 135);
});
