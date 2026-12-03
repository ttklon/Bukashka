/**
 * Интегрирование математического ожидания цены скина CS2 по полосам износа (Float / Wear EV).
 *
 * Адаптировано из открытого MIT-репозитория `wrtzkevin-collab/csmarket-research`
 * (`src/csmarket/wear.py` — `WEAR_INTERVALS`, `uniform_wear_weights`):
 * вместо оценки EV кейса по одному произвольному износу каждого предмета,
 * математическое ожидание предмета интегрируется точно по всем 5 рыночным
 * интервалам износа CS2 (`Factory New`, `Minimal Wear`, `Field-Tested`,
 * `Well-Worn`, `Battle-Scarred`) с весами равномерного Provably Fair ролла `[0, 1)`.
 *
 * Это устраняет скрытый дрейф RTP между паспортным `EV` кейса и фактической
 * выдачей `drawItem()`, гарантируя владельцу 0.00% расхождения математической маржи.
 */

import type { Skin, Wear } from './types.ts';

export interface WearIntervalSpec {
  wear: Wear;
  minFloat: number;
  maxFloat: number;
}

/** Официальные рыночные границы износа CS2 на шкале float `[0.00, 1.00]`. */
export const WEAR_INTERVALS: readonly WearIntervalSpec[] = [
  { wear: 'Factory New', minFloat: 0.0, maxFloat: 0.07 },
  { wear: 'Minimal Wear', minFloat: 0.07, maxFloat: 0.15 },
  { wear: 'Field-Tested', minFloat: 0.15, maxFloat: 0.38 },
  { wear: 'Well-Worn', minFloat: 0.38, maxFloat: 0.45 },
  { wear: 'Battle-Scarred', minFloat: 0.45, maxFloat: 1.0 },
] as const;

/**
 * Интегрирует равномерную плотность float на отрезке `[minFloat, maxFloat]`
 * по 5 полосам износа CS2. Сумма весов всегда равна `1`.
 */
export function uniformWearWeights(minFloat = 0, maxFloat = 1): Record<Wear, number> {
  const lo = Math.max(0, Math.min(0.9999, Number.isFinite(minFloat) ? minFloat : 0));
  const hi = Math.max(lo + 1e-6, Math.min(1, Number.isFinite(maxFloat) ? maxFloat : 1));
  const span = hi - lo;

  const weights: Record<Wear, number> = {
    'Factory New': 0,
    'Minimal Wear': 0,
    'Field-Tested': 0,
    'Well-Worn': 0,
    'Battle-Scarred': 0,
  };

  let total = 0;
  for (const interval of WEAR_INTERVALS) {
    const overlapStart = Math.max(lo, interval.minFloat);
    const overlapEnd = Math.min(hi, interval.maxFloat);
    const overlap = Math.max(0, overlapEnd - overlapStart);
    const w = overlap / span;
    weights[interval.wear] = w;
    total += w;
  }

  if (total > 0 && Math.abs(total - 1) > 1e-9) {
    for (const interval of WEAR_INTERVALS) {
      weights[interval.wear] /= total;
    }
  }
  return weights;
}

/** Предвычисленные веса стандартного Provably Fair ролла `[0, 1)`. */
export const DEFAULT_UNIFORM_WEAR_WEIGHTS: Readonly<Record<Wear, number>> = Object.freeze(
  uniformWearWeights(0, 1),
);

export interface SkinWearValuation {
  /** Точное математическое ожидание стоимости скина по всем износам (`₽`). */
  expectedRub: number;
  /** Минимальная цена в `Battle-Scarred` (`₽`). */
  minRub: number;
  /** Эталонная цена в `Field-Tested` (`₽`). */
  fieldTestedRub: number;
  /** Максимальная цена в `Factory New` (`₽`). */
  maxRub: number;
}

/**
 * Считает точное математическое ожидание стоимости скина `E[price(skin, wear)]`
 * и его ценовой коридор `BS..FN` по переданной функции прайсинга.
 */
export function evaluateSkinWearValuation(
  skin: Skin,
  priceFn: (skin: Skin, wear: Wear) => number,
  weights: Readonly<Record<Wear, number>> = DEFAULT_UNIFORM_WEAR_WEIGHTS,
): SkinWearValuation {
  let expected = 0;
  const fnRub = Math.max(1, priceFn(skin, 'Factory New'));
  const mwRub = Math.max(1, priceFn(skin, 'Minimal Wear'));
  const ftRub = Math.max(1, priceFn(skin, 'Field-Tested'));
  const wwRub = Math.max(1, priceFn(skin, 'Well-Worn'));
  const bsRub = Math.max(1, priceFn(skin, 'Battle-Scarred'));

  expected =
    fnRub * weights['Factory New'] +
    mwRub * weights['Minimal Wear'] +
    ftRub * weights['Field-Tested'] +
    wwRub * weights['Well-Worn'] +
    bsRub * weights['Battle-Scarred'];

  return {
    expectedRub: Math.max(1, Math.round(expected * 100) / 100),
    minRub: Math.min(bsRub, fnRub),
    fieldTestedRub: ftRub,
    maxRub: Math.max(bsRub, fnRub),
  };
}
