/**
 * VIP-клуб: статус считается от суммы подтверждённых пополнений, а не от оборота.
 *
 * Смысл для владельца: статус нельзя «накрутить» игрой на бонусные капли, он
 * растёт только от реальных депозитов. Игроку статус даёт небольшую прибавку к
 * рейкбеку и капле дня — это дешевле, чем скидка на кейсы, и не ломает RTP.
 *
 * Все денежные прибавки масштабируются одним коэффициентом `vipBoost` из
 * админки: 0 — программа фактически выключена, 1 — базовые значения, 2 — усиление.
 */

export interface VipTier {
  id: 'starter' | 'bronze' | 'silver' | 'gold' | 'platinum';
  name: string;
  /** Порог подтверждённых пополнений, капель. */
  minDeposit: number;
  /** Прибавка к недельному рейкбеку в процентных пунктах при boost = 1. */
  rakebackBonus: number;
  /** Множитель ежедневной капли при boost = 1. */
  dailyMultiplier: number;
  color: string;
  perks: string[];
}

export const VIP_TIERS: VipTier[] = [
  {
    id: 'starter',
    name: 'Старт',
    minDeposit: 0,
    rakebackBonus: 0,
    dailyMultiplier: 1,
    color: '#8e8b83',
    perks: ['Еженедельный рейкбек со ставок', 'Ежедневный спин Барабана Бонусов', 'Доступ к Операции АРЕНА'],
  },
  {
    id: 'bronze',
    name: 'Бронза',
    minDeposit: 1_000,
    rakebackBonus: 0.1,
    dailyMultiplier: 1.05,
    color: '#c98b5a',
    perks: ['+0,1 п.п. к рейкбеку', 'Ежедневный бонус ×1,05', 'Бейдж в профиле'],
  },
  {
    id: 'silver',
    name: 'Серебро',
    minDeposit: 5_000,
    rakebackBonus: 0.25,
    dailyMultiplier: 1.1,
    color: '#b9c6d6',
    perks: ['+0,25 п.п. к рейкбеку', 'Ежедневный бонус ×1,1', 'Приоритет в очереди вывода'],
  },
  {
    id: 'gold',
    name: 'Золото',
    minDeposit: 20_000,
    rakebackBonus: 0.5,
    dailyMultiplier: 1.25,
    color: '#f2c14e',
    perks: ['+0,5 п.п. к рейкбеку', 'Ежедневный бонус ×1,25', 'Повышенный приоритет вывода'],
  },
  {
    id: 'platinum',
    name: 'Платина',
    minDeposit: 50_000,
    rakebackBonus: 1,
    dailyMultiplier: 1.5,
    color: '#ff3d6e',
    perks: ['+1 п.п. к рейкбеку', 'Ежедневный бонус ×1,5', 'Первый приоритет вывода'],
  },
];

export const VIP_BOOST_DEFAULT = 1;

const clampBoost = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return VIP_BOOST_DEFAULT;
  return Math.min(2, Math.max(0, Math.round(numeric * 100) / 100));
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Прибавки с учётом коэффициента владельца. */
export function vipTierView(tier: VipTier, boost: number = VIP_BOOST_DEFAULT): VipTier {
  const scale = clampBoost(boost);
  return {
    ...tier,
    rakebackBonus: round2(tier.rakebackBonus * scale),
    dailyMultiplier: round2(1 + (tier.dailyMultiplier - 1) * scale),
  };
}

export function vipTiers(boost: number = VIP_BOOST_DEFAULT): VipTier[] {
  return VIP_TIERS.map((tier) => vipTierView(tier, boost));
}

export function vipTierFor(depositedTotal: number, boost: number = VIP_BOOST_DEFAULT): VipTier {
  const total = Math.max(0, Number(depositedTotal) || 0);
  let current = VIP_TIERS[0];
  for (const tier of VIP_TIERS) {
    if (total >= tier.minDeposit) current = tier;
  }
  return vipTierView(current, boost);
}

export interface VipView {
  tier: VipTier;
  next: VipTier | null;
  depositedTotal: number;
  /** Сколько капель осталось до следующего статуса; 0 на максимуме. */
  toNext: number;
  /** Прогресс до следующего статуса, 0–1. */
  progress: number;
  boost: number;
}

export function vipView(depositedTotal: number, boost: number = VIP_BOOST_DEFAULT): VipView {
  const total = Math.max(0, Math.round(Number(depositedTotal) || 0));
  const tier = vipTierFor(total, boost);
  const index = VIP_TIERS.findIndex((entry) => entry.id === tier.id);
  const nextBase = VIP_TIERS[index + 1] ?? null;
  if (!nextBase) {
    return { tier, next: null, depositedTotal: total, toNext: 0, progress: 1, boost: clampBoost(boost) };
  }
  const span = nextBase.minDeposit - tier.minDeposit;
  const done = Math.max(0, total - tier.minDeposit);
  return {
    tier,
    next: vipTierView(nextBase, boost),
    depositedTotal: total,
    toNext: Math.max(0, nextBase.minDeposit - total),
    progress: span > 0 ? Math.min(1, done / span) : 0,
    boost: clampBoost(boost),
  };
}

/** Эффективный процент недельного рейкбека: база + прибавка статуса. */
export function vipRakebackPercent(basePercent: number, depositedTotal: number, boost: number): number {
  const base = Math.max(0, Number(basePercent) || 0);
  const bonus = vipTierFor(depositedTotal, boost).rakebackBonus;
  return Math.min(5, round2(base + bonus));
}

/** Эффективная капля дня: база × множитель статуса. */
export function vipDailyAmount(baseAmount: number, depositedTotal: number, boost: number): number {
  const base = Math.max(0, Number(baseAmount) || 0);
  return Math.round(base * vipTierFor(depositedTotal, boost).dailyMultiplier);
}
