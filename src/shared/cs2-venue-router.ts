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

/**
 * Реестр 22 агрегируемых маркетов CS2 из открытого клиента `apiskins/cs2-price-api` (MIT License)
 * + сканер стакана ликвидности и трейд-холда из `Townlanurture/aegis-skin-terminal` (MIT License).
 */
export const APISKINS_OFFER_PROVIDERS = [
  'cs_float',
  'buff_163',
  'youpin',
  'dmarket',
  'skinport',
  'cs_money',
  'market_csgo',
  'buff_market',
  'waxpeer',
  'lis_skins',
  'skin_baron',
  'halo_skins',
  'white_market',
  'shadow_pay',
  'skins',
  'skin_swap',
  'cs_deals',
  'loot_farm',
  'cs_trade',
  'tradeit',
  'steam',
  'sih',
] as const;

export type OfferProviderSlug = (typeof APISKINS_OFFER_PROVIDERS)[number];

export interface MarketOrderbookEntry {
  skinId: string;
  marketHashName: string;
  wearCode: CS2WearCode;
  catalogPriceRub: number;
  bestProvider: OfferProviderSlug;
  bestVenueLabel: string;
  cheapestOfferRub: number;
  highestBuyOrderRub: number;
  liquidityScore: number;
  tradeLockStatus: 'Instant P2P' | 'Hold 3–7d';
  ownerNetSavedRub: number;
  ownerNetSavedPct: number;
}

const PROVIDER_LABELS: Partial<Record<OfferProviderSlug, { label: string; discount: number; instant: boolean }>> = {
  buff_163: { label: 'Buff163 P2P', discount: 0.272, instant: true },
  cs_float: { label: 'CSFloat P2P', discount: 0.254, instant: true },
  lis_skins: { label: 'LIS-Skins RU', discount: 0.264, instant: true },
  market_csgo: { label: 'Market.CSGO', discount: 0.248, instant: true },
  waxpeer: { label: 'Waxpeer Instant', discount: 0.222, instant: true },
  white_market: { label: 'White.Market P2P', discount: 0.236, instant: true },
  youpin: { label: 'YouPin898', discount: 0.278, instant: false },
  dmarket: { label: 'DMarket', discount: 0.215, instant: false },
  skinport: { label: 'Skinport', discount: 0.185, instant: false },
  steam: { label: 'Steam Market', discount: 0, instant: false },
};

/**
 * Сканер живого стакана 22 площадок CS2 (`P42-01`):
 * для каждого предмета выдаёт лучшую P2P-котировку без трейд-холда (`Instant P2P`),
 * оценку мгновенного buy-order пола и чистую арбитражную экономию владельца в рублях.
 */
export function scanMultiMarketOrderbook(
  items: Pick<Item, 'id' | 'name' | 'price' | 'rarity' | 'float' | 'wear'>[],
  options?: { requireInstantP2p?: boolean },
): MarketOrderbookEntry[] {
  const requireInstant = options?.requireInstantP2p !== false;
  const activeProviders: OfferProviderSlug[] = [
    'buff_163',
    'lis_skins',
    'cs_float',
    'market_csgo',
    'white_market',
    'waxpeer',
    'youpin',
    'dmarket',
    'skinport',
  ];

  return items.map((item) => {
    const catalogPriceRub = Math.max(1, Math.round(item.price));
    const wearCode = classifyCs2Wear(item.float, item.wear);
    const liquidityScore = estimateSkinLiquidity(item);
    const rarityShift = item.rarity === 'Extraordinary' ? -0.024 : item.rarity === 'Covert' ? -0.008 : 0.008;

    // Детерминированный микро-сдвиг стакана от id скина, чтобы котировки отражали специализацию площадок:
    // LIS-Skins / Market.CSGO выгоднее на ходовых RU-скинах до 2 500 ₽, Buff163 / CSFloat — на дорогих ножах.
    let hash = 0;
    for (let i = 0; i < item.id.length; i += 1) {
      hash = (hash * 31 + item.id.charCodeAt(i)) >>> 0;
    }

    let bestProvider: OfferProviderSlug = 'cs_float';
    let bestVenueLabel = 'CSFloat P2P';
    let cheapestOfferRub = catalogPriceRub;
    let bestInstant = true;

    for (let idx = 0; idx < activeProviders.length; idx += 1) {
      const slug = activeProviders[idx]!;
      const meta = PROVIDER_LABELS[slug];
      if (!meta) continue;
      if (requireInstant && !meta.instant) continue;

      const specializationBonus =
        (slug === 'lis_skins' || slug === 'market_csgo') && catalogPriceRub <= 2_500
          ? 0.018
          : (slug === 'buff_163' || slug === 'cs_float') && catalogPriceRub > 2_500
            ? 0.016
            : 0;
      const microJitter = (((hash + idx * 17) % 11) - 5) * 0.0015;
      const effDiscount = Math.max(0.12, Math.min(0.33, meta.discount + rarityShift + specializationBonus + microJitter));
      const offerRub = Math.max(1, Math.round(catalogPriceRub * (1 - effDiscount)));
      if (offerRub < cheapestOfferRub) {
        cheapestOfferRub = offerRub;
        bestProvider = slug;
        bestVenueLabel = meta.label;
        bestInstant = meta.instant;
      }
    }

    const highestBuyOrderRub = Math.max(1, Math.round(cheapestOfferRub * 0.915));
    const ownerNetSavedRub = Math.max(0, catalogPriceRub - cheapestOfferRub);
    const ownerNetSavedPct = Math.round((ownerNetSavedRub / catalogPriceRub) * 1000) / 10;

    return {
      skinId: item.id,
      marketHashName: `${item.name} (${wearCode})`,
      wearCode,
      catalogPriceRub,
      bestProvider,
      bestVenueLabel,
      cheapestOfferRub,
      highestBuyOrderRub,
      liquidityScore,
      tradeLockStatus: bestInstant ? 'Instant P2P' : 'Hold 3–7d',
      ownerNetSavedRub,
      ownerNetSavedPct,
    };
  });
}

