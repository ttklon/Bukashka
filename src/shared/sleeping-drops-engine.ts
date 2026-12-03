/**
 * Авто-конвертация спящих мелких дропов (P46-04).
 *
 * Игроки часто копят мелкие скины (< 100 ₽), которые никогда не выводятся —
 * они забивают инвентарь и очередь вывода. Движок находит предметы старше
 * `thresholdHours` и предлагает конвертировать их в баланс с бонусом `+3%`
 * поверх ставки sellback. Выгода владельца: спящий инвентарь возвращается
 * в оборот (новые прокруты), а очередь вывода разгружается от неликвида.
 *
 * Вдохновлено авто-конвертацией `GGDrop / Key-Drop` («Авто-продажа дубликатов»),
 * но расширенно до всех мелких дропов, а не только дублей.
 */

import type { InventoryItem } from './types.ts';

export interface SleepingDropCandidate {
  uid: string;
  name: string;
  price: number;
  obtainedAt: string;
  ageHours: number;
  /** Выплата с бонусом: price × (sellbackRate + bonus). */
  payout: number;
  /** Бонус поверх sellback, в долях (0.03 = +3%). */
  bonusFraction: number;
}

export interface SleepingDropsReport {
  eligible: SleepingDropCandidate[];
  totalCount: number;
  totalPayout: number;
  /** Порог цены ₽, ниже которого дроп считается «спящим». */
  maxPriceRub: number;
  /** Порог возраста в часах. */
  thresholdHours: number;
}

export interface SleepingDropsOptions {
  /** Максимальная цена предмета ₽ для конвертации (по умолчанию 100). */
  maxPriceRub?: number;
  /** Минимальный возраст в часах (по умолчанию 72). */
  thresholdHours?: number;
  /** Бонус к sellbackRate в долях (по умолчанию 0.03 = +3%). */
  bonusFraction?: number;
  /** Текущая ставка sellback (по умолчанию 0.9). */
  sellbackRate?: number;
  /** Текущее время (мс) для тестов. */
  now?: number;
  /** Максимальное число предметов в одном отчёте. */
  limit?: number;
}

export const DEFAULT_SLEEPING_DROPS_OPTIONS: Required<Omit<SleepingDropsOptions, 'now'>> = {
  maxPriceRub: 100,
  thresholdHours: 72,
  bonusFraction: 0.03,
  sellbackRate: 0.9,
  limit: 100,
};

/**
 * Находит спящие мелкие дропы в инвентаре игрока.
 * Не мутирует инвентарь — только отчёт для предпросмотра.
 */
export function findSleepingDrops(
  inventory: InventoryItem[],
  options: SleepingDropsOptions = {},
): SleepingDropsReport {
  const {
    maxPriceRub,
    thresholdHours,
    bonusFraction,
    sellbackRate,
    limit,
  } = { ...DEFAULT_SLEEPING_DROPS_OPTIONS, ...options };
  const now = options.now ?? Date.now();
  const thresholdMs = thresholdHours * 3_600_000;
  const effectiveRate = Math.min(1, sellbackRate + bonusFraction);

  const eligible: SleepingDropCandidate[] = [];
  for (const entry of inventory) {
    const price = entry.item.price;
    if (price <= 0 || price > maxPriceRub) continue;
    const obtained = Date.parse(entry.obtainedAt);
    if (!Number.isFinite(obtained)) continue;
    const ageMs = now - obtained;
    if (ageMs < thresholdMs) continue;
    const ageHours = ageMs / 3_600_000;
    eligible.push({
      uid: entry.uid,
      name: entry.item.name,
      price,
      obtainedAt: entry.obtainedAt,
      ageHours: Math.round(ageHours * 10) / 10,
      payout: Math.max(1, Math.round(price * effectiveRate)),
      bonusFraction,
    });
  }

  eligible.sort((a, b) => b.payout - a.payout);
  const capped = eligible.slice(0, limit);
  const totalPayout = capped.reduce((sum, c) => sum + c.payout, 0);

  return {
    eligible: capped,
    totalCount: capped.length,
    totalPayout,
    maxPriceRub,
    thresholdHours,
  };
}

/**
 * Считает, безопасно ли предлагать авто-конвертацию: бонус не должен
 * превышать маржу sellback владельца. При sellbackRate = 0.9 и bonus = 0.03
 * выплата = 93%, edge владельца = 7% — в норме.
 */
export function sleepingDropsSafe(options: SleepingDropsOptions = {}): {
  ok: boolean;
  reason?: string;
  effectiveRate: number;
} {
  const { sellbackRate, bonusFraction } = { ...DEFAULT_SLEEPING_DROPS_OPTIONS, ...options };
  const effectiveRate = Math.min(1, sellbackRate + bonusFraction);
  if (effectiveRate >= 1) {
    return { ok: false, reason: 'sellback + bonus ≥ 100% — конвертация убыточна', effectiveRate };
  }
  // Минимальный edge владельца 5%
  if (effectiveRate > 0.95) {
    return { ok: false, reason: 'sellback + bonus > 95% — edge владельца < 5%', effectiveRate };
  }
  return { ok: true, effectiveRate };
}
