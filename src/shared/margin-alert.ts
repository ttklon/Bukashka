/**
 * Алерт «маржа ниже 5 % три дня подряд».
 *
 * Один плохой день — дисперсия. Три полных дня с оборотом выше минимума — уже
 * сигнал: либо цены/выплаты уехали, либо бонусы съедают оборот. Алерт не считает
 * сегодняшний неполный день и не срабатывает на выходных с нулевым оборотом.
 */

export interface MarginDay {
  /** ISO-дата `2026-11-29`. */
  date: string;
  turnover: number;
  /** NET: оборот − выплаты − бонусы. */
  net: number;
}

export interface LowMarginStreak {
  /** Средняя маржа за три дня, 0.032 = 3,2 %. */
  margin: number;
  days: MarginDay[];
  /** Готовая строка для дайджеста. */
  text: string;
}

export interface LowMarginOptions {
  /** Ниже этой маржи день считается плохим. */
  floor?: number;
  /** Дни с меньшим оборотом не считаем: это шум, а не тренд. */
  minimumTurnover?: number;
  /** Сколько полных дней подряд нужно. */
  days?: number;
}

const pct = (value: number) => {
  const text = (value * 100).toFixed(1).replace('.', ',');
  return `${text.startsWith('-') ? `−${text.slice(1)}` : text}%`;
};

const dayMs = (date: string) => new Date(`${date}T00:00:00.000Z`).getTime();

/** Строка «маржа ниже 5 % три дня: 3,1 / 2,4 / 4,0 %». */
export function lowMarginStreak(
  rows: MarginDay[],
  options: LowMarginOptions = {},
): LowMarginStreak | null {
  const floor = options.floor ?? 0.05;
  const minimumTurnover = options.minimumTurnover ?? 1_000;
  const needed = options.days ?? 3;
  if (!Array.isArray(rows) || rows.length < needed) return null;

  const clean = rows
    .filter((row) => row && /^\d{4}-\d{2}-\d{2}$/.test(String(row.date)))
    .filter((row) => Number.isFinite(Number(row.turnover)) && Number.isFinite(Number(row.net)))
    .map((row) => ({ date: String(row.date), turnover: Number(row.turnover), net: Number(row.net) }))
    .slice(-needed);
  if (clean.length < needed) return null;

  for (let i = 1; i < clean.length; i += 1) {
    if (dayMs(clean[i].date) - dayMs(clean[i - 1].date) !== 86_400_000) return null;
  }
  if (clean.some((row) => row.turnover < minimumTurnover)) return null;

  const margins = clean.map((row) => (row.turnover > 0 ? row.net / row.turnover : 0));
  if (margins.some((margin) => margin >= floor)) return null;

  const margin = margins.reduce((sum, value) => sum + value, 0) / margins.length;
  return {
    margin,
    days: clean,
    text: `Маржа ниже ${pct(floor)} ${needed} дн. подряд: ${margins.map(pct).join(' / ')} — проверьте RTP, цены и бонусы`,
  };
}
