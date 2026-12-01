import type { CaseItem } from './types.ts';

/**
 * Демо-прокрутка для кейса: считает те же вероятности, что и сервер, но
 * ничего не списывает. Нужна, чтобы игрок увидел механику до оплаты, а не
 * читал про неё в FAQ.
 */
export function drawCaseItem(contents: CaseItem[], random: () => number = Math.random): CaseItem | null {
  const total = contents.reduce((sum, entry) => sum + Math.max(0, entry.chance), 0);
  if (total <= 0) return null;
  let point = Math.min(0.999999999, Math.max(0, random())) * total;
  for (const entry of contents) {
    point -= Math.max(0, entry.chance);
    if (point < 0) return entry;
  }
  return contents[contents.length - 1] ?? null;
}

/** Возвращает ленту фиксированной длины с победителем ближе к правому краю. */
export function buildDemoReel(
  contents: CaseItem[],
  winner: CaseItem,
  length = 80,
  random: () => number = Math.random,
): { reel: CaseItem[]; winIndex: number } {
  const size = Math.max(12, Math.round(length));
  const winIndex = Math.max(6, Math.min(size - 4, Math.floor(size * 0.62)));
  const reel = Array.from({ length: size }, () => drawCaseItem(contents, random) ?? winner);
  reel[winIndex] = winner;
  return { reel, winIndex };
}
