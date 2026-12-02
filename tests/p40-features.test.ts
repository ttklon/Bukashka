import assert from 'node:assert/strict';
import test from 'node:test';
import { derivePaintSeed, inspectSkinPattern } from '../src/shared/cs2-pattern.ts';
import { computeHousePoolSnapshot, selectPoolSafeCaseItem } from '../src/shared/house-pool.ts';
import { buildOwnerPnl, isAutomatedSmokeAccountName, isTestAccountName } from '../src/shared/owner-pl.ts';
import { GUIDES } from '../src/shared/guides.ts';
import { DEFAULT_SUPPORT_MACROS } from '../src/shared/support.ts';
import type { CaseItem } from '../src/shared/types.ts';

test('P40 · Valve Source 2 Fade % калькулятор детерминированно считает градиент 80..100%', () => {
  const karambitFull = inspectSkinPattern({
    name: '★ Karambit | Fade (Factory New)',
    float: 0.008,
    paintSeed: 412,
  });
  assert.equal(karambitFull.kind, 'fade');
  assert.ok((karambitFull.fadePercent ?? 0) >= 80 && (karambitFull.fadePercent ?? 0) <= 100);

  // Проверим разброс по всей шкале сидов 0..1000: есть и минимальный ~80%, и полный ~100%
  let minPct = 100;
  let maxPct = 80;
  for (let s = 0; s <= 1000; s += 1) {
    const res = inspectSkinPattern({ name: '★ Butterfly Knife | Fade', float: 0.01, paintSeed: s });
    minPct = Math.min(minPct, res.fadePercent ?? 90);
    maxPct = Math.max(maxPct, res.fadePercent ?? 90);
  }
  assert.ok(minPct <= 80.5, `ожидали нижний край около 80%, получили ${minPct}`);
  assert.ok(maxPct >= 99.5, `ожидали верхний край около 100%, получили ${maxPct}`);
});

