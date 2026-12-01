/**
 * Достижения игрока — не «магазин наград», а карта прогресса.
 *
 * Мы сознательно не платим за ачивки: это удержание через понятную цель, а не
 * ещё один источник бонусных капель, который размывает RTP. Все значения
 * считаются из уже существующей статистики профиля, поэтому достижения нельзя
 * потерять при обрезке истории и не нужно мигрировать базу.
 */

export type AchievementCategory = 'start' | 'game' | 'collection' | 'social' | 'progress';

export type AchievementMetric =
  | 'opens'
  | 'best'
  | 'upgrades'
  | 'contracts'
  | 'battles'
  | 'sales'
  | 'depositedTotal'
  | 'inventoryCount'
  | 'creditedInvites'
  | 'level'
  | 'dailyStreak';

export interface AchievementFacts {
  opens: number;
  best: number;
  upgrades: number;
  contracts: number;
  battles: number;
  sales: number;
  depositedTotal: number;
  inventoryCount: number;
  creditedInvites: number;
  level: number;
  dailyStreak: number;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  metric: AchievementMetric;
  target: number;
  /** «10 открытий», «1 000 капель» — подпись прогресса. */
  unit: string;
}

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'first-open',
    title: 'Первый ключ',
    description: 'Открыть первый кейс.',
    category: 'start',
    metric: 'opens',
    target: 1,
    unit: 'открытие',
  },
  {
    id: 'open-10',
    title: 'Десятка',
    description: 'Открыть десять кейсов.',
    category: 'game',
    metric: 'opens',
    target: 10,
    unit: 'открытий',
  },
  {
    id: 'open-100',
    title: 'Сотня',
    description: 'Открыть сто кейсов.',
    category: 'game',
    metric: 'opens',
    target: 100,
    unit: 'открытий',
  },
  {
    id: 'best-1000',
    title: 'Крупная находка',
    description: 'Поймать предмет дороже 1 000 капель.',
    category: 'game',
    metric: 'best',
    target: 1_000,
    unit: 'капель',
  },
  {
    id: 'first-upgrade',
    title: 'Точный расчёт',
    description: 'Провести первый апгрейд.',
    category: 'game',
    metric: 'upgrades',
    target: 1,
    unit: 'апгрейд',
  },
  {
    id: 'first-contract',
    title: 'Сборщик',
    description: 'Собрать первую раскладку.',
    category: 'game',
    metric: 'contracts',
    target: 1,
    unit: 'раскладка',
  },
  {
    id: 'first-battle',
    title: 'Дуэлянт',
    description: 'Сыграть первый баттл.',
    category: 'game',
    metric: 'battles',
    target: 1,
    unit: 'баттл',
  },
  {
    id: 'sell-10',
    title: 'Чистый склад',
    description: 'Продать десять предметов с баланса.',
    category: 'collection',
    metric: 'sales',
    target: 10,
    unit: 'продаж',
  },
  {
    id: 'inventory-25',
    title: 'Витрина',
    description: 'Собрать 25 предметов в инвентаре одновременно.',
    category: 'collection',
    metric: 'inventoryCount',
    target: 25,
    unit: 'предметов',
  },
  {
    id: 'deposit-first',
    title: 'Первый депозит',
    description: 'Пополнить баланс через платёжный провайдер.',
    category: 'progress',
    metric: 'depositedTotal',
    target: 1,
    unit: 'капель',
  },
  {
    id: 'invite-1',
    title: 'Свой человек',
    description: 'Пригласить друга, который подтвердил первый депозит.',
    category: 'social',
    metric: 'creditedInvites',
    target: 1,
    unit: 'друг',
  },
  {
    id: 'invite-5',
    title: 'Собиратель',
    description: 'Пять приглашённых с подтверждённым депозитом.',
    category: 'social',
    metric: 'creditedInvites',
    target: 5,
    unit: 'друзей',
  },
  {
    id: 'level-10',
    title: 'Десятый уровень',
    description: 'Дойти до десятого уровня опыта.',
    category: 'progress',
    metric: 'level',
    target: 10,
    unit: 'уровень',
  },
  {
    id: 'level-25',
    title: 'Ветеран',
    description: 'Дойти до двадцать пятого уровня.',
    category: 'progress',
    metric: 'level',
    target: 25,
    unit: 'уровень',
  },
  {
    id: 'daily-7',
    title: 'Семь дней подряд',
    description: 'Забрать кейс дня семь дней подряд.',
    category: 'progress',
    metric: 'dailyStreak',
    target: 7,
    unit: 'дней',
  },
];

export interface AchievementView extends AchievementDefinition {
  value: number;
  progress: number;
  unlocked: boolean;
}

const clean = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
};

/** Все достижения с прогрессом. Порядок стабилен: сначала близкие к цели. */
export function achievementViews(facts: AchievementFacts): AchievementView[] {
  return ACHIEVEMENTS.map((definition) => {
    const value = clean(facts[definition.metric]);
    return {
      ...definition,
      value: Math.round(value * 100) / 100,
      progress: definition.target > 0 ? Math.min(1, value / definition.target) : 1,
      unlocked: value >= definition.target,
    };
  }).sort((a, b) => {
    // Сначала цели по порядку игры, закрытые уходят вниз: так витрина читается
    // как маршрут «что сделать дальше», а не как случайная сортировка.
    if (a.unlocked !== b.unlocked) return a.unlocked ? 1 : -1;
    return ACHIEVEMENTS.findIndex((entry) => entry.id === a.id) - ACHIEVEMENTS.findIndex((entry) => entry.id === b.id);
  });
}

/**
 * Ближайшая незакрытая цель — для карточки «следующий шаг» в профиле.
 * Выбираем максимальный прогресс, а не первый пункт каталога: игроку с 9 из 10
 * открытий полезнее увидеть «Десятку», чем далёкую «Сотню».
 */
export function nextAchievement(views: AchievementView[]): AchievementView | null {
  let best: AchievementView | null = null;
  for (const entry of views) {
    if (entry.unlocked) continue;
    if (!best || entry.progress > best.progress) best = entry;
  }
  return best;
}

const dayNumber = (value: string): number | null => {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  return Math.floor(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()) / 86_400_000);
};

/**
 * Серия кейса дня. Считаем календарные дни UTC, а не 24-часовые окна: игрок,
 * который заходит вечером, не должен терять серию из-за дрейфа кулдауна.
 * Один пропущенный день сбрасывает серию; сегодняшняя выдача ещё не обязательна,
 * если вчерашняя была — так серия не выглядит «сгоревшей» утром.
 */
export function dailyClaimStreak(
  log: { at: string }[] | undefined,
  now: number = Date.now(),
): number {
  if (!Array.isArray(log) || log.length === 0) return 0;
  const days = [...new Set(log.map((entry) => dayNumber(entry?.at ?? '')).filter((day): day is number => day !== null))]
    .sort((a, b) => b - a);
  if (days.length === 0) return 0;
  const today = dayNumber(new Date(now).toISOString());
  if (today === null) return 0;
  if (days[0] !== today && days[0] !== today - 1) return 0;
  let streak = 1;
  for (let index = 1; index < days.length; index += 1) {
    if (days[index] !== days[index - 1] - 1) break;
    streak += 1;
  }
  return streak;
}
