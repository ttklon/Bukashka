/** Плинко: 12 рядов, 13 слотов. Маржа уже внутри таблиц, RTP ≈ 95 %. */
export const PLINKO = {
  rows: 12,
  minStake: 10,
  maxStake: 20_000,
  edge: 0.05,
} as const;

export type PlinkoRisk = 'low' | 'medium' | 'high';

export const PLINKO_RISKS: PlinkoRisk[] = ['low', 'medium', 'high'];

/**
 * Множители от края к центру. Проверены по биномиальному распределению:
 * EV ≈ 0,95 при 12 рядах и равной вероятности влево/вправо.
 */
export const PLINKO_TABLES: Record<PlinkoRisk, number[]> = {
  low: [9.6, 2.88, 1.54, 1.34, 1.06, 0.96, 0.48, 0.96, 1.06, 1.34, 1.54, 2.88, 9.6],
  medium: [24.27, 7.28, 2.73, 1.62, 1.11, 0.71, 0.4, 0.71, 1.11, 1.62, 2.73, 7.28, 24.27],
  high: [64.72, 12.94, 3.88, 1.94, 1.04, 0.52, 0.26, 0.52, 1.04, 1.94, 3.88, 12.94, 64.72],
};

const riskOf = (risk: unknown): PlinkoRisk =>
  risk === 'low' || risk === 'medium' || risk === 'high' ? risk : 'medium';

/** 12 бит из HMAC-ролла: 0 — влево, 1 — вправо. */
export function plinkoPath(rollHex: string): { path: ('left' | 'right')[]; slot: number } {
  const path: ('left' | 'right')[] = [];
  let slot = 0;
  for (let index = 0; index < PLINKO.rows; index += 1) {
    const byte = parseInt(rollHex.slice(index * 2, index * 2 + 2), 16);
    const right = (byte & 1) === 1;
    path.push(right ? 'right' : 'left');
    if (right) slot += 1;
  }
  return { path, slot };
}

export function plinkoMultiplier(risk: unknown, slot: number, edge: number = PLINKO.edge): number {
  const table = PLINKO_TABLES[riskOf(risk)];
  const index = Math.max(0, Math.min(table.length - 1, Math.round(Number(slot))));
  const margin = Number.isFinite(edge) ? Math.max(0, Math.min(0.3, edge)) : PLINKO.edge;
  const scale = (1 - margin) / (1 - PLINKO.edge);
  return Math.round(table[index] * scale * 100) / 100;
}

export function plinkoPayout(stake: number, multiplier: number): number {
  return Math.max(0, Math.round(Math.max(0, Number(stake)) * Math.max(0, Number(multiplier))));
}

export function normalizePlinkoStake(value: unknown): number | null {
  const stake = Math.round(Number(value));
  if (!Number.isFinite(stake) || stake < PLINKO.minStake || stake > PLINKO.maxStake) return null;
  return stake;
}

export function normalizePlinkoRisk(value: unknown): PlinkoRisk {
  return riskOf(value);
}
