/**
 * Прогрессия, ежедневные квесты и недельный рейкбек.
 *
 * Всё считается на сервере и живёт в документе профиля: клиент показывает
 * прогресс, но не может «дорисовать» себе выполненный квест. Формулы простые и
 * публичные — уровень за оборот, рейкбек процентом от оборота, квесты за действия.
 */

import { stableUnit } from './rng.ts';
import type { QuestState, RakebackState } from './types.ts';

export type QuestMetric =
  | 'opens'
  | 'wagered'
  | 'upgrades'
  | 'contracts'
  | 'battles'
  | 'sales'
  | 'bestDrop'
  | 'multiOpens';

export interface QuestDefinition {
  id: string;
  title: string;
  metric: QuestMetric;
  target: number;
  reward: number;
  /** Как показать прогресс: «3 из 5 открытий». */
  unit: string;
}

/**
 * Пул квестов. Каждый день игрок получает три штуки — разные, но предсказуемые
 * для одного дня (одинаковые у всех): это честно и не даёт одним больше других.
 */
export const QUEST_POOL: QuestDefinition[] = [
  { id: 'open-3', title: 'Открыть 3 кейса', metric: 'opens', target: 3, reward: 75, unit: 'открытий' },
  { id: 'open-10', title: 'Открыть 10 кейсов', metric: 'opens', target: 10, reward: 200, unit: 'открытий' },
  { id: 'wager-500', title: 'Поставить 500 капель', metric: 'wagered', target: 500, reward: 100, unit: 'капель' },
  { id: 'wager-2500', title: 'Поставить 2 500 капель', metric: 'wagered', target: 2500, reward: 300, unit: 'капель' },
  { id: 'upgrade-1', title: 'Провести апгрейд', metric: 'upgrades', target: 1, reward: 100, unit: 'апгрейд' },
  { id: 'upgrade-3', title: 'Провести 3 апгрейда', metric: 'upgrades', target: 3, reward: 250, unit: 'апгрейда' },
  { id: 'contract-1', title: 'Собрать раскладку', metric: 'contracts', target: 1, reward: 100, unit: 'раскладка' },
  { id: 'battle-1', title: 'Сыграть баттл', metric: 'battles', target: 1, reward: 150, unit: 'баттл' },
  { id: 'sell-3', title: 'Продать 3 предмета', metric: 'sales', target: 3, reward: 60, unit: 'предмета' },
  { id: 'drop-300', title: 'Поймать дроп от 300 капель', metric: 'bestDrop', target: 300, reward: 120, unit: 'капель' },
  { id: 'multi-3', title: 'Открыть кейс мультиоткрытием', metric: 'multiOpens', target: 1, reward: 120, unit: 'мультиоткрытие' },
];

const QUEST_KEYS = ['opens', 'wagered', 'upgrades', 'contracts', 'battles', 'sales', 'bestDrop', 'multiOpens'] as const;

/** Целевые метрики, где важен максимум, а не сумма. */
const MAX_METRICS = new Set<QuestMetric>(['bestDrop']);

