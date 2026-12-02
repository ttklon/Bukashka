import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  classifyCs2Wear,
  CS2_VALVE_CONTAINER_CONSTANTS,
  CS2_WEAR_BOUNDS,
  estimateSkinLiquidity,
  quoteSkinProcurementRoute,
} from '../src/shared/cs2-venue-router.ts';
import { evaluateGlobalSolvencyLock } from '../src/shared/house-pool.ts';

describe('P41 · CS2 Venue Procurement Router (MIT aegis-skinfees + cs2-lib) & Global Solvency Lock', () => {
  it('классифицирует float по стандарту Valve CS2 (ianlucas/cs2-lib) и хранит пирамиду редкостей', () => {
    assert.equal(classifyCs2Wear(0.012), 'FN');
    assert.equal(classifyCs2Wear(0.07), 'FN');
    assert.equal(classifyCs2Wear(0.11), 'MW');
    assert.equal(classifyCs2Wear(0.24), 'FT');
    assert.equal(classifyCs2Wear(0.41), 'WW');
    assert.equal(classifyCs2Wear(0.76), 'BS');
    assert.equal(CS2_WEAR_BOUNDS.factoryNewMax, 0.07);
    assert.equal(CS2_VALVE_CONTAINER_CONSTANTS.baseOddStep, 0.8);
    assert.equal(CS2_VALVE_CONTAINER_CONSTANTS.statTrakOdd, 0.1);
  });

  it('выбирает самый выгодный быстрый P2P-маршрут закупа скина (oilcorporatebarn/aegis-skinfees) с плюсовым арбитражем', () => {
    const route = quoteSkinProcurementRoute({
      id: 'skin-ak-asiimov',
      name: 'AK-47 | Asiimov',
      price: 10_000,
      rarity: 'Covert',
      float: 0.21,
      wear: 'Field-Tested',
    });
    assert.equal(route.wearCode, 'FT');
    assert.ok(route.liquidityScore >= 70);
    assert.ok(['Buff163', 'CSFloat', 'Waxpeer'].includes(route.bestVenue));
    assert.ok(route.wholesaleBuyRub < route.catalogPriceRub);
    assert.ok(route.ownerArbitrageRub >= 2_000, `Арбитраж ${route.ownerArbitrageRub} ₽ должен быть >= 2 000 ₽`);
    assert.ok(route.deliveryEtaMin <= 10);
    assert.equal(estimateSkinLiquidity({ price: 400, rarity: 'Classified', float: 0.18, wear: 'FT' }) > 80, true);
  });

  it('жёстко блокирует вывод при нулевых депозитах на сайте или превышении 80% потолка собранной кассы', () => {
    // 1. Сайт только запущен: депозитов 0 ₽ — ни один скин не может уйти автоматически
    const zeroPool = evaluateGlobalSolvencyLock({
      totalRealDepositsRub: 0,
      committedCatalogWithdrawalsRub: 0,
      committedWholesaleWithdrawalsRub: 0,
      playerRealDepositsRub: 0,
      requestedSkinCatalogRub: 500,
    });
    assert.equal(zeroPool.canAutoWithdrawRequestedSkin, false);
    assert.equal(zeroPool.maxPlatformWithdrawalCeilingRub, 0);

    // 2. Все игроки суммарно внесли 100 000 ₽ -> 20 000 ₽ в Несгораемом Сейфе, потолок выдачи = 80 000 ₽
    const healthyPool = evaluateGlobalSolvencyLock({
      totalRealDepositsRub: 100_000,
      committedCatalogWithdrawalsRub: 30_000,
      committedWholesaleWithdrawalsRub: 22_500,
      playerRealDepositsRub: 2_500,
      requestedSkinCatalogRub: 15_000,
    });
    assert.equal(healthyPool.ownerProtectedReserveRub, 20_000);
    assert.equal(healthyPool.maxPlatformWithdrawalCeilingRub, 80_000);
    assert.equal(healthyPool.remainingWithdrawalAllowanceRub, 50_000);
    assert.equal(healthyPool.canAutoWithdrawRequestedSkin, true);
    assert.equal(healthyPool.guaranteedOwnerCashFloorRub, 77_500);

    // 3. Попытка вывести скин на 55 000 ₽ при остатке лимита 50 000 ₽ -> жёсткий перехват!
    const overflowAttempt = evaluateGlobalSolvencyLock({
      totalRealDepositsRub: 100_000,
      committedCatalogWithdrawalsRub: 30_000,
      committedWholesaleWithdrawalsRub: 22_500,
      playerRealDepositsRub: 10_000,
      requestedSkinCatalogRub: 55_000,
    });
    assert.equal(overflowAttempt.canAutoWithdrawRequestedSkin, false);
    assert.equal(overflowAttempt.blockReason, 'exceeds_global_deposit_pool');

    // 4. Бездепозитный бонус-хантер даже при полном банке -> жёсткий перехват!
    const bonusHunter = evaluateGlobalSolvencyLock({
      totalRealDepositsRub: 100_000,
      committedCatalogWithdrawalsRub: 0,
      committedWholesaleWithdrawalsRub: 0,
      playerRealDepositsRub: 0,
      requestedSkinCatalogRub: 300,
    });
    assert.equal(bonusHunter.canAutoWithdrawRequestedSkin, false);
    assert.equal(bonusHunter.blockReason, 'no_player_deposit');
  });

  it('гарантирует отсутствие прототипных заглушек, стендовых оговорок и RG-лекций на ключевых экранах', () => {
    const files = [
      'src/web/App.tsx',
      'src/web/pages/Home.tsx',
      'src/web/pages/Deposit.tsx',
      'src/web/pages/Profile.tsx',
      'src/web/pages/Admin.tsx',
      'src/web/pages/AdminStreakReport.tsx',
      'src/web/components/OwnerPnlPanel.tsx',
    ];
    const forbidden = [
      'Провайдер ещё не подключён',
      'после ключей',
      'Пока домен не задан',
      'дисперсия может дать минус',
      'это не бизнес-метрики',
      'а не этот стенд',
      'RG-пауза блокирует',
      'Лимит трат в день',
    ];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const phrase of forbidden) {
        assert.equal(
          text.includes(phrase),
          false,
          `В файле ${file} найдена запрещённая прототипная/поучительная фраза: «${phrase}»`,
        );
      }
    }
  });
});
