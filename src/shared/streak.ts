/**
 * Серия кейса дня и награда за 7 дней.
 *
 * Награда платится один раз за текущее окно серии, а не за каждый день после
 * седьмого. Серия считается по календарным дням UTC, как в достижениях: игрок,
 * который заходит вечером, не теряет прогресс из-за дрейфа 24-часового кулдауна.
 */
export const STREAK_REWARD_DAYS = 7;
export const STREAK_REWARD_DEFAULT = 50;
export const STREAK_REWARD_MAX = 500;

const dayNumber = (value: string): number | null => {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? Math.floor(time / 86_400_000) : null;
};

export interface StreakRewardStatus {
  streak: number;
  daysToReward: number;
  reward: number;
  ready: boolean;
  claimed: boolean;
  /** Причина, по которой кнопка недоступна, человеческим языком. */
  reason: string | null;
}

export function streakRewardStatus(
  input: { log?: { at: string }[]; lastClaimAt?: string | null; selfExcluded?: boolean; reward?: number },
  now: number = Date.now(),
): StreakRewardStatus {
  const reward = Math.max(0, Math.min(STREAK_REWARD_MAX, Math.round(input.reward ?? STREAK_REWARD_DEFAULT)));
  const days = [
    ...new Set((input.log ?? []).map((entry) => dayNumber(entry?.at ?? '')).filter((day): day is number => day !== null)),
  ].sort((a, b) => b - a);
  const today = Math.floor(now / 86_400_000);
  let streak = 0;
  if (days.length > 0 && (days[0] === today || days[0] === today - 1)) {
    streak = 1;
    for (let index = 1; index < days.length; index += 1) {
      if (days[index] !== days[index - 1] - 1) break;
      streak += 1;
    }
  }
  const streakStart = streak > 0 ? days[0]! - (streak - 1) : null;
  const claimedAt = input.lastClaimAt ? dayNumber(input.lastClaimAt) : null;
  const claimed = Boolean(streakStart !== null && claimedAt !== null && claimedAt >= streakStart);
  const daysToReward = Math.max(0, STREAK_REWARD_DAYS - streak);
  let reason: string | null = null;
  if (input.selfExcluded) reason = 'Награда на паузе: сначала завершите период ответственной игры.';
  else if (claimed) reason = 'Награда за эту серию уже получена. Следующая — после семи новых дней.';
  else if (streak < STREAK_REWARD_DAYS) reason = `Ещё ${daysToReward} ${daysToReward === 1 ? 'день' : daysToReward < 5 ? 'дня' : 'дней'} до награды.`;
  return {
    streak,
    daysToReward,
    reward,
    ready: !input.selfExcluded && !claimed && streak >= STREAK_REWARD_DAYS && reward > 0,
    claimed,
    reason,
  };
}

export interface StreakCostAlert {
  level: 'amber' | 'red';
  title: string;
  detail: string;
}

/**
 * Guardrail стоимости серии: награда не должна съедать больше 1,5 % GGR за
 * 30 дней. Считаем только выплаченные награды, а не «готовые к выдаче»:
 * иначе алерт срабатывает на людях, которые ещё ничего не забрали.
 */
export function streakCostAlert(cost: number, ggr: number, threshold = 1.5): StreakCostAlert | null {
  const spent = Math.max(0, Math.round(Number(cost) || 0));
  const gross = Math.max(0, Math.round(Number(ggr) || 0));
  if (spent <= 0) return null;
  const share = gross > 0 ? (spent / gross) * 100 : 100;
  if (share < threshold) return null;
  return {
    level: share >= threshold * 2 ? 'red' : 'amber',
    title: `Серия съедает ${Math.round(share * 10) / 10}% GGR`,
    detail: `Награды ${spent} при GGR ${gross} за 30 дней. Порог ${threshold}%: снизьте STREAK_REWARD или удлините окно, RTP не трогайте.`,
  };
}
