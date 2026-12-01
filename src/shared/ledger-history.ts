/**
 * История сверок леджера. Сам reconcile живёт в store; здесь — чистая логика,
 * чтобы можно было проверить тренд и «сколько уже сходится» без базы.
 */
import { csvText } from './csv.ts';

export interface LedgerRun {
  at: string;
  ok: boolean;
  users: number;
  ledgerUsers: number;
  mismatchCount: number;
  /** unmatched — профили без строк леджера (нужен backfill), не путать с расхождением. */
  uncovered: number;
  source: 'auto' | 'manual' | 'startup';
  durationMs: number;
}

export interface LedgerRunInput extends Omit<LedgerRun, 'at' | 'uncovered'> {
  at?: string;
  uncovered?: number;
}

export const LEDGER_HISTORY_LIMIT = 72;

export function appendLedgerRun(history: LedgerRun[], input: LedgerRunInput): LedgerRun[] {
  const run: LedgerRun = {
    at: input.at ?? new Date().toISOString(),
    ok: input.ok,
    users: Math.max(0, Math.round(input.users)),
    ledgerUsers: Math.max(0, Math.round(input.ledgerUsers)),
    mismatchCount: Math.max(0, Math.round(input.mismatchCount)),
    uncovered: Math.max(0, Math.round(input.uncovered ?? input.users - input.ledgerUsers)),
    source: input.source,
    durationMs: Math.max(0, Math.round(input.durationMs)),
  };
  return [...history, run].slice(-LEDGER_HISTORY_LIMIT);
}

export function summariseLedgerRuns(history: LedgerRun[], now = Date.now()): {
  total: number;
  last: LedgerRun | null;
  previous: LedgerRun | null;
  /** Сколько последних запусков подряд сходятся. */
  stableSince: number;
  /** Сколько часов подряд есть расхождения (0 — последний чистый). */
  dirtyHours: number;
  openMismatches: number;
  newMismatches: number;
  averageMs: number;
  status: 'empty' | 'ok' | 'degraded' | 'critical';
  label: string;
} {
  const total = history.length;
  const last = history.at(-1) ?? null;
  const previous = history.at(-2) ?? null;
  let stableSince = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (!history[index].ok) break;
    stableSince += 1;
  }
  let dirtyHours = 0;
  if (last && !last.ok) {
    for (let index = history.length - 1; index >= 0; index -= 1) {
      const run = history[index];
      if (run.ok) break;
      dirtyHours = Math.max(0, (now - new Date(run.at).getTime()) / 3_600_000);
    }
  }
  const openMismatches = last?.mismatchCount ?? 0;
  const newMismatches =
    last && previous ? Math.max(0, last.mismatchCount - previous.mismatchCount) : (last?.mismatchCount ?? 0);
  const averageMs = total
    ? Math.round(history.reduce((sum, run) => sum + run.durationMs, 0) / total)
    : 0;
  const status: 'empty' | 'ok' | 'degraded' | 'critical' =
    !last ? 'empty' : last.ok ? 'ok' : openMismatches >= 3 ? 'critical' : 'degraded';
  const label =
    status === 'empty'
      ? 'сверок ещё не было'
      : status === 'ok'
        ? `сходится · ${stableSince} провер${stableSince === 1 ? 'ка' : stableSince < 5 ? 'ки' : 'ок'} подряд`
        : `${openMismatches} ${openMismatches === 1 ? 'расхождение' : openMismatches < 5 ? 'расхождения' : 'расхождений'}`;
  return { total, last, previous, stableSince, dirtyHours: Math.round(dirtyHours * 10) / 10, openMismatches, newMismatches, averageMs, status, label };
}

/**
 * Запись для CSV: тот же модуль экранирования, что у остальных выгрузок.
 * `;` и BOM — чтобы Excel в русской локали не собирал колонки в одну.
 */
export function ledgerRunsCsv(history: LedgerRun[]): string {
  return csvText([
    ['at', 'ok', 'users', 'ledger_users', 'uncovered', 'mismatches', 'source', 'duration_ms'],
    ...history.map((run) => [
      run.at,
      run.ok ? 'yes' : 'no',
      run.users,
      run.ledgerUsers,
      run.uncovered,
      run.mismatchCount,
      run.source,
      run.durationMs,
    ]),
  ]);
}
