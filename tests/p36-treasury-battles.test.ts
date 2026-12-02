import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  evaluateWithdrawalShield,
  simulateOwnerCashflow,
  YIELD_PRESETS,
} from '../src/shared/treasury-engine.ts';

describe('P36: Owner Treasury Engine & Auto-Yield Presets', () => {
  it('гарантирует положительную рублёвую прибыль владельца на всех трёх коммерческих пресетах', () => {
    const sStreamer = simulateOwnerCashflow({
      monthlyDepositsRub: 500_000,
      targetRtp: YIELD_PRESETS.streamer.patch.targetRtp!,
      sellbackRate: YIELD_PRESETS.streamer.patch.sellbackRate!,
      marketWholesaleDiscount: 0.22,
      bonusBudgetCapPct: YIELD_PRESETS.streamer.patch.bonusBudgetCapPct,
    });
    const sBalanced = simulateOwnerCashflow({
      monthlyDepositsRub: 500_000,
      targetRtp: YIELD_PRESETS.balanced.patch.targetRtp!,
      sellbackRate: YIELD_PRESETS.balanced.patch.sellbackRate!,
      marketWholesaleDiscount: 0.22,
      bonusBudgetCapPct: YIELD_PRESETS.balanced.patch.bonusBudgetCapPct,
    });
    const sHigh = simulateOwnerCashflow({
      monthlyDepositsRub: 500_000,
      targetRtp: YIELD_PRESETS.high_yield.patch.targetRtp!,
      sellbackRate: YIELD_PRESETS.high_yield.patch.sellbackRate!,
      marketWholesaleDiscount: 0.22,
      bonusBudgetCapPct: YIELD_PRESETS.high_yield.patch.bonusBudgetCapPct,
    });

    assert.equal(sStreamer.guaranteedPositive, true);
    assert.equal(sBalanced.guaranteedPositive, true);
    assert.equal(sHigh.guaranteedPositive, true);
    assert.ok(sStreamer.netOwnerCashMarginPct >= 20, `streamer margin=${sStreamer.netOwnerCashMarginPct}%`);
    assert.ok(sBalanced.netOwnerCashProfitRub > sStreamer.netOwnerCashProfitRub);
    assert.ok(sHigh.netOwnerCashProfitRub > sBalanced.netOwnerCashProfitRub);

    // Даже при нулевом оптовом дисконте (0%) владелец остаётся в гарантированном плюсе за счёт RTP + выкупа:
    const zeroSpread = simulateOwnerCashflow({
      monthlyDepositsRub: 500_000,
      targetRtp: 0.94,
      sellbackRate: 0.9,
      marketWholesaleDiscount: 0,
    });
    assert.equal(zeroSpread.guaranteedPositive, true);
    assert.ok(zeroSpread.netOwnerCashProfitRub > 40_000);
  });

  it('блокирует авто-отправку скинов для бездепозитных бонус-хантеров, неоткрученных бонусов и овер-лимитов казны', () => {
    const zeroDep = evaluateWithdrawalShield({
      requestValue: 300,
      depositedTotal: 0,
      wageredTotal: 500,
      withdrawnDone: 0,
      bonusReceived: 100,
      netHouseCashPool: 100_000,
    });
    assert.equal(zeroDep.autoHold, true);
    assert.equal(zeroDep.code, 'no_real_deposit');
    assert.equal(zeroDep.holdReason, 'fraud_check');

    const unwagered = evaluateWithdrawalShield({
      requestValue: 800,
      depositedTotal: 1_000,
      wageredTotal: 900,
      withdrawnDone: 0,
      bonusReceived: 300,
      netHouseCashPool: 100_000,
    });
    assert.equal(unwagered.autoHold, true);
    assert.equal(unwagered.code, 'wager_incomplete');

    const overExtraction = evaluateWithdrawalShield({
      requestValue: 3_500,
      depositedTotal: 1_000,
      wageredTotal: 4_000,
      withdrawnDone: 0,
      bonusReceived: 50,
      netHouseCashPool: 100_000,
    });
    assert.equal(overExtraction.autoHold, true);
    assert.equal(overExtraction.code, 'extraction_cap');

    const overPool = evaluateWithdrawalShield({
      requestValue: 8_000,
      depositedTotal: 5_000,
      wageredTotal: 12_000,
      withdrawnDone: 0,
      bonusReceived: 0,
      netHouseCashPool: 30_000,
    });
    assert.equal(overPool.autoHold, true);
    assert.equal(overPool.code, 'pool_exposure_cap');

    const cleanPlayer = evaluateWithdrawalShield({
      requestValue: 1_800,
      depositedTotal: 1_000,
      wageredTotal: 2_500,
      withdrawnDone: 0,
      bonusReceived: 100,
      netHouseCashPool: 100_000,
    });
    assert.equal(cleanPlayer.autoHold, false);
    assert.equal(cleanPlayer.code, 'ok');
  });

  it('держит игровой интерфейс чистым от дублирующих лент и анти-конверсионных нравоучений', () => {
    const root = process.cwd();
    const appTsx = readFileSync(join(root, 'src/web/App.tsx'), 'utf8');
    assert.ok(!appTsx.includes('<Sidebar />'), 'левый дублирующий сайдбар убран из AppShell');
    assert.ok(!appTsx.includes('<FeedStrip />'), 'дублирующая нижняя лента убрана из AppShell');

    const checkClean = [
      'src/web/pages/CasePage.tsx',
      'src/web/components/RoundMoneyBar.tsx',
      'src/web/pages/Wheel.tsx',
      'src/web/pages/Crash.tsx',
      'src/web/pages/Race.tsx',
    ];
    const bannedSnippets = [
      'чистый итог −',
      'Считайте длинную дистанцию',
      'после комиссии продажи',
      'Если маржи нет — фонд не начисляется',
    ];
    for (const rel of checkClean) {
      const src = readFileSync(join(root, rel), 'utf8');
      for (const bad of bannedSnippets) {
        assert.ok(!src.includes(bad), `${rel} не должен содержать анти-конверсионную фразу "${bad}"`);
      }
    }
  });
});
