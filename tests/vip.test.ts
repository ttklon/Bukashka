import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VIP_TIERS,
  vipDailyAmount,
  vipRakebackPercent,
  vipTierFor,
  vipTiers,
  vipView,
} from '../src/shared/vip.ts';

test('VIP: пороги статусов и рост прибавок', () => {
  assert.equal(vipTierFor(0).id, 'starter');
  assert.equal(vipTierFor(999).id, 'starter');
  assert.equal(vipTierFor(1_000).id, 'bronze');
  assert.equal(vipTierFor(5_000).id, 'silver');
  assert.equal(vipTierFor(20_000).id, 'gold');
  assert.equal(vipTierFor(50_000).id, 'platinum');
  assert.equal(vipTierFor(999_999).id, 'platinum');
  for (let index = 1; index < VIP_TIERS.length; index += 1) {
    assert.ok(VIP_TIERS[index].minDeposit > VIP_TIERS[index - 1].minDeposit);
    assert.ok(VIP_TIERS[index].rakebackBonus >= VIP_TIERS[index - 1].rakebackBonus);
    assert.ok(VIP_TIERS[index].dailyMultiplier >= VIP_TIERS[index - 1].dailyMultiplier);
  }
});

test('VIP: прогресс до следующего статуса', () => {
  const start = vipView(0);
  assert.equal(start.next?.id, 'bronze');
  assert.equal(start.toNext, 1_000);
  assert.equal(start.progress, 0);
  const half = vipView(3_000);
  assert.equal(half.tier.id, 'bronze');
  assert.equal(half.next?.id, 'silver');
  assert.equal(half.toNext, 2_000);
  assert.ok(Math.abs(half.progress - 0.5) < 1e-9);
  const top = vipView(50_000);
  assert.equal(top.next, null);
  assert.equal(top.progress, 1);
  assert.equal(top.toNext, 0);
});

test('VIP: boost масштабирует прибавки и умеет выключать их', () => {
  const zero = vipTierFor(50_000, 0);
  assert.equal(zero.rakebackBonus, 0);
  assert.equal(zero.dailyMultiplier, 1);
  const double = vipTierFor(50_000, 2);
  assert.equal(double.rakebackBonus, 2);
  assert.equal(double.dailyMultiplier, 2);
  const tiers = vipTiers(1);
  assert.equal(tiers.length, VIP_TIERS.length);
  assert.equal(tiers[0].dailyMultiplier, 1);
});

test('VIP: эффективные рейкбек и капля считаются от базы', () => {
  assert.equal(vipRakebackPercent(0.5, 0, 1), 0.5);
  assert.equal(vipRakebackPercent(0.5, 5_000, 1), 0.75);
  assert.equal(vipRakebackPercent(0.5, 50_000, 1), 1.5);
  assert.equal(vipRakebackPercent(4.8, 50_000, 1), 5);
  assert.equal(vipDailyAmount(150, 0, 1), 150);
  assert.equal(vipDailyAmount(150, 1_000, 1), 158);
  assert.equal(vipDailyAmount(150, 50_000, 1), 225);
  assert.equal(vipDailyAmount(150, 50_000, 0), 150);
});
