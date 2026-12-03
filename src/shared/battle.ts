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

/* ─────────────────── Боевые режимы Кейс-Баттлов 2.0 (P44) ─────────────────── */

import { projectTicketRanges } from './round-math.ts';

export type BattleRuleMode = 'high' | 'crazy' | 'terminal' | 'jackpot';

export const BATTLE_RULE_META: Record<
  BattleRuleMode,
  { label: string; short: string; badge: string; hint: string }
> = {
  high: {
    label: 'Классика',
    short: 'Больше — берёт всё',
    badge: 'КЛАССИКА',
    hint: 'Побеждает участник (или пара 2v2) с максимальной суммой выбитых скинов.',
  },
  crazy: {
    label: 'Крейзи',
    short: 'Меньше — берёт всё',
    badge: 'КРЕЙЗИ',
    hint: 'Инверсия: самый дешёвый суммарный улов забирает весь банк дорогих скинов со стола.',
  },
  terminal: {
    label: 'Терминал',
    short: 'Решает финальный кейс',
    badge: 'ТЕРМИНАЛ',
    hint: 'Все раунды копят общий банк, но победителя всего стола определяет строго ПОСЛЕДНИЙ кейс серии.',
  },
  jackpot: {
    label: 'Джекпот',
    short: 'Билеты по весу улова',
    badge: 'ДЖЕКПОТ',
    hint: 'Шанс забрать весь банк пропорционален стоимости выбитых скинов (шкала 1–100 000 Provably Fair).',
  },
};

export function normalizeBattleRule(raw: unknown): BattleRuleMode {
  if (raw === 'crazy' || raw === 'terminal' || raw === 'jackpot') return raw;
  return 'high';
}

export interface BattleEntryForResolution {
  value: number;
  lastRoundValue: number;
  roll: string;
}

export interface BattleJackpotShare {
  index: number;
  chance: number;
  ticketFrom: number;
  ticketTo: number;
}

export interface BattleResolutionResult {
  winnerIndex: number;
  winningTeam: 0 | 1 | null;
  jackpotDraw?: {
    winningTicket: number;
    unit: number;
    shares: BattleJackpotShare[];
  };
}

/**
 * Детерминированное определение победителя Кейс-Баттла (одиночного 2/3/4 или командного 2v2)
 * для всех 4 режимов (`high`, `crazy`, `terminal`, `jackpot`).
 */
export function resolveBattleOutcome(options: {
  rule: BattleRuleMode;
  teamMode?: boolean;
  entries: BattleEntryForResolution[];
  /** Детерминированное число `[0, 1)` из HMAC(seed, `${battleId}:jackpot`) для режима Джекпот. */
  jackpotUnit?: number;
}): BattleResolutionResult {
  const { rule, teamMode = false, entries } = options;
  const unit = Number.isFinite(options.jackpotUnit)
    ? Math.min(0.9999999, Math.max(0, Number(options.jackpotUnit)))
    : 0;

  if (teamMode && entries.length === 4) {
    const teamTotals =
      rule === 'terminal'
        ? [
            (entries[0]?.lastRoundValue ?? 0) + (entries[1]?.lastRoundValue ?? 0),
            (entries[2]?.lastRoundValue ?? 0) + (entries[3]?.lastRoundValue ?? 0),
          ]
        : [
            (entries[0]?.value ?? 0) + (entries[1]?.value ?? 0),
            (entries[2]?.value ?? 0) + (entries[3]?.value ?? 0),
          ];

    if (rule === 'jackpot') {
      const w0 = Math.max(1, teamTotals[0]!);
      const w1 = Math.max(1, teamTotals[1]!);
      const sum = w0 + w1;
      const probs = [w0 / sum, w1 / sum];
      const spans = projectTicketRanges(probs);
      const winningTicket = Math.min(100_000, Math.max(1, Math.floor(unit * 100_000) + 1));
      const winTeam: 0 | 1 =
        spans[1] && winningTicket >= spans[1].ticketFrom && winningTicket <= spans[1].ticketTo ? 1 : 0;
      return {
        winnerIndex: winTeam === 0 ? 0 : 2,
        winningTeam: winTeam,
        jackpotDraw: {
          winningTicket,
          unit: Math.round(unit * 1_000_000) / 1_000_000,
          shares: spans.map((sp, idx) => ({
            index: idx,
            chance: Math.round(probs[idx]! * 10_000) / 10_000,
            ticketFrom: sp.ticketFrom,
            ticketTo: sp.ticketTo,
          })),
        },
      };
    }

    let winTeam: 0 | 1 = 0;
    if (rule === 'crazy') {
      winTeam =
        teamTotals[0]! < teamTotals[1]!
          ? 0
          : teamTotals[1]! < teamTotals[0]!
            ? 1
            : String(entries[0]?.roll ?? '') > String(entries[2]?.roll ?? '')
              ? 0
              : 1;
    } else {
      winTeam =
        teamTotals[0]! > teamTotals[1]!
          ? 0
          : teamTotals[1]! > teamTotals[0]!
            ? 1
            : String(entries[0]?.roll ?? '') > String(entries[2]?.roll ?? '')
              ? 0
              : 1;
    }
    return { winnerIndex: winTeam === 0 ? 0 : 2, winningTeam: winTeam };
  }

  if (entries.length === 0) {
    return { winnerIndex: 0, winningTeam: null };
  }

  if (rule === 'jackpot') {
    const weights = entries.map((e) => Math.max(1, e.value));
    const totalW = weights.reduce((s, v) => s + v, 0) || 1;
    const probs = weights.map((w) => w / totalW);
    const spans = projectTicketRanges(probs);
    const winningTicket = Math.min(100_000, Math.max(1, Math.floor(unit * 100_000) + 1));
    let winnerIndex = 0;
    for (let i = 0; i < spans.length; i += 1) {
      if (winningTicket >= spans[i]!.ticketFrom && winningTicket <= spans[i]!.ticketTo) {
        winnerIndex = i;
        break;
      }
    }
    return {
      winnerIndex,
      winningTeam: null,
      jackpotDraw: {
        winningTicket,
        unit: Math.round(unit * 1_000_000) / 1_000_000,
        shares: spans.map((sp, idx) => ({
          index: idx,
          chance: Math.round(probs[idx]! * 10_000) / 10_000,
          ticketFrom: sp.ticketFrom,
          ticketTo: sp.ticketTo,
        })),
      },
    };
  }

  const ranked = entries.map((entry, index) => ({
    index,
    metric: rule === 'terminal' ? entry.lastRoundValue : entry.value,
    roll: String(entry.roll ?? ''),
  }));

  ranked.sort((a, b) =>
    rule === 'crazy'
      ? a.metric - b.metric || (a.roll < b.roll ? 1 : -1)
      : b.metric - a.metric || (a.roll < b.roll ? 1 : -1),
  );

  return {
    winnerIndex: ranked[0]?.index ?? 0,
    winningTeam: null,
  };
}

