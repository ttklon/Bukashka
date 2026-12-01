/**
 * Чистая часть провably-fair: без node:crypto и без чтения файлов, чтобы тот же код
 * крутился в браузере на странице /fair и на сервере при открытии кейса.
 */

import type { CaseItem, Rarity, Wear } from './types.ts';

/**
 * Собственные веса площадки, не внутриигровые значения Valve. Сумма — ровно 1.
 * Порядок фиксирован: от частой полосы к самой редкой.
 */
export const TIER_WEIGHTS: { tier: Rarity; weight: number }[] = [
  { tier: 'Mil-Spec Grade', weight: 0.8 },
  { tier: 'Restricted', weight: 0.155 },
  { tier: 'Classified', weight: 0.034 },
  { tier: 'Covert', weight: 0.008 },
  { tier: 'Extraordinary', weight: 0.003 },
];

export const WEARS: Wear[] = ['Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'];

export function wearFromFloat(float: number): Wear {
  if (float < 0.07) return 'Factory New';
  if (float < 0.15) return 'Minimal Wear';
  if (float < 0.38) return 'Field-Tested';
  if (float < 0.45) return 'Well-Worn';
  return 'Battle-Scarred';
}

/** Первые 4 байта hex-строки -> целое 0..2^32-1 -> [0,1). */
export function unitFromHex(hex: string, offset = 0): number {
  const slice = hex.slice(offset * 8, offset * 8 + 8);
  return parseInt(slice, 16) / 0x1_0000_0000;
}

/** Полоса редкости по первому блоку ролла; порядок весов фиксирован. */
export function pickTier(contents: CaseItem[], rollHex: string): Rarity {
  const u = unitFromHex(rollHex, 0);
  const present = TIER_WEIGHTS.filter(({ tier }) => contents.some((item) => item.tier === tier));
  const total = present.reduce((sum, entry) => sum + entry.weight, 0) || 1;
  let cursor = 0;
  let tier = contents[0]?.tier ?? 'Mil-Spec Grade';
  for (const { tier: candidate, weight } of present) {
    cursor += weight / total;
    if (u < cursor) {
      tier = candidate;
      break;
    }
  }
  return tier;
}

/** Предмет внутри полосы выбирается вторым блоком байт; порядок contents сохраняется. */
export function pickCaseItem(contents: CaseItem[], rollHex: string): CaseItem | null {
  if (contents.length === 0) return null;
  const tier = pickTier(contents, rollHex);
  const pool = contents.filter((item) => item.tier === tier);
  if (pool.length === 0) return null;
  const index = Math.floor(unitFromHex(rollHex, 1) * pool.length) % pool.length;
  return pool[index] ?? null;
}
