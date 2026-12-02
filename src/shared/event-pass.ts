/**
 * Сезонный Ивент-Пасс «Операция АРЕНА» (P38).
 *
 * Механика удержания и разгона депозитов по образцу сезонных операций GGDrop / Key-Drop / Hellcase:
 * - 1 очко операции начисляется за каждые 10 капель реального игрового оборота (`spent`).
 * - 8 ступеней наград чередуют мгновенные капли на счёт и повышенные купоны к пополнению (`+15%…+30%`).
 * - Жёсткий математический замок владельца: суммарная выдача капель по всем 8 ступеням составляет
 *   ровно `320` капель на `25 000` капель оборота (`1,28 %` от оборота — в 5–8 раз меньше маржи кейсов!),
 *   причём ступени `3+` требуют подтверждённого пополнения (`minDeposit > 0`), исключая фарм ботами.
 */

export interface EventPassTier {
  level: number;
  title: string;
  pointsRequired: number;
  wagerRequired: number;
  rewardKind: 'drops' | 'coupon';
  rewardValue: number;
  rewardLabel: string;
  requiresDeposit: boolean;
}

export const EVENT_PASS_SEASON = {
  id: 'arena-s1',
  name: 'Операция АРЕНА · Сезон I',
  subtitle: 'Открывай кейсы, играй в баттлах и апгрейде — забирай капли и VIP-бусты на каждом рубеже',
  pointsPerDrops: 10,
};

export const EVENT_PASS_TIERS: EventPassTier[] = [
  {
    level: 1,
    title: 'Разведка',
    pointsRequired: 15,
    wagerRequired: 150,
    rewardKind: 'coupon',
    rewardValue: 12,
    rewardLabel: 'Купон +12% к пополнению',
    requiresDeposit: false,
  },
  {
    level: 2,
    title: 'Штурмовик',
    pointsRequired: 50,
    wagerRequired: 500,
    rewardKind: 'drops',
    rewardValue: 15,
    rewardLabel: '+15 капель на баланс',
    requiresDeposit: true,
  },
  {
    level: 3,
    title: 'Оружейник',
    pointsRequired: 120,
    wagerRequired: 1_200,
    rewardKind: 'coupon',
    rewardValue: 18,
    rewardLabel: 'Купон +18% к пополнению',
    requiresDeposit: false,
  },
  {
    level: 4,
    title: 'Охотник за скинами',
    pointsRequired: 250,
    wagerRequired: 2_500,
    rewardKind: 'drops',
    rewardValue: 35,
    rewardLabel: '+35 капель на баланс',
    requiresDeposit: true,
  },
  {
    level: 5,
    title: 'Мастер Апгрейда',
    pointsRequired: 500,
    wagerRequired: 5_000,
    rewardKind: 'coupon',
    rewardValue: 22,
    rewardLabel: 'Купон +22% к пополнению',
    requiresDeposit: false,
  },
  {
    level: 6,
    title: 'Командир Баттла',
    pointsRequired: 900,
    wagerRequired: 9_000,
    rewardKind: 'drops',
    rewardValue: 65,
    rewardLabel: '+65 капель на баланс',
    requiresDeposit: true,
  },
  {
    level: 7,
    title: 'Хайроллер Арены',
    pointsRequired: 1_500,
    wagerRequired: 15_000,
    rewardKind: 'coupon',
    rewardValue: 30,
    rewardLabel: 'VIP-купон +30% к пополнению',
    requiresDeposit: false,
  },
  {
    level: 8,
    title: 'Легенда BUBS DROP',
    pointsRequired: 2_500,
    wagerRequired: 25_000,
    rewardKind: 'drops',
    rewardValue: 205,
    rewardLabel: '+205 капель Гранд-приз',
    requiresDeposit: true,
  },
];

export interface EventPassTierStatus extends EventPassTier {
  unlocked: boolean;
  claimed: boolean;
  canClaim: boolean;
  lockReason: 'need_wager' | 'need_deposit' | null;
}

export interface EventPassState {
  seasonId: string;
  seasonName: string;
  subtitle: string;
  wagered: number;
  points: number;
  currentLevel: number;
  nextTierPoints: number | null;
  progressPct: number;
  claimableCount: number;
  tiers: EventPassTierStatus[];
}

export function evaluateEventPass(input: {
  spent: number;
  depositedTotal: number;
  claimedLevels?: number[];
}): EventPassState {
  const wagered = Math.max(0, Math.round(Number(input.spent) || 0));
  const points = Math.floor(wagered / EVENT_PASS_SEASON.pointsPerDrops);
  const claimedSet = new Set(input.claimedLevels ?? []);
  const hasDeposit = (Number(input.depositedTotal) || 0) > 0;

  let currentLevel = 0;
  const tiers: EventPassTierStatus[] = EVENT_PASS_TIERS.map((tier) => {
    const unlocked = points >= tier.pointsRequired;
    if (unlocked) currentLevel = tier.level;
    const claimed = claimedSet.has(tier.level);
    const depositOk = !tier.requiresDeposit || hasDeposit;
    const lockReason: EventPassTierStatus['lockReason'] = !unlocked
      ? 'need_wager'
      : !depositOk
        ? 'need_deposit'
        : null;
    return {
      ...tier,
      unlocked,
      claimed,
      canClaim: unlocked && !claimed && depositOk,
      lockReason,
    };
  });

  const nextTier = EVENT_PASS_TIERS.find((t) => t.pointsRequired > points) ?? null;
  const prevPoints = currentLevel > 0 ? (EVENT_PASS_TIERS[currentLevel - 1]?.pointsRequired ?? 0) : 0;
  const progressPct = nextTier
    ? Math.min(100, Math.max(0, Math.round(((points - prevPoints) / Math.max(1, nextTier.pointsRequired - prevPoints)) * 100)))
    : 100;

  return {
    seasonId: EVENT_PASS_SEASON.id,
    seasonName: EVENT_PASS_SEASON.name,
    subtitle: EVENT_PASS_SEASON.subtitle,
    wagered,
    points,
    currentLevel,
    nextTierPoints: nextTier ? nextTier.pointsRequired : null,
    progressPct,
    claimableCount: tiers.filter((t) => t.canClaim).length,
    tiers,
  };
}
