/**
 * Внутренняя валюта. Рубли превращаются в капли 1:1, обратного обмена нет:
 * вывести можно только скины. Название и форма слова живут в одном месте,
 * чтобы счётчики, кнопки и тексты не расходились.
 */

export const CURRENCY = {
  code: 'DRP',
  name: 'капли',
  one: 'капля',
  few: 'капли',
  many: 'капель',
  short: 'кап.',
  perRub: 1,
} as const;

export const rubToDrops = (rub: number) => Math.round(rub * CURRENCY.perRub);

/** 1 капля, 2 капли, 5 капель — без «капля(и)». */
export function dropsWord(amount: number): string {
  const value = Math.abs(Math.round(amount));
  const mod10 = value % 10;
  const mod100 = value % 100;
  if (mod10 === 1 && mod100 !== 11) return CURRENCY.one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return CURRENCY.few;
  return CURRENCY.many;
}
