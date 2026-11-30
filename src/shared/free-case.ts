/**
 * Кейс дня: не «подарок за вход», а возврат части маржи активному игроку.
 *
 * Условия подобраны так, чтобы кейс не создавал дыру в экономике:
 *  - подтверждённый депозит от 500 капель — отсекает пустые мультиаккаунты;
 *  - 2 000 капель оборота между выдачами — при RTP 94 % это ~120 капель GGR,
 *    а EV кейса держим около 100, поэтому выдача не уходит в минус;
 *  - не чаще одного раза в 24 часа.
 *
 * Игрок с депозитом, но без игры видит прогресс «сколько осталось до кейса»,
 * а не серую кнопку: это возвращает его к столу без обещаний дохода.
 */

export interface FreeCaseRules {
  /** Подтверждённые пополнения, капель. */
  minDeposit: number;
  /** Оборот с момента прошлой выдачи, капель. */
  minWager: number;
  /** Кулдаун в часах, не календарные сутки. */
  cooldownHours: number;
}

export interface FreeCaseInput {
  claimedAt?: string | null;
  /** Снимок `stats.spent` на момент прошлой выдачи. */
  wagerBase?: number;
  spent: number;
  depositedTotal: number;
  now?: number;
}

export interface FreeCaseProgress {
  ready: boolean;
  depositReady: boolean;
  wagerReady: boolean;
  cooldownReady: boolean;
  deposited: number;
  depositLeft: number;
  wagerSince: number;
  wagerLeft: number;
  /** 0–1, для полосы прогресса по обороту. */
  wagerProgress: number;
  nextAt: string | null;
  msLeft: number;
}

const nonNegative = (value: unknown) => Math.max(0, Math.round(Number(value) || 0));

export function freeCaseProgress(input: FreeCaseInput, rules: FreeCaseRules): FreeCaseProgress {
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  const spent = nonNegative(input.spent);
  const wagerBase = nonNegative(input.wagerBase);
  const deposited = nonNegative(input.depositedTotal);
  const wagerSince = Math.max(0, spent - wagerBase);
  const minWager = Math.max(1, nonNegative(rules.minWager));
  const minDeposit = Math.max(0, nonNegative(rules.minDeposit));
  const cooldownMs = Math.max(1, Number(rules.cooldownHours) || 24) * 3_600_000;

  const claimed = input.claimedAt ? new Date(input.claimedAt).getTime() : 0;
  const next = Number.isFinite(claimed) && claimed > 0 ? claimed + cooldownMs : 0;
  const msLeft = Math.max(0, next - now);

  const depositReady = deposited >= minDeposit;
  const wagerReady = wagerSince >= minWager;
  const cooldownReady = msLeft === 0;

  return {
    ready: depositReady && wagerReady && cooldownReady,
    depositReady,
    wagerReady,
    cooldownReady,
    deposited,
    depositLeft: Math.max(0, minDeposit - deposited),
    wagerSince,
    wagerLeft: Math.max(0, minWager - wagerSince),
    wagerProgress: Math.min(1, wagerSince / minWager),
    nextAt: next > 0 ? new Date(next).toISOString() : null,
    msLeft,
  };
}