export function utcDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** ISO-неделя вида 2026-W49 — общий ключ для рейкбека, а не локальная зона игрока. */
export function isoWeekKey(now: Date = new Date()): string {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function emptyQuestState(now: Date = new Date()): QuestState {
  return { date: utcDateKey(now), counters: {}, claimed: [] };
}

export function emptyRakebackState(now: Date = new Date()): RakebackState {
  return { week: isoWeekKey(now), wagered: 0, claimed: false };
}

/** Сбрасываем прогресс при смене суток (UTC) — до того, как игрок увидит квесты. */
export function ensureDailyQuests(quests: QuestState | undefined, now: Date = new Date()): QuestState {
  const today = utcDateKey(now);
  if (!quests || quests.date !== today) return emptyQuestState(now);
  const counters: Record<string, number> = {};
  for (const key of QUEST_KEYS) {
    const value = Number(quests.counters?.[key]);
    if (Number.isFinite(value) && value > 0) counters[key] = Math.round(value);
  }
  return {
    date: today,
    counters,
    claimed: Array.isArray(quests.claimed) ? quests.claimed.filter((id) => typeof id === 'string') : [],
  };
}

/** Рейкбек считается за ISO-неделю; новая неделя — новый счётчик оборота. */
export function ensureWeeklyRakeback(state: RakebackState | undefined, now: Date = new Date()): RakebackState {
  const week = isoWeekKey(now);
  if (!state || state.week !== week) return emptyRakebackState(now);
  return {
    week,
    wagered: Number.isFinite(state.wagered) ? Math.max(0, Math.round(state.wagered)) : 0,
    claimed: Boolean(state.claimed),
  };
}

/**
 * Три квеста дня. Выбор детерминирован по дате: все игроки видят один набор,
 * а вчерашний набор не повторяется «случайно» каждый запрос.
 */
export function questsOfDay(dateKey: string): QuestDefinition[] {
  const rotated = [...QUEST_POOL].sort(
    (a, b) => stableUnit(`${dateKey}:${a.id}`) - stableUnit(`${dateKey}:${b.id}`),
  );
  const chosen: QuestDefinition[] = [];
  const usedMetrics = new Set<QuestMetric>();
  for (const quest of rotated) {
    if (chosen.length >= 3) break;
    // Не даём два квеста на одну метрику в один день: прогресс был бы общим.
    if (usedMetrics.has(quest.metric)) continue;
    chosen.push(quest);
    usedMetrics.add(quest.metric);
  }
  return chosen;
}

export interface QuestView extends QuestDefinition {
  progress: number;
  done: boolean;
  claimed: boolean;
  /** 0…1 для полосы прогресса. */
  percent: number;
}

export function questViews(
  quests: QuestState,
  rewarded: number,
  now: Date = new Date(),
): QuestView[] {
  const state = ensureDailyQuests(quests, now);
  return questsOfDay(state.date).map((quest) => {
    const raw = state.counters[quest.metric] ?? 0;
    // Вознаграждение за уровень подмешивается в лучший дроп, чтобы не заводить
    // отдельную метрику: это единственная «растущая» величина в квестах.
    const progress = Math.min(quest.target, Math.round(raw));
    return {
      ...quest,
      progress,
      done: progress >= quest.target,
      claimed: state.claimed.includes(quest.id),
      percent: quest.target > 0 ? Math.min(1, raw / quest.target) : 0,
    };
  });
}

/**
 * Учитывает действие в квестах дня. Возвращает обновлённое состояние — мутацию
 * делает вызывающий, чтобы запись в профиль была ровно одна на запрос.
 */
export function trackQuest(quests: QuestState, metric: QuestMetric, amount = 1, now: Date = new Date()): QuestState {
  const state = ensureDailyQuests(quests, now);
  const value = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (value <= 0) return state;
  const previous = state.counters[metric] ?? 0;
  state.counters[metric] = MAX_METRICS.has(metric)
    ? Math.max(previous, Math.round(value))
    : Math.round(previous + value);
  return state;
}

/** Опыт: 1 XP за каждые 10 капель оборота. Оборото-зависимый, а не «за клик». */
export const XP_PER_CURRENCY = 10;

export function xpForWager(amount: number): number {
  return Math.max(0, Math.floor(Number(amount) / XP_PER_CURRENCY));
}

/** Сколько всего XP нужно, чтобы достичь уровня `level`. Уровень 1 — ноль. */
export function xpForLevel(level: number): number {
  const safe = Math.max(1, Math.min(100, Math.round(level)));
  return 250 * ((safe - 1) * safe) / 2;
}

export function levelFromXp(xp: number): number {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < 100 && total >= xpForLevel(level + 1)) level += 1;
  return level;
}

export interface LevelProgress {
  xp: number;
  level: number;
  /** XP внутри текущего уровня. */
  into: number;
  /** Сколько XP нужно на весь текущий уровень. */
  span: number;
  /** XP, при котором будет следующий уровень. */
  nextAt: number;
  /** 0…1. */
  percent: number;
  maxed: boolean;
}

export function levelProgress(xp: number): LevelProgress {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  const level = levelFromXp(total);
  const base = xpForLevel(level);
  const nextAt = level >= 100 ? base : xpForLevel(level + 1);
  const span = Math.max(1, nextAt - base);
  const into = Math.max(0, Math.min(span, total - base));
  return {
    xp: total,
    level,
    into,
    span,
    nextAt,
    percent: level >= 100 ? 1 : into / span,
    maxed: level >= 100,
  };
}

/** Начисленный рейкбек без округления вниз до нуля. */
export function rakebackAmount(wagered: number, percent: number): number {
  const safeWager = Math.max(0, Number(wagered) || 0);
  const safePercent = Math.min(5, Math.max(0, Number(percent) || 0));
  return Math.floor((safeWager * safePercent) / 100);
}

/**
 * Зачисляет оборот: XP, счётчик рейкбека и квест «поставить N».
 * Возвращает число новых уровней — за них владелец может дать награду.
 */
export function accrueWager(
  profile: { xp: number; rakeback: RakebackState; quests: QuestState },
  amount: number,
  now: Date = new Date(),
): { levelUps: number; previousLevel: number; level: number } {
  const wager = Math.max(0, Math.round(Number(amount) || 0));
  const previousLevel = levelFromXp(profile.xp);
  profile.xp += xpForWager(wager);
  const level = levelFromXp(profile.xp);
  profile.rakeback = ensureWeeklyRakeback(profile.rakeback, now);
  profile.rakeback.wagered += wager;
  profile.quests = trackQuest(profile.quests, 'wagered', wager, now);
  return { levelUps: Math.max(0, level - previousLevel), previousLevel, level };
}

/** Сколько ещё можно получить рейкбека на этой неделе. */
export function rakebackOf(state: RakebackState, percent: number, now: Date = new Date()) {
  const week = ensureWeeklyRakeback(state, now);
  return {
    week: week.week,
    wagered: week.wagered,
    amount: rakebackAmount(week.wagered, percent),
    claimed: week.claimed,
  };
}
