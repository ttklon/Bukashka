/**
 * Денежные формулы апгрейда и раскладки — отдельно от роутов, чтобы их можно
 * было проверить тестами и показать игроку те же числа, что считает сервер.
 */

/** Апгрейд не может стоить дешевле 1% и дороже 90%: иначе игра ломается в одну сторону. */
export const UPGRADE_MIN_CHANCE = 0.01;
export const UPGRADE_MAX_CHANCE = 0.9;

/**
 * Шанс апгрейда: доля ставки от цены цели, минус комиссия площадки.
 * `null` — цель слишком дорогая, ставку нужно увеличить.
 */
export function upgradeChance(stakeValue: number, targetPrice: number, edge: number): number | null {
  if (!(stakeValue > 0) || !(targetPrice > 0)) return null;
  const fair = stakeValue / targetPrice;
  const chance = Math.min(UPGRADE_MAX_CHANCE, fair * (1 - Math.min(0.5, Math.max(0, edge))));
  return chance < UPGRADE_MIN_CHANCE ? null : chance;
}

/** Вилка раскладки: в среднем 90%, но не ниже 60% и не выше 120% от суммы набора. */
export const CONTRACT_BAND_LOW = 0.6;
export const CONTRACT_BAND_HIGH = 1.2;

/** Множитель раскладки: от `low` до `high` в зависимости от ролла (0…1). */
export function contractFactor(unit: number, low: number, high: number): number {
  const safe = Number.isFinite(unit) ? Math.min(1, Math.max(0, unit)) : 0;
  return low + (high - low) * safe;
}