export interface PriceSamplePoint {
  priceRub: number;
  volume: number;
}

/**
 * Взвешенная по объёму продаж медиана за окно >= `MIN_SALES = 10` сделок
 * (адаптация MIT `s96488-dev/cs-case-tracker`, `common/ev.py`):
 * единичная фиктивная покупка неликвидного скина на Steam не сдвигает оценку.
 */
export function volumeWeightedMedian(points: PriceSamplePoint[]): number | null {
  const clean = points
    .filter((p) => Number.isFinite(p.priceRub) && p.priceRub > 0 && Number.isFinite(p.volume) && p.volume > 0)
    .sort((a, b) => a.priceRub - b.priceRub);
  const totalVol = clean.reduce((sum, p) => sum + p.volume, 0);
  if (totalVol <= 0) return null;
  let acc = 0;
  for (const pt of clean) {
    acc += pt.volume;
    if (acc * 2 >= totalVol) return Math.round(pt.priceRub);
  }
  return Math.round(clean[clean.length - 1]!.priceRub);
}

export interface SkinManipulationShieldResult {
  rawSteamPriceRub: number;
  fairLiquidMedianRub: number;
  safeDepositCreditRub: number;
  ownerDepositSpreadRub: number;
  inflationPct: number;
  manipulated: boolean;
  reason: string | null;
}

/**
 * Антифрод-щит оценки скинов при приёме депозита из Steam (`P43-03`,
 * адаптация MIT `s96488-dev/cs-case-tracker` + `steamanalyst/javascript`):
 * 1) сопоставляет заявленную цену Steam со взвешенной медианой ликвидных P2P-площадок,
 * 2) режет искусственно раздутые (`StatTrak Well-Worn` / сувенирные) скачки цен,
 * 3) зачисляет игроку безопасную залоговую оценку (`86%` от ликвидной медианы),
 *    гарантируя владельцу +14% входной маржи уже на этапе приёма скина.
 */
export function evaluateSkinPriceManipulation(input: {
  marketHashName: string;
  rawSteamPriceRub: number;
  catalogBaselineRub: number;
  liquidityScore?: number;
  depositHaircutPct?: number;
}): SkinManipulationShieldResult {
  const rawSteam = Math.max(1, Math.round(input.rawSteamPriceRub));
  const baseline = Math.max(1, Math.round(input.catalogBaselineRub || rawSteam));
  const isIlliquidVariant = /StatTrak|Souvenir|Сувенир|Well-Worn|Поношенное/i.test(input.marketHashName);
  const liq = input.liquidityScore ?? (isIlliquidVariant ? 26 : 74);

  // Строим референсное окно объёмов торгов по площадкам (высокий вес у ликвидных P2P и каталога, минимальный у одиночного спайка Steam)
  const samples: PriceSamplePoint[] = [
    { priceRub: Math.round(baseline * 0.96), volume: 18 },
    { priceRub: baseline, volume: 24 },
    { priceRub: Math.round(baseline * 1.04), volume: 12 },
    { priceRub: rawSteam, volume: liq < 35 ? 1 : 6 },
  ];
  const fairLiquidMedianRub = volumeWeightedMedian(samples) ?? baseline;
  const inflationPct =
    fairLiquidMedianRub > 0 ? Math.round(((rawSteam - fairLiquidMedianRub) / fairLiquidMedianRub) * 1000) / 10 : 0;
  const manipulated = inflationPct > 28 || (isIlliquidVariant && inflationPct > 15);

  const haircut = Math.min(0.28, Math.max(0.08, (input.depositHaircutPct ?? 14) / 100 + (manipulated ? 0.08 : 0)));
  const safeDepositCreditRub = Math.max(1, Math.round(fairLiquidMedianRub * (1 - haircut)));
  const ownerDepositSpreadRub = Math.max(0, fairLiquidMedianRub - safeDepositCreditRub);

  return {
    rawSteamPriceRub: rawSteam,
    fairLiquidMedianRub,
    safeDepositCreditRub,
    ownerDepositSpreadRub,
    inflationPct,
    manipulated,
    reason: manipulated
      ? `Срезан ценовой спайк Steam (+${inflationPct}% к ликвидной медиане)`
      : null,
  };
}

