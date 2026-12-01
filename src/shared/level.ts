/**
 * Уровни и XP без node:crypto: тот же расчёт нужен и серверу, и браузеру
 * (профиль, награды). Раньше функции лежали в rewards.ts, который тянет
 * стабильный хеш из node:crypto и ломал клиентскую сборку.
 */

/** Опыт: 1 XP за каждые 10 капель оборота. Оборото-зависимый, а не «за клик». */
export const XP_PER_CURRENCY = 10;

export function xpForWager(amount: number): number {
  return Math.max(0, Math.floor(Number(amount) / XP_PER_CURRENCY));
}

/** Сколько всего XP нужно, чтобы достичь уровня `level`. Уровень 1 — ноль. */
export function xpForLevel(level: number): number {
  const safe = Math.max(1, Math.min(100, Math.round(level)));
  return 250 * ((safe - 1) * safe) / 2;
}

export function levelFromXp(xp: number): number {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < 100 && total >= xpForLevel(level + 1)) level += 1;
  return level;
}

export interface LevelProgress {
  xp: number;
  level: number;
  /** XP внутри текущего уровня. */
  into: number;
  /** Сколько XP нужно на весь текущий уровень. */
  span: number;
  /** XP, при котором будет следующий уровень. */
  nextAt: number;
  /** 0…1. */
  percent: number;
  maxed: boolean;
}

export function levelProgress(xp: number): LevelProgress {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  const level = levelFromXp(total);
  const base = xpForLevel(level);
  const nextAt = level >= 100 ? base : xpForLevel(level + 1);
  const span = Math.max(1, nextAt - base);
  const into = Math.max(0, Math.min(span, total - base));
  return {
    xp: total,
    level,
    into,
    span,
    nextAt,
    percent: level >= 100 ? 1 : into / span,
    maxed: level >= 100,
  };
}

