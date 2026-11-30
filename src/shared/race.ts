/**
 * Недельная гонка оборота — автоматическая акция удержания.
 *
 * Призовой фонд считается от фактической маржи недели (GGR), а не из воздуха:
 * площадка сначала заработала, потом отдала долю самым активным. Настройки
 * хранятся отдельно от экономики кейсов, чтобы акцию можно было выключить одной
 * галочкой, не трогая RTP.
 */

export interface RaceConfig {
  version: 1;
  enabled: boolean;
  /** Доля недельного GGR в призовой фонд, проценты. 0 — фонд не формируется. */
  poolPercent: number;
  /** Потолок фонда, капель: защита от аномального дня. */
  maxPool: number;
  /** Минимальный фонд: ниже него не платим, чтобы не дробить копейки. */
  minPool: number;
  /** Доли мест; сумма не обязана быть ровно 1 — остаток уходит первому месту. */
  prizes: number[];
  updatedAt: string | null;
  updatedBy: string | null;
}

export const DEFAULT_RACE: RaceConfig = {
  version: 1,
  enabled: true,
  poolPercent: 10,
  maxPool: 50_000,
  minPool: 50,
  prizes: [0.5, 0.3, 0.2],
  updatedAt: null,
  updatedBy: null,
};

const clamp = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function normalizeRaceConfig(raw: unknown, fallback: RaceConfig = DEFAULT_RACE): RaceConfig {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const enabled = typeof source.enabled === 'boolean' ? source.enabled : fallback.enabled;
  const poolPercent = clamp(Number(source.poolPercent), 0, 20, fallback.poolPercent);
  const maxPool = Math.round(clamp(Number(source.maxPool), 0, 1_000_000, fallback.maxPool));
  const minPool = Math.round(clamp(Number(source.minPool), 0, maxPool, fallback.minPool));
  const rawPrizes = Array.isArray(source.prizes) ? source.prizes : fallback.prizes;
  const prizes = rawPrizes
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .slice(0, 10);
  const total = prizes.reduce((sum, value) => sum + value, 0);
  const normalizedPrizes = prizes.length && total > 0 ? prizes.map((value) => value / total) : fallback.prizes;
  return {
    version: 1,
    enabled,
    poolPercent,
    maxPool,
    minPool,
    prizes: normalizedPrizes,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : fallback.updatedAt,
    updatedBy: typeof source.updatedBy === 'string' ? source.updatedBy : fallback.updatedBy,
  };
}

/** Фонд = доля положительного GGR, но не выше потолка и не ниже минимума. */
export function racePool(ggr: number, config: RaceConfig): number {
  if (!config.enabled) return 0;
  const raw = Math.floor((Math.max(0, ggr) * config.poolPercent) / 100);
  const capped = Math.min(raw, config.maxPool);
  return capped >= config.minPool ? capped : 0;
}

/** Делим фонд по долям; остаток от округления отдаём первому месту. */
export function splitPrize(pool: number, places: number, sharesRaw: number[] = DEFAULT_PRIZE_SHARES): number[] {
  if (pool <= 0 || places <= 0) return [];
  const source = sharesRaw.filter((value) => Number.isFinite(value) && value > 0).slice(0, places);
  const shares = source.length ? source : DEFAULT_PRIZE_SHARES.slice(0, places);
  const total = shares.reduce((sum, value) => sum + value, 0) || 1;
  const amounts = shares.map((share) => Math.floor((pool * share) / total));
  const rest = pool - amounts.reduce((sum, value) => sum + value, 0);
  if (amounts.length) amounts[0] += rest;
  return amounts;
}

const DEFAULT_PRIZE_SHARES = [0.5, 0.3, 0.2];

/** Начало ISO-недели (понедельник 00:00 UTC) для момента времени. */
export function isoWeekStart(now: Date = new Date()): Date {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - (day - 1));
  return date;
}

/** Окно прошлой ISO-недели: ключ, начало и конец (не включая). */
export function previousWeekWindow(now: Date = new Date()): { key: string; start: Date; end: Date } {
  const start = isoWeekStart(now);
  start.setUTCDate(start.getUTCDate() - 7);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 7);
  return { key: isoWeekKey(start), start, end };
}

/** Локальная копия, чтобы не тянуть rewards.ts в клиентский бандл лишний раз. */
export function isoWeekKey(now: Date = new Date()): string {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export interface RacePlace {
  place: number;
  userId: string;
  name: string;
  wagered: number;
  prize: number;
}

export interface RaceResult {
  week: string;
  settledAt: string;
  ggr: number;
  pool: number;
  places: RacePlace[];
}