test('P40 · CS2 Pattern Inspector распознаёт Blue Gem #661, Doppler Sapphire/Emerald и Top Float', () => {
  const blueGem = inspectSkinPattern({
    name: 'AK-47 | Case Hardened (Minimal Wear)',
    float: 0.09,
    paintSeed: 661,
  });
  assert.equal(blueGem.kind, 'blue_gem');
  assert.match(blueGem.label, /Blue Gem #661/);

  const sapphire = inspectSkinPattern({
    name: '★ M9 Bayonet | Doppler (Factory New)',
    float: 0.011,
    paintSeed: 106, // кратно 53 -> Sapphire
  });
  assert.equal(sapphire.kind, 'doppler');
  assert.match(sapphire.label, /Sapphire/);

  const lowFloat = inspectSkinPattern({
    name: 'AWP | Printstream (Factory New)',
    float: 0.0024,
  });
  assert.equal(lowFloat.kind, 'low_float');
  assert.ok(derivePaintSeed(0.0024, 'AWP | Printstream') >= 1);
});

test('P40 · Несгораемый Сейф Владельца и Банк Выдачи защищают кассу на любой дистанции', () => {
  const early = computeHousePoolSnapshot({
    grossStakesRub: 1_000,
    grossPayoutsRub: 800,
    realDepositsRub: 1_000,
    sellbackSavedRub: 60,
    exchangeBurnSavedRub: 40,
    bonusSpendRub: 0,
    targetRtp: 0.85,
  });
  assert.equal(early.lockedProfitSharePct, 15);
  assert.ok(early.lockedOwnerVaultRub >= 150);
  assert.ok(early.estimatedOwnerNetCashRub > 0);
  assert.equal(early.knifePoolState, 'accumulating');

  const rich = computeHousePoolSnapshot({
    grossStakesRub: 120_000,
    grossPayoutsRub: 90_000,
    realDepositsRub: 85_000,
    sellbackSavedRub: 5_400,
    exchangeBurnSavedRub: 3_200,
    bonusSpendRub: 1_200,
    targetRtp: 0.85,
  });
  assert.equal(rich.knifePoolState, 'ready_knives');
  assert.ok(rich.lockedOwnerVaultRub >= 18_000);
  assert.ok(rich.availablePrizePoolRub >= 8_000);
});

test('P40 · selectPoolSafeCaseItem ограничивает непокрытый хайролл размером Банка Выдачи', () => {
  const contents: CaseItem[] = [
    {
      skin: { id: 's1', name: 'USP-S | Cyrex', image: '', category: 'Pistols' },
      tier: 'Restricted',
      price: 180,
      chance: 0.8,
    },
    {
      skin: { id: 's2', name: 'AK-47 | Asiimov', image: '', category: 'Rifles' },
      tier: 'Covert',
      price: 950,
      chance: 0.19,
    },
    {
      skin: { id: 's3', name: '★ Karambit | Lore', image: '', category: 'Knives' },
      tier: 'Extraordinary',
      price: 45_000,
      chance: 0.01,
    },
  ];

  const capped = selectPoolSafeCaseItem(contents[2]!, contents, 250, {
    poolGuardEnabled: true,
    maxSingleDropCapRub: 1_200,
  });
  assert.equal(capped.cappedByPool, true);
  assert.equal(capped.item.skin.id, 's2');

  const unlocked = selectPoolSafeCaseItem(contents[2]!, contents, 250, {
    poolGuardEnabled: true,
    maxSingleDropCapRub: 60_000,
  });
  assert.equal(unlocked.cappedByPool, false);
  assert.equal(unlocked.item.skin.id, 's3');
});

test('P40 · Профиль владельца bubs_preview входит в живой P&L, а смоук-боты отфильтровываются', () => {
  assert.equal(isTestAccountName('bubs_preview'), false);
  assert.equal(isAutomatedSmokeAccountName('bubs_preview'), false);
  assert.equal(isTestAccountName('Смоук Алиса'), true);
  assert.equal(isAutomatedSmokeAccountName('Смоук Алиса'), true);

  const report = buildOwnerPnl([
    {
      id: 'owner-live',
      name: 'bubs_preview',
      balance: 2_000,
      inventoryValue: 1_500,
      depositedTotal: 5_000,
      withdrawnDone: 0,
      withdrawnPending: 0,
      spent: 10_000,
      won: 8_200,
      changerWon: 900,
      soldValue: 2_000,
      soldPayout: 1_760,
      bonusValue: 150,
      referralEarned: 0,
      freeCaseValue: 0,
      ledger: [],
    },
    {
      id: 'bot-1',
      name: 'Смоук Алиса',
      balance: 50_000,
      inventoryValue: 0,
      depositedTotal: 0,
      withdrawnDone: 0,
      withdrawnPending: 0,
      spent: 500,
      won: 5_000,
      soldValue: 0,
      soldPayout: 0,
      bonusValue: 0,
      referralEarned: 0,
      freeCaseValue: 0,
      ledger: [],
    },
  ]);

  assert.equal(report.accounts, 1);
  assert.equal(report.excludedAccounts, 1);
  assert.equal(report.turnover, 10_000);
  // 10_000 оборота - (8_200 - 900 обменник) = 2_700 валового GGR
  assert.equal(report.grossGgr, 2_700);
  assert.ok(report.netRevenue > 2_500);
});

test('P40 · В гайдах и макросах поддержки 0 упоминаний внутренней маржи и нравоучений', () => {
  const guidesText = JSON.stringify(GUIDES);
  assert.equal(guidesText.includes('маржа'), false);
  assert.equal(guidesText.includes('при марже'), false);
  assert.equal(guidesText.includes('проигрышей'), false);

  const macrosText = JSON.stringify(DEFAULT_SUPPORT_MACROS);
  assert.equal(macrosText.includes('перестала быть развлечением'), false);
  assert.equal(macrosText.includes('Ответственная игра'), false);
});
