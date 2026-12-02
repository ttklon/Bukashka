import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateWholesaleSkinQuote,
  runMonteCarloTreasuryAudit,
} from '../src/shared/wholesale-pricer.ts';
import { EVENT_PASS_TIERS, evaluateEventPass } from '../src/shared/event-pass.ts';

describe('P38 · Оптовый прайсер арбитража скинов, Монте-Карло аудит казны и Операция АРЕНА', () => {
  it('estimateWholesaleSkinQuote даёт реалистичный оптовый дисконт 18–28% по категориям CS2 и всегда плюсовую маржу выдачи', () => {
    const knife = estimateWholesaleSkinQuote({
      name: '★ Karambit | Doppler',
      price: 12_500,
      rarity: 'Extraordinary',
      wear: 'FN',
    });
    assert.equal(knife.sourceMarket, 'CSFloat Instant');
    assert.ok(knife.wholesaleCostRub < knife.sitePriceRub);
    assert.ok(knife.discountPct >= 24 && knife.discountPct <= 28, `Ожидался дисконт ножа 24–28%, получено ${knife.discountPct}%`);

    const milspec = estimateWholesaleSkinQuote({
      name: 'MP9 | Featherweight',
      price: 85,
      rarity: 'Mil-Spec Grade',
      wear: 'FT',
    });
    assert.equal(milspec.sourceMarket, 'Market.CSGO P2P');
    assert.ok(milspec.arbitrageProfitRub > 0);
    assert.ok(milspec.discountPct >= 18 && milspec.discountPct <= 23);
  });

  it('runMonteCarloTreasuryAudit подтверждает гарантированную рублёвую прибыль владельца на 10 000 спинов при 94%, 91% и 88% RTP', () => {
    // Синтетический кейс с EV = 91 капля:
    const sampleItems = [
      { name: 'Glock-18 | Off World', price: 35, weight: 8000, rarity: 'Mil-Spec Grade' as const },
      { name: 'AK-47 | Slate', price: 190, weight: 1600, rarity: 'Restricted' as const },
      { name: 'AWP | Neo-Noir', price: 650, weight: 350, rarity: 'Covert' as const },
      { name: '★ Flip Knife | Lore', price: 1965, weight: 50, rarity: 'Extraordinary' as const },
    ];
    // EV = 0.8*35 + 0.16*190 + 0.035*650 + 0.005*1965 = 28 + 30.4 + 22.75 + 9.825 = 90.975

    for (const rtp of [0.94, 0.91, 0.88]) {
      const casePrice = Math.round(90.975 / rtp);
      const audit = runMonteCarloTreasuryAudit(
        [{ id: `mc-${rtp}`, name: 'MC Case', price: casePrice, items: sampleItems }],
        { spins: 10_000, sellbackRate: 0.89, changerEdge: 0.09, bonusCapPct: 0.04, seed: 42 },
      );
      assert.equal(audit.profitable99, true);
      assert.ok(audit.netOwnerProfitRub > 0, `Ожидалась положительная чистая прибыль при RTP=${rtp}`);
      assert.ok(audit.netOwnerMarginOfDepositsPct >= 30, `Маржа к депозитам должна быть >=30%, получено ${audit.netOwnerMarginOfDepositsPct}%`);
      assert.ok(audit.wholesaleArbitrageSavedRub > 0);
    }
  });

  it('Event Pass «Операция АРЕНА»: укладывается в < 1.5% от оборота и блокирует выдачу капель без депозита', () => {
    const totalDropRewards = EVENT_PASS_TIERS.filter((t) => t.rewardKind === 'drops').reduce((s, t) => s + t.rewardValue, 0);
    const maxWager = EVENT_PASS_TIERS[EVENT_PASS_TIERS.length - 1]!.wagerRequired;
    const rewardPctOfTurnover = (totalDropRewards / maxWager) * 100;
    assert.ok(rewardPctOfTurnover <= 1.5, `Суммарные капли пасса (${rewardPctOfTurnover}%) должны быть <= 1.5% оборота`);

    // Без депозита: купоны открыты, а ступени с прямыми каплями требуют депозита (need_deposit)
    const noDep = evaluateEventPass({ spent: 3_000, depositedTotal: 0, claimedLevels: [] });
    const tier1Coupon = noDep.tiers.find((t) => t.level === 1)!;
    const tier2Drops = noDep.tiers.find((t) => t.level === 2)!;
    assert.equal(tier1Coupon.canClaim, true);
    assert.equal(tier2Drops.canClaim, false);
    assert.equal(tier2Drops.lockReason, 'need_deposit');

    // С депозитом: ступень с каплями разблокируется
    const withDep = evaluateEventPass({ spent: 3_000, depositedTotal: 500, claimedLevels: [1] });
    assert.equal(withDep.tiers.find((t) => t.level === 1)!.claimed, true);
    assert.equal(withDep.tiers.find((t) => t.level === 2)!.canClaim, true);
  });
});
