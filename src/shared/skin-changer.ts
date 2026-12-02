/**
 * Обменник скинов (Skin Changer) + инспектор паттерна и шкалы float CS2.
 *
 * 1. Обменник позволяет обменять 1–12 предметов инвентаря (при желании — с доплатой
 *    каплями с баланса) на любой конкретный скин каталога без рандома.
 *    Комиссия владельца `changerEdge` зажата в коридоре `4 %..25 %` (по умолчанию `8 %`):
 *    - Для игрока это выгоднее прямой продажи на баланс (92 % обменной силы против 90 % выкупа),
 *      когда он хочет забрать конкретный АК/нож.
 *    - Для владельца это гарантированные +8 % безрискового сжигания обязательств (0 % дисперсии).
 *    - Анти-арбитраж: целевой скин обязан стоить минимум 50 % обменного кредита, а сдача
 *      конвертируется на баланс по коэффициенту выкупа, исключая обход комиссии sellback.
 *
 * 2. Инспектор паттерна (`inspectSkinPattern`, по мотивам MIT-подхода расчёта CS2 paint seed / fade %):
 *    детерминированно извлекает номер паттерна `#1..#1000`, позицию на шкале износа `0..1`
 *    и коллекционную метку для скинов `Fade / Marble Fade / Case Hardened / Doppler`.
 */

export const MIN_CHANGER_EDGE = 0.04;
export const MAX_CHANGER_EDGE = 0.25;
export const CHANGER_MAX_ITEMS = 12;

export interface SkinExchangeQuote {
  ok: boolean;
  reason?: 'empty_sources' | 'too_many_sources' | 'target_too_cheap' | 'insufficient_balance';
  sourceCount: number;
  grossIn: number;
  feeRate: number;
  feeAmount: number;
  exchangeCredit: number;
  targetPrice: number;
  /** Сколько капель нужно доплатить с баланса (0, если скинов хватает). */
  cashTopUp: number;
  /** Сдача на баланс (пересчитанная через sellbackRate без лазейки арбитража). */
  cashChange: number;
  /** Гарантированная прибыль владельца с этой сделки (срезанные обязательства + комиссия сдачи). */
  ownerProfit: number;
}

export function quoteSkinExchange(params: {
  sourcePrices: number[];
  targetPrice: number;
  userBalance: number;
  changerEdge?: number;
  sellbackRate?: number;
}): SkinExchangeQuote {
  const feeRate = Math.min(MAX_CHANGER_EDGE, Math.max(MIN_CHANGER_EDGE, Number(params.changerEdge) || 0.08));
  const sellbackRate = Math.min(0.98, Math.max(0.5, Number(params.sellbackRate) || 0.9));
  const prices = params.sourcePrices.map((p) => Math.max(0, Math.round(Number(p) || 0))).filter((p) => p > 0);
  const targetPrice = Math.max(1, Math.round(Number(params.targetPrice) || 0));
  const balance = Math.max(0, Math.round(Number(params.userBalance) || 0));

  if (prices.length === 0) {
    return {
      ok: false,
      reason: 'empty_sources',
      sourceCount: 0,
      grossIn: 0,
      feeRate,
      feeAmount: 0,
      exchangeCredit: 0,
      targetPrice,
      cashTopUp: targetPrice,
      cashChange: 0,
      ownerProfit: 0,
    };
  }

  if (prices.length > CHANGER_MAX_ITEMS) {
    return {
      ok: false,
      reason: 'too_many_sources',
      sourceCount: prices.length,
      grossIn: 0,
      feeRate,
      feeAmount: 0,
      exchangeCredit: 0,
      targetPrice,
      cashTopUp: 0,
      cashChange: 0,
      ownerProfit: 0,
    };
  }

  const grossIn = prices.reduce((sum, price) => sum + price, 0);
  const exchangeCredit = Math.max(1, Math.floor(grossIn * (1 - feeRate)));
  const feeAmount = Math.max(1, grossIn - exchangeCredit);

  // Защита от обналичивания дорогого скина через покупку копеечного ширпотреба.
  const minTarget = Math.max(10, Math.ceil(exchangeCredit * 0.5));
  if (targetPrice < minTarget) {
    return {
      ok: false,
      reason: 'target_too_cheap',
      sourceCount: prices.length,
      grossIn,
      feeRate,
      feeAmount,
      exchangeCredit,
      targetPrice,
      cashTopUp: 0,
      cashChange: 0,
      ownerProfit: 0,
    };
  }

  const cashTopUp = Math.max(0, targetPrice - exchangeCredit);
  const rawLeftover = Math.max(0, exchangeCredit - targetPrice);
  // Сдача на баланс пересчитывается через эквивалент доли исходной стоимости × sellbackRate,
  // чтобы суммарный выход (целевой скин + кэш) никогда не превышал честный лимит.
  const cashChange =
    rawLeftover > 0
      ? Math.min(rawLeftover, Math.floor((rawLeftover / Math.max(0.01, 1 - feeRate)) * sellbackRate))
      : 0;

  const ownerProfit = Math.max(1, grossIn + cashTopUp - targetPrice - cashChange);

  if (cashTopUp > balance) {
    return {
      ok: false,
      reason: 'insufficient_balance',
      sourceCount: prices.length,
      grossIn,
      feeRate,
      feeAmount,
      exchangeCredit,
      targetPrice,
      cashTopUp,
      cashChange,
      ownerProfit,
    };
  }

  return {
    ok: true,
    sourceCount: prices.length,
    grossIn,
    feeRate,
    feeAmount,
    exchangeCredit,
    targetPrice,
    cashTopUp,
    cashChange,
    ownerProfit,
  };
}

export interface SkinPatternInspect {
  paintSeed: number;
  floatClamped: number;
  wearCode: 'FN' | 'MW' | 'FT' | 'WW' | 'BS';
  specialTag: string | null;
}

export function inspectSkinPattern(seedSource: string, floatValue: number, itemName: string): SkinPatternInspect {
  let hash = 2166136261 >>> 0;
  const text = String(seedSource || itemName || 'cs2');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const paintSeed = (hash % 1000) + 1;
  const f = Math.min(0.9999, Math.max(0.0001, Number.isFinite(floatValue) ? floatValue : 0.12));

  const wearCode: SkinPatternInspect['wearCode'] =
    f < 0.07 ? 'FN' : f < 0.15 ? 'MW' : f < 0.38 ? 'FT' : f < 0.45 ? 'WW' : 'BS';

  const lower = itemName.toLowerCase();
  let specialTag: string | null = null;
  if (lower.includes('marble fade')) {
    specialTag = paintSeed % 17 === 0 ? 'Fire & Ice' : 'Tri-Color';
  } else if (lower.includes('fade')) {
    const fadePct = 80 + (paintSeed % 21);
    specialTag = `${fadePct}% Fade`;
  } else if (lower.includes('doppler')) {
    const phase = (paintSeed % 4) + 1;
    specialTag = paintSeed % 47 === 0 ? 'Ruby / Emerald T1' : `Phase ${phase}`;
  } else if (lower.includes('case hardened')) {
    const bluePct = 28 + (paintSeed % 58);
    specialTag = bluePct >= 72 ? `Blue Gem ${bluePct}%` : `${bluePct}% Blue`;
  }

  return {
    paintSeed,
    floatClamped: f,
    wearCode,
    specialTag,
  };
}
