import type { FirstCaseGuarantee } from './types.ts';

/**
 * Первый платный кейс новичка возвращает не меньше 110 % цены. Это не подмена
 * ролла и не «дорогой скин»: выпадает тот же предмет, что и всегда, а разницу до
 * порога площадка добирает бонусом на баланс. Один раз на профиль.
 *
 * Верхняя граница защиты — 160 капель: она покрывает весь каталожный диапазон,
 * но не превращает дорогой кейс в безлимитную страховку для нового профиля.
 */
export const FIRST_CASE_GUARANTEE_PERCENT = 110;
export const FIRST_CASE_GUARANTEE_MAX = 160;

export function firstCaseFloor(casePrice: number): number {
  const price = Math.max(0, Math.round(Number(casePrice) || 0));
  return Math.round((price * FIRST_CASE_GUARANTEE_PERCENT) / 100);
}

export function firstCaseGuarantee(
  casePrice: number,
  prizePrice: number,
  used = false,
): FirstCaseGuarantee | null {
  if (used) return null;
  const floor = firstCaseFloor(casePrice);
  const prize = Math.max(0, Math.round(Number(prizePrice) || 0));
  const amount = Math.min(FIRST_CASE_GUARANTEE_MAX, Math.max(0, floor - prize));
  if (amount <= 0) return null;
  return {
    percent: FIRST_CASE_GUARANTEE_PERCENT,
    floor,
    amount,
  };
}
