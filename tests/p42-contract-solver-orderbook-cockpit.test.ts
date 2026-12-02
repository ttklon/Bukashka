import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { allTargets } from '../src/shared/catalog.ts';
import {
  CONTRACT_TICKET_SPACE,
  pickContractSlotByUnit,
  simulateInfluencerCampaignRoi,
  solveContractDistribution,
} from '../src/shared/contract-solver.ts';
import {
  APISKINS_OFFER_PROVIDERS,
  scanMultiMarketOrderbook,
} from '../src/shared/cs2-venue-router.ts';
import { evaluateMaxWinExposure } from '../src/shared/house-pool.ts';

describe('P42 · Дискретный солвер контрактов, стакан 22 маркетов CS2, потолок выплат и сквозная рублёвая чистка', () => {
  it('solveContractDistribution жестко держит дискретный RTP <= targetRtp на любых суммах и покрывает ровно 100 000 билетов', () => {
    const catalog = allTargets();
    for (const stakeValue of [120, 450, 1_500, 6_000, 22_000]) {
      const dist = solveContractDistribution({
        stakeValue,
        catalog,
        targetRtp: 0.85,
        maxPayoutCapRub: stakeValue * 4,
      });
      assert.ok(dist.slots.length >= 4, `stake=${stakeValue}: минимум 4 реальных скина в пуле`);
      const sumTickets = dist.slots.reduce((s, slot) => s + slot.tickets, 0);
      assert.equal(sumTickets, CONTRACT_TICKET_SPACE);
      assert.equal(dist.slots[0]!.ticketFrom, 1);
      assert.equal(dist.slots[dist.slots.length - 1]!.ticketTo, CONTRACT_TICKET_SPACE);

      // Точное матожидание не превышает целевой RTP 85% (оставляя владельцу >= 15% маржи)
      assert.ok(
        dist.realizedRtp <= 0.851 && dist.realizedRtp >= 0.78,
        `stake=${stakeValue}: ожидался RTP ~0.85, получено ${dist.realizedRtp}`,
      );
      assert.ok(dist.ownerMarginRub > 0, `stake=${stakeValue}: маржа владельца должна быть строго положительной`);

      const lowPick = pickContractSlotByUnit(dist, 0);
      const highPick = pickContractSlotByUnit(dist, 0.999999);
      assert.equal(lowPick?.ticket, 1);
      assert.equal(highPick?.ticket, CONTRACT_TICKET_SPACE);
      assert.ok((highPick?.slot.item.price ?? 0) >= (lowPick?.slot.item.price ?? 0));
    }
  });

  it('scanMultiMarketOrderbook покрывает реестр 22 площадок MIT apiskins/cs2-price-api и выбирает Instant P2P со скидкой 20%+', () => {
    assert.equal(APISKINS_OFFER_PROVIDERS.length, 22);
    const sample = allTargets().filter((it) => it.price >= 400 && it.price <= 25_000).slice(0, 12);
    const rows = scanMultiMarketOrderbook(sample, { requireInstantP2p: true });
    assert.equal(rows.length, sample.length);
    for (const row of rows) {
      assert.equal(row.tradeLockStatus, 'Instant P2P');
      assert.ok(row.cheapestOfferRub < row.catalogPriceRub);
      assert.ok(row.ownerNetSavedPct >= 18, `экономия владельца ${row.ownerNetSavedPct}% должна быть >= 18%`);
      assert.ok(row.highestBuyOrderRub < row.cheapestOfferRub);
    }
  });

  it('evaluateMaxWinExposure отсекает сверхразмерный куш бездепозитного бонус-хантера и масштабируется от Банка Выдачи', () => {
    const blockedHunter = evaluateMaxWinExposure({
      stakeRub: 200,
      grossPotentialPayoutRub: 18_000,
      playerRealDepositsRub: 0,
      availablePrizePoolRub: 1_500,
    });
    assert.equal(blockedHunter.allowed, false);

    const allowedDepositor = evaluateMaxWinExposure({
      stakeRub: 1_000,
      grossPotentialPayoutRub: 25_000,
      playerRealDepositsRub: 5_000,
      availablePrizePoolRub: 12_000,
    });
    assert.equal(allowedDepositor.allowed, true);
  });

  it('simulateInfluencerCampaignRoi корректно считает чистую прибыль владельца и точку безубыточности блогера', () => {
    const good = simulateInfluencerCampaignRoi({
      expectedDepositors: 100,
      avgFirstDepositRub: 1_500,
      cpaFixedFeeRub: 25_000,
      promoBonusPct: 15,
      revSharePct: 10,
      targetRtp: 0.85,
    });
    assert.ok(good.netOwnerProfitRub > 60_000, `прибыль владельца ${good.netOwnerProfitRub} ₽`);
    assert.equal(good.verdict, 'profitable');
    assert.ok(good.breakevenDepositors > 0 && good.breakevenDepositors < 50);

    const overpriced = simulateInfluencerCampaignRoi({
      expectedDepositors: 10,
      avgFirstDepositRub: 500,
      cpaFixedFeeRub: 80_000,
      promoBonusPct: 25,
      revSharePct: 20,
      targetRtp: 0.85,
    });
    assert.equal(overpriced.verdict, 'loss');
    assert.ok(overpriced.netOwnerProfitRub < 0);
  });

  it('Сквозной скан всех страниц src/web/pages: 0 упоминаний игрушечных «капель» и 0 антиконверсионных плашек «в среднем 90%»', () => {
    const pagesDir = 'src/web/pages';
    for (const name of readdirSync(pagesDir)) {
      if (!name.endsWith('.tsx')) continue;
      const raw = readFileSync(join(pagesDir, name), 'utf8');
      // Исключаем строчные и блочные комментарии
      const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.ok(!/капель|капли|капля дня/i.test(codeOnly), `${name} всё ещё содержит игрушечную валюту «капли»`);
      assert.ok(!/в среднем \d+%/i.test(codeOnly), `${name} содержит антиконверсионную надпись «в среднем X%»`);
      assert.ok(!/нельзя вывести, но можно продать/i.test(codeOnly), `${name} содержит старую фразу отказа вывода`);
    }
  });
});
