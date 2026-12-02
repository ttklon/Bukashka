import type { OwnerUnitEconomics } from './round-math.ts';
import type { ProfitValveStatus } from './profit-valve.ts';

/** Пульт прибыли: один срез «сколько площадка заработала и что этому мешает». */

export interface ProfitWindow {
  stakes: number;
  payout: number;
  bonuses: number;
  deposits: number;
  net: number;
  margin: number | null;
  active: number;
}

export interface ProfitCaseRow {
  id: string;
  name: string;
  price: number;
  ev: number;
  rtp: number;
  marginPercent: number;
  topPrice: number;
  multiplier: number;
  status: 'ok' | 'low' | 'high' | 'invalid';
  source: string;
  expectedNetPer1000: number;
  /** Фактические открытия реальных игроков по этому кейсу. */
  realizedOpens?: number;
  /** Фактический возврат по кейсу (`won / spent`), если было хотя бы 10 открытий. */
  realizedRtp?: number | null;
  /** Фактический валовой результат площадки по кейсу (`spent − won`). */
  realizedNet?: number;
  /** Отклонение факта от опубликованного RTP в п.п. (`(realized − rtp) × 100`). */
  driftPp?: number | null;
}

export interface ProfitModeRow {
  mode: string;
  label: string;
  cash: boolean;
  stake: number;
  payout: number;
  net: number;
  rtp: number | null;
}

export interface ProfitProjection {
  /** Средний NET за полный день по последней неделе. */
  avgDailyNet: number;
  /** Тот же темп на 30 дней; ориентир, не обещание. */
  monthlyNet: number;
  /** Сколько капель оставляет 1 000 оборота при текущем RTP до бонусов. */
  edgePer1000: number;
  /** Оборот, после которого бонусы перестают съедать валовую маржу. */
  breakEvenTurnover: number;
  /** Сколько дней данных лёг в расчёт. */
  days: number;
}

export interface ProfitGuardReport {
  generatedAt: string;
  targetRtp: number;
  maxRtp: number;
  /** true — в окна включены тестовые профили; по умолчанию только боевые. */
  tests: boolean;
  autoFit: boolean;
  lastFitAt: string | null;
  status: {
    level: 'ok' | 'watch' | 'risk' | 'warming';
    headline: string;
    notes: string[];
  };
  today: ProfitWindow;
  week: ProfitWindow;
  projection: ProfitProjection;
  cases: ProfitCaseRow[];
  modes: ProfitModeRow[];
  /** Недельный срез или пожизненная книга, если дневной учёт ещё не накопил полный день. */
  modesScope: 'week' | 'lifetime';
  outliers: ProfitCaseRow[];
  /** Сколько кейсов опубликовано и сколько из них в целевом коридоре. */
  coverage: { published: number; ok: number; high: number; low: number };
  /** Полная юнит-экономика владельца с учётом спреда выкупа и реинвеста. */
  unitEconomics?: OwnerUnitEconomics;
  /** Автоматический клапан бонусного бюджета владельца. */
  profitValve?: ProfitValveStatus;
}
