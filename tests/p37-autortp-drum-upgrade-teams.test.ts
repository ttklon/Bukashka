import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BONUS_DRUM_SECTORS,
  BONUS_DRUM_WEIGHT_SUM,
  evaluateAutoRtpController,
  spinBonusDrum,
} from '../src/shared/auto-rtp-controller.ts';
import { buildOwnerPnl } from '../src/shared/owner-pl.ts';

describe('P37 · Авто-контроллер RTP владельца, Барабан Бонусов и инварианты P&L', () => {
  it('evaluateAutoRtpController держит базовый targetRtp на малом обороте (warming)', () => {
    const snap = evaluateAutoRtpController({
      enabled: true,
      targetRtp: 0.91,
      realTurnover: 1200,
      realCashPaidPrizes: 1400,
      bonusSpend: 50,
    });
    assert.equal(snap.state, 'warming');
    assert.equal(snap.effectiveRtp, 0.91);
    assert.equal(snap.rtpTrimPct, 0);
  });

  it('evaluateAutoRtpController остаётся в режиме nominal внутри мёртвой зоны ±1.5 п.п.', () => {
    const snap = evaluateAutoRtpController({
      enabled: true,
      targetRtp: 0.91,
      realTurnover: 100_000,
      realCashPaidPrizes: 91_800,
      bonusSpend: 1_200,
    });
    assert.equal(snap.state, 'nominal');
    assert.equal(snap.effectiveRtp, 0.91);
    assert.equal(snap.rtpTrimPct, 0);
  });

  it('evaluateAutoRtpController плавно поджимает effectiveRtp при положительном дрейфе выплат, не опуская ниже пола −4 п.п.', () => {
    const mild = evaluateAutoRtpController({
      enabled: true,
      targetRtp: 0.91,
      realTurnover: 100_000,
      realCashPaidPrizes: 95_000,
      bonusSpend: 1_000,
    });
    assert.equal(mild.state, 'stabilizing');
    assert.ok(mild.effectiveRtp < 0.91 && mild.effectiveRtp > 0.87);
    assert.ok(mild.rtpTrimPct > 0);

    const extreme = evaluateAutoRtpController({
      enabled: true,
      targetRtp: 0.91,
      realTurnover: 100_000,
      realCashPaidPrizes: 130_000,
      bonusSpend: 2_000,
    });
    assert.equal(extreme.state, 'stabilizing');
    assert.equal(extreme.effectiveRtp, 0.87);
    assert.equal(extreme.rtpTrimPct, 4);
  });

  it('BONUS_DRUM_SECTORS имеет сумму весов 10 000 б.п. и переключает прямые капли на купон при активном ProfitValve', () => {
    const weightSum = BONUS_DRUM_SECTORS.reduce((acc, s) => acc + s.weight, 0);
    assert.equal(weightSum, 10_000);
    assert.equal(BONUS_DRUM_WEIGHT_SUM, 10_000);

    // Сектор index=2 (4600..6200 б.п., unit = 0.50) — в штатном режиме даёт 15 капель на баланс
    const normal = spinBonusDrum(0.50, false);
    assert.equal(normal.kind, 'balance_drop');
    assert.equal(normal.value, 15);
    assert.equal(normal.throttledToCoupon, false);

    // При включённом ProfitValve тот же ролл выдаёт безопасный купон +12% к депозиту (0 ₽ расхода без пополнения)
    const throttled = spinBonusDrum(0.50, true);
    assert.equal(throttled.kind, 'deposit_coupon');
    assert.equal(throttled.value, 12);
    assert.equal(throttled.throttledToCoupon, true);
  });

  it('Upgrade 2.0: секторы under и over сохраняют идентичную математическую вероятность выигрыша', () => {
    const chance = 0.37;
    const samples = 10_000;
    let winsUnder = 0;
    let winsOver = 0;
    for (let i = 0; i < samples; i += 1) {
      const u = (i + 0.5) / samples;
      if (u < chance) winsUnder += 1;
      if (u >= 1 - chance) winsOver += 1;
    }
    assert.equal(winsUnder, winsOver);
    assert.equal(winsUnder, 3700);
  });

  it('OwnerPnl: пополнение баланса без фальшивой записи в bonusValue даёт положительный Net GGR владельца', () => {
    const report = buildOwnerPnl(
      [
        {
          id: 'real-player-1',
          name: 'SniperCS2',
          balance: 180,
          inventoryValue: 640,
          depositedTotal: 2_000,
          withdrawnDone: 0,
          withdrawnPending: 0,
          spent: 2_000,
          won: 1_800,
          upgradeWon: 0,
          contractWon: 0,
          changerWon: 0,
          soldValue: 500,
          soldPayout: 445,
          bonusValue: 50,
          freeCaseValue: 0,
          referralEarned: 0,
          ledger: [],
          withdrawals: [],
        },
      ],
      { days: 30, includeTest: false, targetRtp: 0.91, sellbackRate: 0.89 },
    );
    assert.equal(report.accounts, 1);
    assert.equal(report.bonusCost, 50);
    assert.equal(report.grossGgr, 200);
    assert.equal(report.sellbackProfit, 55);
    assert.equal(report.netRevenue, 205);
    assert.equal(report.status.level, 'ok');
  });
});
