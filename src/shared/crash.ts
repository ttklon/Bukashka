/**
 * Краш: множитель растёт со временем, раунд заканчивается на скрытой точке.
 *
 * Точка краша выводится из HMAC-ролла так, чтобы у площадки оставалась
 * заданная маржа: P(краш ≥ m) ≈ (1 − edge) / m. Игрок забирает выплату
 * в момент t, пока множитель меньше точки краша.
 */
export const CRASH = {
  minStake: 10,
  maxStake: 20_000,
  /** e^(0.00007·ms): 2× за ~9,9 с, 10× за ~32,9 с, 100× за ~65,8 с. */
  growth: 0.00007,
  maxMultiplier: 100,
  minCashout: 1.01,
} as const;

export type CrashDirection = 'up';

export function crashMultiplierAt(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 1;
  return Math.floor(Math.exp(CRASH.growth * elapsedMs) * 100) / 100;
}

export function crashMsFor(multiplier: number): number {
  if (!Number.isFinite(multiplier) || multiplier <= 1) return 0;
  return Math.ceil(Math.log(multiplier) / CRASH.growth);
}

/**
 * Первые 8 hex HMAC → точка краша. Округление вниз до сотых делает точку
 * предсказуемой для проверки и не даёт «почти целым» значениям преимущества.
 */
export function crashPointFromHex(hex: string, edge = 0.05): number {
  const int = Number.parseInt(hex.slice(0, 8), 16);
  if (!Number.isFinite(int)) return 1;
  const safeEdge = Math.min(0.3, Math.max(0, Number(edge) || 0));
  const raw = (0x1_0000_0000 / (int + 1)) * (1 - safeEdge);
  return Math.min(CRASH.maxMultiplier, Math.max(1, Math.floor(raw * 100) / 100));
}

export function crashPayout(stake: number, multiplier: number): number {
  if (!(stake > 0) || !(multiplier > 1)) return 0;
  return Math.max(0, Math.round(stake * multiplier));
}

export function normalizeCrashStake(value: unknown): number | null {
  const stake = Math.round(Number(value));
  if (!Number.isFinite(stake) || stake < CRASH.minStake || stake > CRASH.maxStake) return null;
  return stake;
}
