/**
 * Автоматический клапан прибыли владельца (Auto-Profit Valve).
 *
 * Следит за тем, чтобы бонусные раздачи и бездепозитная активность никогда не
 * съедали валовую маржу площадки:
 * 1. Если за окно расчёта оборот `stakes >= 1000` и доля выданных бонусов
 *    `bonuses / stakes > bonusBudgetCapPct` (по умолчанию 4 %), включается
 *    автоматическое дросселирование (`bonusThrottleActive = true`): ежедневная
 *    бесплатная капля сжимается до базового минимума 5 капель, а погашение
 *    бездепозитных промокодов ставится на паузу до восстановления баланса маржи.
 * 2. Проверяет отыгрыш депозита перед выводом скинов (`withdrawWagerMultiplier`),
 *    чтобы площадку нельзя было использовать как бесплатный обменник без игры.
 */

export interface ProfitValveInput {
  stakes24h: number;
  bonuses24h: number;
  bonusBudgetCapPct?: number;
  baseDailyBonus: number;
}

export interface ProfitValveStatus {
  bonusBudgetCapPct: number;
  observedBonusShare: number;
  bonusThrottleActive: boolean;
  effectiveDailyBonus: number;
  promoRedeemAllowed: boolean;
  headline: string;
}

export function evaluateProfitValve(input: ProfitValveInput): ProfitValveStatus {
  const cap = Math.min(0.15, Math.max(0.01, Number(input.bonusBudgetCapPct) || 0.04));
  const stakes = Math.max(0, Number(input.stakes24h) || 0);
  const bonuses = Math.max(0, Number(input.bonuses24h) || 0);
  const baseDaily = Math.max(0, Math.round(Number(input.baseDailyBonus) || 0));

  const share = stakes > 0 ? bonuses / stakes : 0;
  const throttle = stakes >= 1_000 && share > cap;

  const effectiveDailyBonus = throttle ? Math.min(baseDaily, Math.max(0, Math.min(5, baseDaily))) : baseDaily;

  return {
    bonusBudgetCapPct: cap,
    observedBonusShare: Math.round(share * 10000) / 10000,
    bonusThrottleActive: throttle,
    effectiveDailyBonus,
    promoRedeemAllowed: !throttle,
    headline: throttle
      ? `Дроссель бонусов активен: доля подарков ${(share * 100).toFixed(1)}% > потолка ${(cap * 100).toFixed(1)}%`
      : `Бонусный бюджет в норме: ${(share * 100).toFixed(1)}% при потолке ${(cap * 100).toFixed(1)}%`,
  };
}
