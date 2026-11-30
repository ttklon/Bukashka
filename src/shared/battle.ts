/**
 * Раскладка баттла по шагам.
 *
 * Сервер фиксирует `finishedAt` и шаг раскрытия, поэтому все клиенты (и
 * перезагрузка страницы) видят один и тот же порядок: сначала первый игрок,
 * через `stepMs` — второй и так далее. Чистая функция без таймеров, чтобы её
 * можно было покрыть тестами.
 */
export interface BattleReveal {
  /** Сколько мест уже раскрыто (0…total). */
  revealed: number;
  /** Всего участников. */
  total: number;
  /** Индекс места, которое раскрывается сейчас, либо null. */
  current: number | null;
  /** Все скины на столе. */
  done: boolean;
  /** Сколько прошло с финала, мс (может быть отрицательным). */
  elapsedMs: number;
}

export function battleReveal(
  finishedAt: string | null,
  playerCount: number,
  stepMs: number,
  now: number,
): BattleReveal {
  const total = Math.max(0, Math.trunc(playerCount));
  if (!finishedAt || total === 0) {
    return { revealed: 0, total, current: null, done: false, elapsedMs: 0 };
  }
  const start = new Date(finishedAt).getTime();
  const step = Math.max(0, stepMs);
  const elapsedMs = Number.isFinite(start) ? now - start : 0;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return { revealed: 0, total, current: null, done: false, elapsedMs: 0 };
  }
  // Шаг 0 — без анимации: всё раскрыто сразу.
  if (step === 0) {
    return { revealed: total, total, current: null, done: true, elapsedMs };
  }
  const revealed = Math.min(total, Math.floor(elapsedMs / step) + 1);
  const done = revealed >= total;
  return { revealed, total, current: done ? null : revealed, done, elapsedMs };
}

/** Сколько миллисекунд осталось до полного раскрытия баттла. */
export function battleRevealLeft(finishedAt: string | null, playerCount: number, stepMs: number, now: number): number {
  const state = battleReveal(finishedAt, playerCount, stepMs, now);
  if (state.done) return 0;
  const start = finishedAt ? new Date(finishedAt).getTime() : NaN;
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, start + state.total * Math.max(0, stepMs) - now);
}
