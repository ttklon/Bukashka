import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  findSleepingDrops,
  sleepingDropsSafe,
  DEFAULT_SLEEPING_DROPS_OPTIONS,
} from '../src/shared/sleeping-drops-engine.ts';
import { dynamicAutoPriceCeiling, DEFAULT_AUTO_WITHDRAW_CONFIG } from '../src/shared/auto-withdraw-engine.ts';
import type { InventoryItem } from '../src/shared/types.ts';

function makeItem(id: string, price: number, ageHours: number): InventoryItem {
  const now = Date.now();
  return {
    uid: `uid-${id}`,
    item: { id: `skin-${id}`, name: `Skin ${id}`, price, image: '', rarity: 'Mil-Spec Grade', category: 'Pistols', wear: 'Field-Tested', float: 0.3 } as never,
    caseId: 'crate-test',
    caseName: 'Тест',
    obtainedAt: new Date(now - ageHours * 60 * 60 * 1000).toISOString(),
  };
}

describe('P46-04 sleeping drops engine', () => {
  it('finds only items below maxPriceRub and older than thresholdHours', () => {
    const inv = [
      makeItem('a', 50, 80), // eligible: <100, >72h
      makeItem('b', 150, 80), // too expensive
      makeItem('c', 30, 40), // too recent
      makeItem('d', 80, 100), // eligible
    ];
    const report = findSleepingDrops(inv);
    assert.equal(report.totalCount, 2);
    assert.equal(report.eligible[0].uid, 'uid-d'); // sorted by payout desc
    assert.equal(report.eligible[1].uid, 'uid-a');
  });

  it('calculates payout with bonus', () => {
    const inv = [makeItem('a', 100, 80)];
    const report = findSleepingDrops(inv, { sellbackRate: 0.9, bonusFraction: 0.03 });
    // 100 * (0.9 + 0.03) = 93
    assert.equal(report.eligible[0].payout, 93);
    assert.equal(report.totalPayout, 93);
  });

  it('respects limit', () => {
    const inv = Array.from({ length: 10 }, (_, i) => makeItem(`i${i}`, 50, 80));
    const report = findSleepingDrops(inv, { limit: 3 });
    assert.equal(report.totalCount, 3);
  });

  it('returns empty for fresh inventory', () => {
    const inv = [makeItem('a', 50, 10)];
    const report = findSleepingDrops(inv);
    assert.equal(report.totalCount, 0);
    assert.equal(report.eligible.length, 0);
  });

  it('sleepingDropsSafe blocks when bonus makes rate >= 100%', () => {
    const safety = sleepingDropsSafe({ sellbackRate: 0.98, bonusFraction: 0.05 });
    assert.equal(safety.ok, false);
  });

  it('sleepingDropsSafe blocks when edge < 5%', () => {
    const safety = sleepingDropsSafe({ sellbackRate: 0.92, bonusFraction: 0.04 });
    assert.equal(safety.ok, false); // 0.96 > 0.95
  });

  it('sleepingDropsSafe ok at default', () => {
    const safety = sleepingDropsSafe();
    assert.equal(safety.ok, true);
    assert.equal(safety.effectiveRate, DEFAULT_SLEEPING_DROPS_OPTIONS.sellbackRate + DEFAULT_SLEEPING_DROPS_OPTIONS.bonusFraction);
  });

  it('handles missing obtainedAt gracefully', () => {
    const inv: InventoryItem[] = [{
      ...makeItem('a', 50, 80),
      obtainedAt: 'invalid',
    }];
    const report = findSleepingDrops(inv);
    assert.equal(report.totalCount, 0);
  });
});

describe('P46-10 dynamic auto price ceiling', () => {
  it('expands ceiling at high liquidity', () => {
    const result = dynamicAutoPriceCeiling(DEFAULT_AUTO_WITHDRAW_CONFIG, {
      solvencyMarginPct: 2.0,
      pendingWithdrawals: 10,
      realDepositsRub: 500_000,
      netCashPoolRub: 400_000,
    });
    assert.ok(result.dynamicMaxAutoPriceRub > DEFAULT_AUTO_WITHDRAW_CONFIG.maxAutoPriceRub);
    assert.ok(result.multiplier >= 1.2);
  });

  it('narrows ceiling at low liquidity', () => {
    const result = dynamicAutoPriceCeiling(DEFAULT_AUTO_WITHDRAW_CONFIG, {
      solvencyMarginPct: 0.3,
      pendingWithdrawals: 0,
      realDepositsRub: 10_000,
      netCashPoolRub: 3_000,
    });
    assert.ok(result.dynamicMaxAutoPriceRub < DEFAULT_AUTO_WITHDRAW_CONFIG.maxAutoPriceRub);
    assert.ok(result.multiplier <= 0.7);
  });

  it('keeps base at normal liquidity', () => {
    const result = dynamicAutoPriceCeiling(DEFAULT_AUTO_WITHDRAW_CONFIG, {
      solvencyMarginPct: 1.0,
      pendingWithdrawals: 2,
      realDepositsRub: 100_000,
      netCashPoolRub: 80_000,
    });
    assert.ok(result.multiplier >= 0.9 && result.multiplier <= 1.1);
  });

  it('respects cash ceiling (40% of net pool)', () => {
    const result = dynamicAutoPriceCeiling(DEFAULT_AUTO_WITHDRAW_CONFIG, {
      solvencyMarginPct: 3.0, // very high → would try ×1.5
      pendingWithdrawals: 50,
      realDepositsRub: 10_000,
      netCashPoolRub: 1_000, // 40% = 400 → caps below 1500*1.5
    });
    // 40% of 1000 = 400, which is less than base 1500*1.5=2250
    assert.ok(result.dynamicMaxAutoPriceRub <= 400);
  });

  it('never goes below 100 ₽', () => {
    const result = dynamicAutoPriceCeiling(DEFAULT_AUTO_WITHDRAW_CONFIG, {
      solvencyMarginPct: 0.1,
      pendingWithdrawals: 0,
      realDepositsRub: 100,
      netCashPoolRub: 50,
    });
    assert.ok(result.dynamicMaxAutoPriceRub >= 100);
  });

  it('never exceeds 15000 ₽', () => {
    const result = dynamicAutoPriceCeiling(
      { ...DEFAULT_AUTO_WITHDRAW_CONFIG, maxAutoPriceRub: 15_000 },
      {
        solvencyMarginPct: 5.0,
        pendingWithdrawals: 100,
        realDepositsRub: 10_000_000,
        netCashPoolRub: 10_000_000,
      },
    );
    assert.ok(result.dynamicMaxAutoPriceRub <= 15_000);
  });
});
