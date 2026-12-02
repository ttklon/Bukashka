/**
 * Промокоды: формат и сроки проверяются в одном месте — на сервере при создании и при погашении,
 * а тесты бьют именно по этим функциям.
 */

export const PROMO_MIN_AMOUNT = 1;
export const PROMO_MAX_AMOUNT = 100_000;

/** Приводим ввод к канону: без пробелов и дефисов, верхний регистр. */
export function normalizePromoCode(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\s\-_]/g, '')
    .toUpperCase()
    .slice(0, 24);
}

export function promoCodeValid(code: string): boolean {
  return /^[A-Z0-9]{4,24}$/.test(code);
}

export function promoCodesEqual(a: string, b: string): boolean {
  return normalizePromoCode(a) === normalizePromoCode(b);
}

export type PromoCheck =
  | { ok: true }
  | { ok: false; reason: 'unknown' | 'inactive' | 'expired' | 'exhausted' | 'used' };

export function checkPromo(input: {
  code: string;
  kind?: 'balance' | 'deposit_percent';
  amount: number;
  percent?: number;
  maxUses: number;
  uses: number;
  active: boolean;
  expiresAt: string | null;
  usedCodes: string[];
  now?: number;
}): PromoCheck {
  const code = normalizePromoCode(input.code);
  if (input.usedCodes.some((used) => promoCodesEqual(used, code))) return { ok: false, reason: 'used' };
  if (!input.active) return { ok: false, reason: 'inactive' };
  if (input.expiresAt && new Date(input.expiresAt).getTime() <= (input.now ?? Date.now())) {
    return { ok: false, reason: 'expired' };
  }
  if (input.uses >= input.maxUses) return { ok: false, reason: 'exhausted' };
  if (!promoCodeValid(code)) return { ok: false, reason: 'unknown' };
  if (input.kind === 'deposit_percent') {
    const pct = Number(input.percent ?? input.amount);
    if (!Number.isFinite(pct) || pct < 1 || pct > 100) return { ok: false, reason: 'unknown' };
    return { ok: true };
  }
  if (input.amount < PROMO_MIN_AMOUNT || input.amount > PROMO_MAX_AMOUNT) {
    return { ok: false, reason: 'unknown' };
  }
  return { ok: true };
}
