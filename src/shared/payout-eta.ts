/**
 * Фактический срок вывода по последним завершённым заявкам. Владелец не должен
 * вручную переписывать «48 часов», если поддержка уже отправляет за 6. Медиана
 * устойчива к одному застрявшему офферу, p90 показывает хвост, а решение
 * «показывать факт» принимается только на достаточной выборке.
 */
export type PayoutEtaMode = 'rule' | 'auto' | 'observed';

export interface PayoutSample {
  status?: string;
  createdAt: string;
  updatedAt?: string;
  doneAt?: string;
}

export interface PayoutEtaStats {
  /** Сколько завершённых заявок попало в расчёт. */
  sample: number;
  medianHours: number | null;
  p90Hours: number | null;
  maxHours: number | null;
  /** Что реально показываем игроку: правило или факт. */
  effectiveHours: number;
  configuredHours: number;
  source: 'rule' | 'observed';
  mode: PayoutEtaMode;
  /** Сколько выдач медленнее правила (хвост, а не среднее). */
  breaches: number;
  breachRate: number;
  lastAt: string | null;
}

const HOUR = 3_600_000;
const MAX_CYCLE_HOURS = 24 * 30;

const round = (value: number, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const percentile = (sorted: number[], ratio: number): number | null => {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
  return sorted[index];
};

const median = (sorted: number[]): number | null => {
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * `auto` включает факт только после 10 выдач: на трёх заявках медиана — это
 * случайность, а не срок. `rule` — принудительно правило, `observed` — факт
 * уже с трёх заявок (полезно на стенде).
 */
export function payoutEtaStats(
  requests: PayoutSample[],
  options: { configuredHours: number; mode?: PayoutEtaMode; now?: number } = { configuredHours: 48 },
): PayoutEtaStats {
  const configuredHours = Number.isFinite(options.configuredHours)
    ? Math.max(0, Number(options.configuredHours))
    : 0;
  const mode: PayoutEtaMode = options.mode === 'observed' || options.mode === 'rule' ? options.mode : 'auto';
  const cycles: number[] = [];
  let lastAt: string | null = null;
  const now = options.now ?? Date.now();
  for (const request of requests) {
    if (request.status !== 'done') continue;
    const created = new Date(request.createdAt).getTime();
    const finished = new Date(request.doneAt ?? request.updatedAt ?? '').getTime();
    if (!Number.isFinite(created) || !Number.isFinite(finished)) continue;
    if (created > now || finished < created) continue;
    const hours = (finished - created) / HOUR;
    if (hours <= 0 || hours > MAX_CYCLE_HOURS) continue;
    cycles.push(hours);
    if (!lastAt || finished > new Date(lastAt).getTime()) lastAt = new Date(finished).toISOString();
  }
  cycles.sort((a, b) => a - b);
  const sample = cycles.length;
  const medianHours = median(cycles);
  const p90Hours = percentile(cycles, 0.9);
  const maxHours = cycles.at(-1) ?? null;
  const enough = mode === 'observed' ? sample >= 3 : sample >= 10;
  const observed =
    configuredHours > 0 && mode !== 'rule' && enough && medianHours !== null && medianHours >= 1 && medianHours <= 14 * 24;
  const effectiveHours = observed
    ? Math.max(1, Math.round(medianHours! * 2) / 2)
    : configuredHours;
  const breaches = configuredHours > 0 ? cycles.filter((hours) => hours > configuredHours + 0.5).length : 0;
  return {
    sample,
    medianHours: medianHours === null ? null : round(medianHours),
    p90Hours: p90Hours === null ? null : round(p90Hours),
    maxHours: maxHours === null ? null : round(maxHours),
    effectiveHours,
    configuredHours,
    source: observed ? 'observed' : 'rule',
    mode,
    breaches,
    breachRate: sample ? round((breaches / sample) * 100, 1) : 0,
    lastAt,
  };
}
