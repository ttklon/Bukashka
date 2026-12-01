/** Доверительный интервал Уилсона для доли: честная оценка на малой выборке. */
export interface WilsonInterval {
  low: number;
  high: number;
  margin: number;
}

export function wilsonInterval(successes: number, total: number, z = 1.96): WilsonInterval {
  const n = Math.max(0, Math.round(total));
  const hits = Math.max(0, Math.min(n, Math.round(successes)));
  if (!n) return { low: 0, high: 100, margin: 100 };
  const p = hits / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denominator;
  const spread = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator;
  const low = Math.max(0, center - spread) * 100;
  const high = Math.min(1, center + spread) * 100;
  return {
    low: Math.round(low * 10) / 10,
    high: Math.round(high * 10) / 10,
    margin: Math.round(((high - low) / 2) * 10) / 10,
  };
}
