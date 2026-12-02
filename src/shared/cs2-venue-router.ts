/**
 * Мульти-площадочный маршрутизатор оптового закупа скинов CS2 (`CS2 Venue Procurement Router`, P41).
 *
 * Адаптация открытых алгоритмов под лицензией MIT:
 * 1. `oilcorporatebarn/aegis-skinfees` (MIT License, Copyright (c) 2026 oilcorporatebarn):
 *    модель комиссий площадок (`Steam: 13%`, `Skinport: 12%`, `Waxpeer: 6%`, `Buff163: 2.5%`,
 *    `CSFloat: 2.0%`), дисконт за трейд-холд (`1.5%`) и расчёт чистого спреда `calculateSpread`.
 * 2. `ianlucas/cs2-lib` (MIT License, Copyright (c) 2023-present Ian Lucas):
 *    границы износа Valve CS2 (`FN <= 0.07`, `MW <= 0.15`, `FT <= 0.38`, `WW <= 0.45`, `BS <= 1.00`),
 *    базовая пирамида редкостей контейнера (`CS2_BASE_ODD = 0.8`, `CS2_STATTRAK_ODD = 0.1`) и цвета тиров.
 *
 * Назначение в BUBS DROP:
 * Когда игрок запрашивает вывод скина каталожной стоимостью `P` ₽ (ориентир Steam Market),
 * маршрутизатор автоматически выбирает самую выгодную P2P-площадку мгновенной поставки
 * (`CSFloat P2P`, `Buff163`, `Waxpeer Instant`), считает реальную закупочную цену в рублях
 * и фиксирует дополнительную арбитражную прибыль владельца на выводе (`ownerArbitrageRub`).
 */

import type { Item, Rarity } from './types.ts';

export type ProcurementVenue = 'Buff163' | 'CSFloat' | 'Waxpeer' | 'Skinport' | 'Steam';

/** Комиссии площадок из `oilcorporatebarn/aegis-skinfees` (MIT). */
export const VENUE_FEES_PCT: Record<ProcurementVenue, number> = {
  Buff163: 2.5,
  CSFloat: 2.0,
  Waxpeer: 6.0,
  Skinport: 12.0,
  Steam: 13.0,
};

/** Средний оптовый дисконт живого P2P-рынка относительно каталожной цены Steam. */
export const VENUE_BASE_DISCOUNT: Record<ProcurementVenue, number> = {
  Buff163: 0.275,
  CSFloat: 0.255,
  Waxpeer: 0.225,
  Skinport: 0.195,
  Steam: 0.0,
};

/** Среднее время автоматической доставки P2P-трейда игроку (в минутах). */
export const VENUE_DELIVERY_ETA_MIN: Record<ProcurementVenue, number> = {
  Waxpeer: 3,
  CSFloat: 5,
  Buff163: 8,
  Skinport: 12,
  Steam: 15,
};

/** Границы износа скинов CS2 по стандарту Valve (`ianlucas/cs2-lib`, MIT). */
export const CS2_WEAR_BOUNDS = {
  factoryNewMax: 0.07,
  minimalWearMax: 0.15,
  fieldTestedMax: 0.38,
  wellWornMax: 0.45,
  battleScarredMax: 1.0,
} as const;

/** Константы вероятностей контейнеров Valve (`ianlucas/cs2-lib`, MIT). */
export const CS2_VALVE_CONTAINER_CONSTANTS = {
  baseOddStep: 0.8,
  statTrakOdd: 0.1,
  rarityHex: {
    'Consumer Grade': '#b0c3d9',
    'Industrial Grade': '#5e98d9',
    'Mil-Spec Grade': '#4b69ff',
    Restricted: '#8847ff',
    Classified: '#d32ce6',
    Covert: '#eb4b4b',
    Extraordinary: '#e4ae39',
    Contraband: '#e4ae39',
  } satisfies Record<Rarity, string>,
} as const;

export type CS2WearCode = 'FN' | 'MW' | 'FT' | 'WW' | 'BS';

export interface VenueOptionQuote {
  venue: ProcurementVenue;
  venueFeePct: number;
  instantP2pClear: boolean;
  deliveryEtaMin: number;
  wholesaleBuyRub: number;
  ownerSavedRub: number;
  ownerSavedPct: number;
}

export interface SkinProcurementRoute {
  skinId: string;
  skinName: string;
  catalogPriceRub: number;
  wearCode: CS2WearCode;
  liquidityScore: number;
  bestVenue: ProcurementVenue;
  wholesaleBuyRub: number;
  ownerArbitrageRub: number;
  ownerArbitragePct: number;
  deliveryEtaMin: number;
  venues: VenueOptionQuote[];
}

