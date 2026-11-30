import { hash256 } from './rng.ts';

/** Поле 5×5, мины от 1 до 24. */
export const MINES = {
  cells: 25,
  minMines: 1,
  maxMines: 24,
  minStake: 10,
  maxStake: 20_000,
  /** Маржа: RTP = 95 %, как у апгрейда. */
  edge: 0.05,
  ttlMs: 30 * 60_000,
} as const;

export type MinesStatus = 'active' | 'won' | 'lost' | 'expired';

export interface MinesGameView {
  id: string;
  stake: number;
  mineCount: number;
  picks: number[];
  multiplier: number;
  /** Сколько будет на балансе, если забрать сейчас. */
  cashout: number;
  /** Следующий множитель за ещё одну безопасную клетку. */
  nextMultiplier: number;
  status: MinesStatus;
  startedAt: string;
  finishedAt?: string;
  /** Открывается только после завершения раунда. */
  mines?: number[];
  payout?: number;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
}

export interface MinesFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  mineCount: number;
  at: string;
}

/**
 * Честный множитель: произведение (25-i)/(25-mines-i) — это 1 / P(все выборы безопасны).
 * Маржа вычитается один раз, округление до копеек вниз — в пользу площадки.
 */
export function minesMultiplier(mineCount: number, picks: number, edge: number = MINES.edge): number {
  const mines = Math.max(MINES.minMines, Math.min(MINES.maxMines, Math.round(mineCount)));
  const safePicks = Math.max(0, Math.min(MINES.cells - mines, Math.round(picks)));
  if (safePicks === 0) return 1;
  let fair = 1;
  for (let index = 0; index < safePicks; index += 1) {
    fair *= (MINES.cells - index) / (MINES.cells - mines - index);
  }
  const clampedEdge = Math.max(0, Math.min(0.5, edge));
  return Math.max(1, Math.floor(fair * (1 - clampedEdge) * 100) / 100);
}

export function minesCashout(stake: number, multiplier: number): number {
  return Math.max(0, Math.round(Math.max(0, stake) * Math.max(0, multiplier)));
}

/**
 * Раскладка мин детерминирована roll (HMAC сервера): перемешиваем 25 клеток
 * Фишером—Йетсом, каждую итерацию беря новый sha256 от предыдущего состояния.
 */
export function minesLayout(rollHex: string, mineCount: number): number[] {
  const mines = Math.max(MINES.minMines, Math.min(MINES.maxMines, Math.round(mineCount)));
  const order = Array.from({ length: MINES.cells }, (_, index) => index);
  let seed = rollHex;
  for (let index = order.length - 1; index > 0; index -= 1) {
    seed = hash256(seed);
    const unit = parseInt(seed.slice(0, 8), 16) / 0x1_0000_0000;
    const swapWith = Math.floor(unit * (index + 1));
    [order[index], order[swapWith]] = [order[swapWith], order[index]];
  }
  return order.slice(0, mines).sort((a, b) => a - b);
}

export function normalizeMinesStake(value: unknown): number | null {
  const stake = Math.round(Number(value));
  if (!Number.isFinite(stake) || stake < MINES.minStake || stake > MINES.maxStake) return null;
  return stake;
}

export function normalizeMinesCount(value: unknown): number | null {
  const count = Math.round(Number(value));
  if (!Number.isFinite(count) || count < MINES.minMines || count > MINES.maxMines) return null;
  return count;
}
