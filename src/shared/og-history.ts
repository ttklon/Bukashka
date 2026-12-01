/**
 * История пакетных проверок OG. Один зелёный прогон ничего не говорит: важно,
 * не упал ли средний score после правок title/картинки и не висит ли проверка
 * двухдневной давности. Поэтому алерт строится по хвосту, а не по последней
 * цифре.
 */
export interface OgRun {
  id: string;
  at: string;
  scope: 'cases' | 'guides' | 'core' | 'all' | string;
  checked: number;
  average: number;
  below90: number;
  failed: number;
  worstPath: string | null;
  worstScore: number | null;
  durationMs: number;
  source: 'manual' | 'auto';
}

export interface OgAlert {
  level: 'ok' | 'info' | 'amber';
  text: string;
}

export interface OgHistorySummary {
  runs: number;
  last: OgRun | null;
  average: number;
  delta: number;
  failedRuns: number;
  staleHours: number | null;
  alert: OgAlert;
}

const HOUR = 3_600_000;

const round = (value: number) => Math.round(value * 10) / 10;

export function summariseOgHistory(history: OgRun[], now = Date.now(), staleAfterHours = 48): OgHistorySummary {
  const runs = Array.isArray(history) ? history.filter((run) => Number.isFinite(new Date(run.at).getTime())) : [];
  const last = runs.at(-1) ?? null;
  const previous = runs.at(-2) ?? null;
  const average = runs.length ? round(runs.reduce((sum, run) => sum + (Number(run.average) || 0), 0) / runs.length) : 0;
  const delta = last && previous ? round(last.average - previous.average) : 0;
  const failedRuns = runs.filter((run) => (Number(run.failed) || 0) > 0 || (Number(run.average) || 0) < 90).length;
  const staleHours = last
    ? Math.max(0, round((now - new Date(last.at).getTime()) / HOUR))
    : null;
  let alert: OgAlert;
  if (!last) {
    alert = { level: 'info', text: 'Пакетная проверка OG ещё не запускалась: превью ссылок может быть пустым.' };
  } else if (staleHours !== null && staleHours >= staleAfterHours) {
    alert = { level: 'amber', text: `OG не проверялся ${Math.round(staleHours)} ч — превью могло сломаться после правок.` };
  } else if ((Number(last.failed) || 0) > 0) {
    alert = {
      level: 'amber',
      text: `Последняя проверка: ${last.failed} страниц с замечаниями, худшая ${last.worstPath ?? '—'} (${last.worstScore ?? 0}).`,
    };
  } else if (delta <= -5) {
    alert = { level: 'amber', text: `Средний score упал на ${Math.abs(delta)} п. относительно прошлого прогона.` };
  } else {
    alert = {
      level: 'ok',
      text: `Проверено ${last.checked} страниц, средний ${last.average}, замечаний ${last.failed}.`,
    };
  }
  return { runs: runs.length, last, average, delta, failedRuns, staleHours, alert };
}
