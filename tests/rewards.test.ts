import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accrueWager,
  emptyQuestState,
  emptyRakebackState,
  ensureDailyQuests,
  ensureWeeklyRakeback,
  isoWeekKey,
  levelFromXp,
  levelProgress,
  questsOfDay,
  rakebackAmount,
  trackQuest,
  utcDateKey,
  xpForLevel,
  xpForWager,
} from '../src/shared/rewards.ts';

const day = new Date('2026-11-30T12:00:00.000Z');

test('опыт растёт от оборота, уровни монотонны', () => {
  assert.equal(xpForWager(999), 99);
  assert.equal(xpForWager(-50), 0);
  assert.equal(levelFromXp(0), 1);
  assert.equal(levelFromXp(xpForLevel(2)), 2);
  assert.equal(levelFromXp(xpForLevel(5) - 1), 4);
  assert.ok(levelFromXp(1_000_000) <= 100);
  assert.ok(xpForLevel(10) > xpForLevel(9));
});

test('прогресс уровня не выходит за границы', () => {
  const start = levelProgress(0);
  assert.equal(start.level, 1);
  assert.equal(start.percent, 0);
  const mid = levelProgress(xpForLevel(2) + 50);
  assert.equal(mid.level, 2);
  assert.equal(mid.into, 50);
  assert.ok(mid.percent > 0 && mid.percent < 1);
  const maxed = levelProgress(xpForLevel(100) + 10_000);
  assert.equal(maxed.maxed, true);
  assert.equal(maxed.percent, 1);
});

test('квесты дня детерминированы и не повторяют метрику', () => {
  const first = questsOfDay('2026-11-30');
  const second = questsOfDay('2026-11-30');
  assert.deepEqual(
    first.map((quest) => quest.id),
    second.map((quest) => quest.id),
  );
  assert.equal(first.length, 3);
  assert.equal(new Set(first.map((quest) => quest.metric)).size, 3);
  const other = questsOfDay('2026-12-01');
  assert.notDeepEqual(
    first.map((quest) => quest.id),
    other.map((quest) => quest.id),
  );
});

test('счётчики копятся, bestDrop берёт максимум, новый день сбрасывает', () => {
  let state = emptyQuestState(day);
  state = trackQuest(state, 'opens', 2, day);
  state = trackQuest(state, 'opens', 3, day);
  assert.equal(state.counters.opens, 5);
  state = trackQuest(state, 'bestDrop', 120, day);
  state = trackQuest(state, 'bestDrop', 80, day);
  assert.equal(state.counters.bestDrop, 120);
  const nextDay = ensureDailyQuests(state, new Date('2026-12-01T00:00:01.000Z'));
  assert.equal(nextDay.counters.opens, undefined);
  assert.deepEqual(nextDay.claimed, []);
});

test('оборот начисляет XP, рейкбек и квест, возвращает число уровней', () => {
  const profile = { xp: 0, quests: emptyQuestState(day), rakeback: emptyRakebackState(day) };
  const first = accrueWager(profile, 3_000, day);
  assert.equal(first.levelUps, 1); // 300 XP перешагивают порог второго уровня
  assert.equal(profile.xp, 300);
  assert.equal(profile.rakeback.wagered, 3_000);
  assert.equal(profile.quests.counters.wagered, 3_000);
  const second = accrueWager(profile, 10_000, day);
  assert.ok(second.levelUps > 0);
  assert.equal(profile.rakeback.wagered, 13_000);
});

test('рейкбек считается процентом от оборота и сбрасывается на новой неделе', () => {
  assert.equal(rakebackAmount(10_000, 0.5), 50);
  assert.equal(rakebackAmount(-100, 5), 0);
  assert.equal(rakebackAmount(1_000, 99), 50); // процент ограничен 5
  const state = { week: isoWeekKey(day), wagered: 100, claimed: false };
  const sameWeek = ensureWeeklyRakeback(state, day);
  assert.equal(sameWeek.wagered, 100);
  const nextWeek = ensureWeeklyRakeback(state, new Date('2026-12-10T00:00:00.000Z'));
  assert.notEqual(nextWeek.week, state.week);
  assert.equal(nextWeek.wagered, 0);
  assert.equal(nextWeek.claimed, false);
});

test('ключи дат в UTC', () => {
  assert.equal(utcDateKey(new Date('2026-11-30T23:59:59.000Z')), '2026-11-30');
  assert.equal(utcDateKey(new Date('2026-12-01T00:00:00.000Z')), '2026-12-01');
  assert.match(isoWeekKey(day), /^\d{4}-W\d{2}$/);
});
