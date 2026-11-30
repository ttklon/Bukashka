/** Кости: один бросок 0–99.99, шанс и направление выбирает игрок. RTP ≈ 95 %. */
export const DICE = {
  minStake: 10,
  maxStake: 20_000,
  minChance: 2,
  maxChance: 95,
  edge: 0.05,
} as const;

export type DiceDirection = 'under' | 'over';

export const DICE_DIRECTIONS: DiceDirection[] = ['under', 'over'];

export function normalizeDiceChance(value: unknown): number | null {
  const chance = Math.round(Number(value));
  if (!Number.isFinite(chance) || chance < DICE.minChance || chance > DICE.maxChance) return null;
  return chance;
}

export function normalizeDiceDirection(value: unknown): DiceDirection {
  return value === 'over' ? 'over' : 'under';
}

/** Множитель при честном шансе и марже 5 %. Округляем до 4 знаков, выплату — до капли. */
export function diceMultiplier(chance: number, edge: number = DICE.edge): number {
  const normalized = Math.max(DICE.minChance, Math.min(DICE.maxChance, Math.round(Number(chance))));
  return Math.round(((1 - edge) / (normalized / 100)) * 10_000) / 10_000;
}

export function dicePayout(stake: number, chance: number, edge: number = DICE.edge): number {
  return Math.max(0, Math.round(Math.max(0, Number(stake)) * diceMultiplier(chance, edge)));
}

/** Граница выигрыша: для under — chance, для over — 100 − chance. */
export function diceThreshold(direction: unknown, chance: number): number {
  const normalized = Math.round(Number(chance));
  return normalizeDiceDirection(direction) === 'under' ? normalized : 100 - normalized;
}

export function diceRoll(rollHex: string): number {
  const unit = parseInt(rollHex.slice(0, 8), 16) / 0x1_0000_0000;
  return Math.min(99.99, Math.round(unit * 10_000) / 100);
}

export function diceWin(direction: unknown, chance: number, roll: number): boolean {
  return normalizeDiceDirection(direction) === 'under' ? roll < chance : roll >= 100 - chance;
}
