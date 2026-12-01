/**
 * Звания по числу открытий конкретного кейса. Это витрина прогресса, а не
 * множитель шансов: звание не меняет цены, RTP и содержимое кейса.
 */
export const CASE_RANKS = [
  { opens: 0, title: 'Знакомство', short: 'старт' },
  { opens: 5, title: 'Разведчик', short: '5' },
  { opens: 25, title: 'Охотник', short: '25' },
  { opens: 100, title: 'Ветеран', short: '100' },
  { opens: 300, title: 'Легенда кейса', short: '300' },
] as const;

export interface CaseMastery {
  index: number;
  title: string;
  opens: number;
  next: { title: string; opens: number; left: number } | null;
  /** 0..1 внутри текущего звания; у последнего — 1. */
  progress: number;
}

export function caseMastery(opensRaw: number): CaseMastery {
  const opens = Math.max(0, Math.floor(Number(opensRaw) || 0));
  let index = 0;
  for (let cursor = 0; cursor < CASE_RANKS.length; cursor += 1) {
    if (opens >= CASE_RANKS[cursor]!.opens) index = cursor;
  }
  const current = CASE_RANKS[index]!;
  const next = CASE_RANKS[index + 1];
  if (!next) {
    return { index, title: current.title, opens, next: null, progress: 1 };
  }
  const span = Math.max(1, next.opens - current.opens);
  return {
    index,
    title: current.title,
    opens,
    next: { title: next.title, opens: next.opens, left: Math.max(0, next.opens - opens) },
    progress: Math.max(0, Math.min(1, (opens - current.opens) / span)),
  };
}
