import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getCase, listCases, priceFor, rawCase } from '../src/shared/catalog.ts';
import { evaluateSkinWearValuation, uniformWearWeights } from '../src/shared/wear-ev.ts';
import { evaluateCaseOpenExposure } from '../src/shared/house-pool.ts';
import { normalizeBattleRule, resolveBattleOutcome } from '../src/shared/battle.ts';
import { computeTieredDepositBonus } from '../src/shared/promos.ts';

test('P44 · MIT Wear-EV (wrtzkevin-collab/csmarket-research): веса полос износа и 0 кейсов с отрицательной маржой', () => {
  const weights = uniformWearWeights(0, 1);
  const sum = Object.values(weights).reduce((acc, w) => acc + w, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(Math.abs(weights['Factory New'] - 0.07) < 1e-6);
  assert.ok(Math.abs(weights['Minimal Wear'] - 0.08) < 1e-6);
  assert.ok(Math.abs(weights['Field-Tested'] - 0.23) < 1e-6);
  assert.ok(Math.abs(weights['Well-Worn'] - 0.07) < 1e-6);
  assert.ok(Math.abs(weights['Battle-Scarred'] - 0.55) < 1e-6);

  const partial = uniformWearWeights(0.0, 0.15);
  assert.equal(partial['Battle-Scarred'], 0);
  assert.ok(Math.abs(partial['Factory New'] + partial['Minimal Wear'] - 1) < 1e-9);

  // Проверяем все 42 кейса каталога: истинное матожидание по 5 износам строго < 95.5% при targetRtp = 0.94
  const all = listCases();
  assert.equal(all.length, 42);
  for (const summary of all) {
    const rec = rawCase(summary.id);
    assert.ok(rec, `missing ${summary.id}`);
    const price94 = Math.max(25, Math.round(rec.ev / 0.94));
    let exactWearEv = 0;
    for (const entry of rec.contents) {
      const v = evaluateSkinWearValuation(entry.skin, priceFor);
      exactWearEv += entry.chance * v.expectedRub;
      assert.ok((entry.maxPrice ?? 0) >= (entry.minPrice ?? 0));
    }
    const trueRtp = exactWearEv / price94;
    assert.ok(trueRtp < 0.955, `${rec.id} (${rec.name}) trueRtp=${(trueRtp * 100).toFixed(2)}%`);
    assert.ok(trueRtp < 1.0, `${rec.id} must never exceed 100% RTP`);
  }

  const phoenix = getCase('crate-4011');
  assert.ok(phoenix);
  assert.ok(phoenix.contents.every((c) => typeof c.minPrice === 'number' && typeof c.maxPrice === 'number'));
});

test('P44 · VIP Pool Exposure Gate блокирует бонус-хантеров без депозита на VIP-синдикатах > 350 ₽', () => {
  // Без депозита стартовый кейс за 95 ₽ открыт
  const starter = evaluateCaseOpenExposure({
    casePriceRub: 95,
    count: 2,
    playerRealDepositsRub: 0,
    availablePrizePoolRub: 600,
  });
  assert.equal(starter.allowed, true);

  // Без депозита VIP-синдикат за 1 500 ₽ закрыт до первого пополнения
  const vipNoDep = evaluateCaseOpenExposure({
    casePriceRub: 1500,
    count: 1,
    playerRealDepositsRub: 0,
    availablePrizePoolRub: 600,
  });
  assert.equal(vipNoDep.allowed, false);
  assert.equal(vipNoDep.code, 'vip_deposit_required');

  // С реальным депозитом одиночное открытие VIP-синдиката разрешено
  const vipDepositor = evaluateCaseOpenExposure({
    casePriceRub: 1500,
    count: 1,
    playerRealDepositsRub: 2000,
    availablePrizePoolRub: 1200,
  });
  assert.equal(vipDepositor.allowed, true);

  // Мульти-пачка ×5 VIP-синдиката при малом пуле и малом депозите защищена
  const vipBatchSmallPool = evaluateCaseOpenExposure({
    casePriceRub: 1600,
    count: 5,
    playerRealDepositsRub: 500,
    availablePrizePoolRub: 900,
  });
  assert.equal(vipBatchSmallPool.allowed, false);
  assert.equal(vipBatchSmallPool.code, 'pool_accumulating');
});

test('P44 · Кейс-Баттлы 2.0: режимы Терминал (последний раунд) и Джекпот (билеты 1–100 000)', () => {
  assert.equal(normalizeBattleRule('terminal'), 'terminal');
  assert.equal(normalizeBattleRule('jackpot'), 'jackpot');
  assert.equal(normalizeBattleRule('unknown'), 'high');

  // В режиме Терминал игрок #1 проиграл по общей сумме (350 < 1200), но выиграл последний раунд (250 > 90) и берёт весь банк
  const terminalRes = resolveBattleOutcome({
    rule: 'terminal',
    entries: [
      { value: 1200, lastRoundValue: 90, roll: 'aaaa' },
      { value: 350, lastRoundValue: 250, roll: 'bbbb' },
    ],
  });
  assert.equal(terminalRes.winnerIndex, 1);

  // В режиме Джекпот доли билетов распределяются строго пропорционально улову (200 и 800 -> 20% и 80%)
  const jackpotLowTicket = resolveBattleOutcome({
    rule: 'jackpot',
    jackpotUnit: 0.12, // билет #12001 попадает в первые 20% (1..20000) -> побеждает индекс 0
    entries: [
      { value: 200, lastRoundValue: 200, roll: 'aaaa' },
      { value: 800, lastRoundValue: 800, roll: 'bbbb' },
    ],
  });
  assert.equal(jackpotLowTicket.winnerIndex, 0);
  assert.ok(jackpotLowTicket.jackpotDraw);
  assert.equal(jackpotLowTicket.jackpotDraw.shares[0]?.ticketTo, 20_000);
  assert.equal(jackpotLowTicket.jackpotDraw.shares[1]?.ticketFrom, 20_001);

  const jackpotHighTicket = resolveBattleOutcome({
    rule: 'jackpot',
    jackpotUnit: 0.65, // билет #65001 -> побеждает индекс 1
    entries: [
      { value: 200, lastRoundValue: 200, roll: 'aaaa' },
      { value: 800, lastRoundValue: 800, roll: 'bbbb' },
    ],
  });
  assert.equal(jackpotHighTicket.winnerIndex, 1);
});

test('P44 · Ступенчатая лестница депозитных промокодов (+3% от 1 000 ₽ и +5% + Барабан от 3 000 ₽)', () => {
  const small = computeTieredDepositBonus(500, 15, 2500);
  assert.equal(small.effectivePercent, 15);
  assert.equal(small.bonusRub, 75);
  assert.equal(small.grantsFreeDrumSpin, false);
  assert.equal(small.nextTierThresholdRub, 1000);

  const pro = computeTieredDepositBonus(1000, 15, 2500);
  assert.equal(pro.effectivePercent, 18);
  assert.equal(pro.bonusRub, 180);
  assert.equal(pro.grantsFreeDrumSpin, false);
  assert.equal(pro.nextTierThresholdRub, 3000);

  const highroll = computeTieredDepositBonus(3000, 15, 2500);
  assert.equal(highroll.effectivePercent, 20);
  assert.equal(highroll.bonusRub, 600);
  assert.equal(highroll.grantsFreeDrumSpin, true);
  assert.equal(highroll.nextTierThresholdRub, null);

  // Потолок 25% защищает маржу владельца даже при промо +22%
  const capped = computeTieredDepositBonus(5000, 22, 2500);
  assert.equal(capped.effectivePercent, 25);
  assert.equal(capped.bonusRub, 1250);
});

test('P44 · Полная зачистка остаточных саморазоблачающих текстов и инлайн-сцена открытия CS2', () => {
  const legal = readFileSync(new URL('../src/web/pages/Legal.tsx', import.meta.url), 'utf8');
  assert.ok(!legal.includes('Букашки'), 'Legal.tsx должен использовать бренд BUBS DROP');
  assert.ok(legal.includes('BUBS DROP'));

  const guides = readFileSync(new URL('../src/shared/guides.ts', import.meta.url), 'utf8');
  assert.ok(!/капли|капле|каплю/i.test(guides), 'guides.ts не должен содержать старую валюту капли');

  const status = readFileSync(new URL('../src/web/pages/Status.tsx', import.meta.url), 'utf8');
  assert.ok(!status.includes('не настроено'));

  const adminCases = readFileSync(new URL('../src/web/pages/AdminCases.tsx', import.meta.url), 'utf8');
  assert.ok(!adminCases.includes('Цены оценочные'));

  const casePage = readFileSync(new URL('../src/web/pages/CasePage.tsx', import.meta.url), 'utf8');
  assert.ok(casePage.includes('caseInlineStage'), 'CasePage должен рендерить инлайн-сцену без модального оверлея');
  assert.ok(!casePage.includes('function CaseTransparency'));
});
