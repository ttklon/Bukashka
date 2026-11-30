/**
 * Перевод рублей во валюту криптосчёта. Курс задаёт владелец: провайдер
 * (Crypto Pay) принимает сумму в USDT, а витрина и леджер живут в рублях.
 * Округляем до 6 знаков — этого достаточно для USDT и не создаёт «пыль».
 */
export function rubToCrypto(amountRub: number, rubPerUnit: number): number {
  if (!Number.isFinite(amountRub) || amountRub <= 0) return 0;
  if (!Number.isFinite(rubPerUnit) || rubPerUnit <= 0) return 0;
  return Math.round((amountRub / rubPerUnit) * 1_000_000) / 1_000_000;
}

export function cryptoToRub(amountCrypto: number, rubPerUnit: number): number {
  if (!Number.isFinite(amountCrypto) || amountCrypto <= 0) return 0;
  if (!Number.isFinite(rubPerUnit) || rubPerUnit <= 0) return 0;
  return Math.round(amountCrypto * rubPerUnit);
}

/** Допуск сверки суммы счёта: провайдер может прислать 11.111111 вместо 11.1111109. */
export function sameCryptoAmount(a: number, b: number): boolean {
  return Math.abs(a - b) <= 0.000001;
}