/** Классифицирует float по стандарту Valve (`ianlucas/cs2-lib`). */
export function classifyCs2Wear(floatValue?: number | null, wearLabel?: string): CS2WearCode {
  if (typeof floatValue === 'number' && Number.isFinite(floatValue) && floatValue >= 0) {
    if (floatValue <= CS2_WEAR_BOUNDS.factoryNewMax) return 'FN';
    if (floatValue <= CS2_WEAR_BOUNDS.minimalWearMax) return 'MW';
    if (floatValue <= CS2_WEAR_BOUNDS.fieldTestedMax) return 'FT';
    if (floatValue <= CS2_WEAR_BOUNDS.wellWornMax) return 'WW';
    return 'BS';
  }
  const clean = (wearLabel ?? '').toLowerCase();
  if (clean.includes('factory') || clean === 'fn' || clean.includes('прямо с завода')) return 'FN';
  if (clean.includes('minimal') || clean === 'mw' || clean.includes('немного понош')) return 'MW';
  if (clean.includes('well-worn') || clean === 'ww' || clean.includes('поношенн')) return 'WW';
  if (clean.includes('battle') || clean === 'bs' || clean.includes('закалён')) return 'BS';
  return 'FT';
}

/** Оценка рыночной ликвидности предмета (0..99) для выбора мгновенного P2P-канала. */
export function estimateSkinLiquidity(item: Pick<Item, 'price' | 'rarity' | 'float' | 'wear'>): number {
  const wear = classifyCs2Wear(item.float, item.wear);
  const wearBonus = wear === 'FT' || wear === 'MW' ? 12 : wear === 'FN' ? 8 : -6;
  const priceBand =
    item.price <= 500
      ? 84
      : item.price <= 3_500
        ? 80
        : item.price <= 15_000
          ? 72
          : 61;
  const rarityAdj = item.rarity === 'Extraordinary' ? -5 : item.rarity === 'Covert' ? 3 : 5;
  return Math.max(35, Math.min(98, priceBand + wearBonus + rarityAdj));
}

/**
 * Рассчитывает оптимальный маршрут оптового закупа скина при выводе игроком
 * (на основе модели спредов `oilcorporatebarn/aegis-skinfees`).
 */
export function quoteSkinProcurementRoute(
  item: Pick<Item, 'id' | 'name' | 'price' | 'rarity' | 'float' | 'wear'>,
  options?: { preferInstantUnderMin?: number },
): SkinProcurementRoute {
  const catalogPriceRub = Math.max(1, Math.round(item.price));
  const wearCode = classifyCs2Wear(item.float, item.wear);
  const liquidityScore = estimateSkinLiquidity(item);
  const maxEta = options?.preferInstantUnderMin ?? 10;

  // Редкие дорогие ножи чуть уже по спреду, массовые винтовки — шире
  const raritySpreadShift =
    item.rarity === 'Extraordinary'
      ? -0.025
      : item.rarity === 'Covert'
        ? -0.01
        : 0.01;

  const candidateVenues: ProcurementVenue[] = ['CSFloat', 'Buff163', 'Waxpeer', 'Skinport', 'Steam'];
  const venues: VenueOptionQuote[] = candidateVenues.map((venue) => {
    const rawDiscount = Math.max(0, VENUE_BASE_DISCOUNT[venue] + raritySpreadShift);
    const feePenalty = venue === 'Steam' ? 0 : VENUE_FEES_PCT[venue] * 0.0015;
    const holdPenalty = venue === 'Skinport' ? 0.015 : 0; // 1.5% hold discount из aegis-skinfees
    const netDiscount = Math.max(0, Math.min(0.34, rawDiscount - feePenalty - holdPenalty));
    const wholesaleBuyRub =
      venue === 'Steam'
        ? catalogPriceRub
        : Math.max(1, Math.round(catalogPriceRub * (1 - netDiscount)));
    const ownerSavedRub = Math.max(0, catalogPriceRub - wholesaleBuyRub);
    const ownerSavedPct = Math.round((ownerSavedRub / catalogPriceRub) * 1000) / 10;
    return {
      venue,
      venueFeePct: VENUE_FEES_PCT[venue],
      instantP2pClear: VENUE_DELIVERY_ETA_MIN[venue] <= 8,
      deliveryEtaMin: VENUE_DELIVERY_ETA_MIN[venue],
      wholesaleBuyRub,
      ownerSavedRub,
      ownerSavedPct,
    };
  });

  // Выбираем самую дешёвую площадку среди быстрых P2P-каналов (<= maxEta мин)
  const fastEligible = venues.filter((v) => v.venue !== 'Steam' && v.deliveryEtaMin <= maxEta);
  const pool = fastEligible.length > 0 ? fastEligible : venues;
  const best = [...pool].sort((a, b) => a.wholesaleBuyRub - b.wholesaleBuyRub || a.deliveryEtaMin - b.deliveryEtaMin)[0]!;

  return {
    skinId: item.id,
    skinName: item.name,
    catalogPriceRub,
    wearCode,
    liquidityScore,
    bestVenue: best.venue,
    wholesaleBuyRub: best.wholesaleBuyRub,
    ownerArbitrageRub: best.ownerSavedRub,
    ownerArbitragePct: best.ownerSavedPct,
    deliveryEtaMin: best.deliveryEtaMin,
    venues,
  };
}
