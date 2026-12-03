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

/**
 * Ступенчатая лестница депозитного буста по чеку пополнения (модель `GGDrop` / `Skin.Club`, P44).
 *
 * При активном депозитном промокоде или купоне Барабана крупный чек автоматически
 * получает повышенный процент (но строго в пределах безопасного потолка маржи `25%`
 * и рублёвого капа `maxBonusRub`), мотивируя игрока поднять чек с 500 ₽ до 1 000–3 000 ₽:
 * - `100..999 ₽`   -> базовый `%` купона
 * - `1 000..2 999 ₽` -> `+3%` к купону (ступень «Про»)
 * - `>= 3 000 ₽`   -> `+5%` к купону + бесплатный спин Барабана (ступень «Хайролл»)
 */
export const MAX_TIERED_DEPOSIT_PERCENT = 25;

export interface TieredDepositBonusQuote {
  basePercent: number;
  tierBoostPercent: number;
  effectivePercent: number;
  bonusRub: number;
  grantsFreeDrumSpin: boolean;
  tierName: 'base' | 'pro_1000' | 'highroll_3000';
  nextTierThresholdRub: number | null;
  nextTierExtraPercent: number;
}

export function computeTieredDepositBonus(
  amountRub: number,
  basePercent: number,
  maxBonusRub = 2_500,
): TieredDepositBonusQuote {
  const amount = Math.max(0, Math.round(Number(amountRub) || 0));
  const base = Math.max(0, Math.min(50, Math.round(Number(basePercent) || 0)));
  if (base <= 0 || amount <= 0) {
    return {
      basePercent: 0,
      tierBoostPercent: 0,
      effectivePercent: 0,
      bonusRub: 0,
      grantsFreeDrumSpin: false,
      tierName: 'base',
      nextTierThresholdRub: amount < 1_000 ? 1_000 : amount < 3_000 ? 3_000 : null,
      nextTierExtraPercent: amount < 1_000 ? 3 : amount < 3_000 ? 5 : 0,
    };
  }

  let rawBoost = 0;
  let tierName: TieredDepositBonusQuote['tierName'] = 'base';
  let grantsFreeDrumSpin = false;
  let nextTierThresholdRub: number | null = 1_000;
  let nextTierExtraPercent = 3;

  if (amount >= 3_000) {
    rawBoost = 5;
    tierName = 'highroll_3000';
    grantsFreeDrumSpin = true;
    nextTierThresholdRub = null;
    nextTierExtraPercent = 0;
  } else if (amount >= 1_000) {
    rawBoost = 3;
    tierName = 'pro_1000';
    nextTierThresholdRub = 3_000;
    nextTierExtraPercent = 5;
  }

  const effectivePercent = Math.max(base, Math.min(MAX_TIERED_DEPOSIT_PERCENT, base + rawBoost));
  const tierBoostPercent = Math.max(0, effectivePercent - base);
  const cap = Math.max(100, Math.round(Number(maxBonusRub) || 2_500));
  const bonusRub = Math.min(cap, Math.round((amount * effectivePercent) / 100));

  return {
    basePercent: base,
    tierBoostPercent,
    effectivePercent,
    bonusRub,
    grantsFreeDrumSpin,
    tierName,
    nextTierThresholdRub,
    nextTierExtraPercent,
  };
}

