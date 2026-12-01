/**
 * Часовой тренд сверок леджера. Нужен не для красивой гистограммы, а чтобы
 * отличить разовый шум от серии: алерт поднимается на 3+ грязных запусках
 * подряд. Длительность и покрытие профилей остаются рядом с расхождениями.
 */
import type { LedgerRun } from './ledger-history.ts';

export interface LedgerTrendBucket {
  /** Начало UTC-часа в ISO. */
  hour: string;
  runs: number;
  okRuns: number;
  badRuns: number;
  mismatches: number;
  uncovered: number;
  averageMs: number;
}

export interface LedgerTrend {
  hours: number;
  buckets: LedgerTrendBucket[];
  runs: number;
  badRuns: number;
  matchRate: number;
  consecutiveBad: number;
  alert: { level: 'ok' | 'warn' | 'critical'; text: string } | null;
}

const hourStart = (value: string | number): number => {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? Math.floor(time / 3_600_000) * 3_600_000 : 0;
};

export function ledgerTrend(history: LedgerRun[], now = Date.now(), hours = 24): LedgerTrend {
  const safeHours = Math.max(1, Math.min(72, Math.round(hours)));
  const currentHour = hourStart(now);
  const from = currentHour - (safeHours - 1) * 3_600_000;
  const byHour = new Map<number, LedgerRun[]>();
  for (const run of history) {
    const bucket = hourStart(run.at);
    if (bucket < from || bucket > currentHour) continue;
    const list = byHour.get(bucket) ?? [];
    list.push(run);
    byHour.set(bucket, list);
  }
  const buckets: LedgerTrendBucket[] = [];
  for (let index = 0; index < safeHours; index += 1) {
    const start = from + index * 3_600_000;
    const runs = byHour.get(start) ?? [];
    buckets.push({
      hour: new Date(start).toISOString(),
      runs: runs.length,
      okRuns: runs.filter((run) => run.ok).length,
      badRuns: runs.filter((run) => !run.ok).length,
      mismatches: runs.reduce((max, run) => Math.max(max, run.mismatchCount), 0),
      uncovered: runs.reduce((max, run) => Math.max(max, run.uncovered), 0),
      averageMs: runs.length ? Math.round(runs.reduce((sum, run) => sum + run.durationMs, 0) / runs.length) : 0,
    });
  }
  const runs = buckets.reduce((sum, bucket) => sum + bucket.runs, 0);
  const badRuns = buckets.reduce((sum, bucket) => sum + bucket.badRuns, 0);
  const matchRate = runs ? Math.round(((runs - badRuns) / runs) * 1000) / 10 : 100;
  let consecutiveBad = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].ok) break;
    consecutiveBad += 1;
  }
  const last = history.at(-1) ?? null;
  let alert: LedgerTrend['alert'] = null;
  if (consecutiveBad >= 3) {
    alert = {
      level: 'critical',
      text: `${consecutiveBad} сверки подряд с расхождениями · последняя: ${last?.mismatchCount ?? 0}`,
    };
  } else if (consecutiveBad > 0) {
    alert = {
      level: 'warn',
      text: `${consecutiveBad} ${consecutiveBad === 1 ? 'сверка' : 'сверки'} с расхождениями · ждём следующий прогон`,
    };
  } else if (runs >= 3 && badRuns / runs >= 0.5) {
    alert = {
      level: 'warn',
      text: `сейчас сходится, но ${badRuns} из ${runs} прогонов с расхождениями · проверьте коррекции`,
    };
  } else if (runs > 0) {
    alert = { level: 'ok', text: `сходится · ${runs} ${runs === 1 ? 'прогон' : runs < 5 ? 'прогона' : 'прогонов'} за ${safeHours} ч` };
  }
  return { hours: safeHours, buckets, runs, badRuns, matchRate, consecutiveBad, alert };
}
