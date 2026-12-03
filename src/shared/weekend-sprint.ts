/**
 * Турнир выходного дня «★ Knife Weekend Sprint» (P46-05).
 *
 * Пятница–воскресенье: игроки копят очки за высокочековые открытия VIP-синдикатов
 * (ножи, перчатки, Covert-стволы). Призовой фонд — ≤ 1.5% несгораемого сейфа
 * владельца, строго безрисково. В понедельник 00:00 UTC топ-10 получают
 * бонусы на баланс.
 *
 * Модель: `Clash.gg / SkinRave` weekend events с profit-guard.
 *
 * Очки начисляются только за дропы из кейсов с rarity ≥ Covert (ножи ★ =
 * Extraordinary дают ×3 множитель). Дешёвые фарм-дропы не учитываются —
 * турнир стимулирует именно высокочековые открытия.
 */

import type { HistoryEntry, Rarity } from './types.ts';

export interface WeekendSprintConfig {
  enabled: boolean;
  /** Доля несгораемого сейфа владельца в призовой фонд, %. */
  poolPercent: number;
  /** Потолок фонда ₽. */
  maxPoolRub: number;
  /** Минимальный фонд ₽ — ниже не платим. */
  minPoolRub: number;
  /** Доли мест топ-10; остаток — первому. */
  prizeShares: number[];
}

export const DEFAULT_WEEKEND_SPRINT: WeekendSprintConfig = {
  enabled: true,
  poolPercent: 1.5,
  maxPoolRub: 30_000,
  minPoolRub: 1_000,
  prizeShares: [0.25, 0.18, 0.13, 0.10, 0.08, 0.07, 0.06, 0.05, 0.05, 0.03],
};

/** Множитель очков по редкости дропа. */
const RARITY_MULTIPLIER: Record<Rarity, number> = {
  'Consumer Grade': 0,
  'Industrial Grade': 0,
  'Mil-Spec Grade': 0,
  Restricted: 0,
  Classified: 1,
  Covert: 2,
  Extraordinary: 3, // ножи ★
  Contraband: 3,
};

export interface WeekendSprintEntry {
  userId: string;
  name: string;
  avatar: string;
  points: number;
  bestDropName: string;
  bestDropPrice: number;
  bestDropRarity: Rarity;
  knifeCount: number;
}

export interface WeekendSprintReport {
  title: string;
  active: boolean;
  /** Начало турнира (пятница 00:00 UTC). */
  startsAt: string;
  /** Конец турнира (понедельник 00:00 UTC). */
  endsAt: string;
  secondsLeft: number;
  prizePool: number;
  formulaNote: string;
  contenders: (WeekendSprintEntry & { rank: number; reward: number })[];
  myPoints: number;
  myRank: number | null;
}

/**
 * Окно турниров выходного дня: пятница 00:00 → понедельник 00:00 UTC.
 * Вне этого окна турнир не активен.
 */
export function weekendSprintWindow(now: Date = new Date()): {
  active: boolean;
  startsAt: Date;
  endsAt: Date;
} {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = today.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  // Найти пятницу этой недели
  const fridayOffset = dow >= 5 ? dow - 5 : -(7 - (5 - dow));
  // Если сегодня воскресенье (dow=0), offset = -(7-5) = -2 → пятница 2 дня назад ✓
  // Если сегодня пятница (dow=5), offset = 0 ✓
  // Если сегодня суббота (dow=6), offset = 1 → ошибка! нужно -1
  const adjustedOffset = dow === 0 ? -2 : dow === 6 ? -1 : fridayOffset;
  const startsAt = new Date(today);
  startsAt.setUTCDate(today.getUTCDate() + adjustedOffset);
  const endsAt = new Date(startsAt);
  endsAt.setUTCDate(startsAt.getUTCDate() + 3); // пятница + 3 дня = понедельник
  const active = now >= startsAt && now < endsAt;
  return { active, startsAt, endsAt };
}

/**
 * Считает очки турнира из истории открытий игрока за окно.
 * Очки = Σ (droppedItem.price × rarityMultiplier).
 */
export function calculateSprintPoints(
  history: HistoryEntry[],
  windowStart: Date,
  windowEnd: Date,
  now: Date = new Date(),
): { points: number; bestDropName: string; bestDropPrice: number; bestDropRarity: Rarity; knifeCount: number } {
  const startMs = windowStart.getTime();
  const endMs = Math.min(windowEnd.getTime(), now.getTime());
  let points = 0;
  let bestDropPrice = 0;
  let bestDropName = '';
  let bestDropRarity: Rarity = 'Mil-Spec Grade';
  let knifeCount = 0;

  for (const entry of history) {
    if (entry.kind !== 'open') continue;
    const at = Date.parse(entry.at);
    if (!Number.isFinite(at) || at < startMs || at >= endMs) continue;
    const item = entry.item;
    if (!item) continue;
    const mult = RARITY_MULTIPLIER[item.rarity] ?? 0;
    if (mult === 0) continue;
    points += Math.round(item.price * mult);
    if (item.price > bestDropPrice) {
      bestDropPrice = item.price;
      bestDropName = item.name;
      bestDropRarity = item.rarity;
    }
    if (item.rarity === 'Extraordinary' || item.rarity === 'Contraband') {
      knifeCount += 1;
    }
  }

  return { points, bestDropName, bestDropPrice, bestDropRarity, knifeCount };
}

/**
 * Призовой фонд = доля несгораемого сейфа, ограниченная потолком и минимумом.
 */
export function sprintPrizePool(lockedOwnerVaultRub: number, config: WeekendSprintConfig): number {
  if (!config.enabled) return 0;
  const raw = Math.round((lockedOwnerVaultRub * config.poolPercent) / 100);
  const capped = Math.min(raw, config.maxPoolRub);
  return capped >= config.minPoolRub ? capped : 0;
}

/**
 * Делит фонд по долям мест; остаток от округления — первому.
 */
export function splitSprintPrize(pool: number, shares: number[]): number[] {
  if (pool <= 0 || shares.length === 0) return [];
  const total = shares.reduce((sum, s) => sum + s, 0) || 1;
  const amounts = shares.map((s) => Math.floor((pool * s) / total));
  const rest = pool - amounts.reduce((sum, a) => sum + a, 0);
  if (amounts.length) amounts[0] += rest;
  return amounts;
}
