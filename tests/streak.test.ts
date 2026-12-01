import assert from 'node:assert/strict';
import test from 'node:test';
import { STREAK_REWARD_DAYS, streakRewardStatus } from '../src/shared/streak.ts';

const day = 86_400_000;
const at = (offset: number) => new Date(Date.UTC(2026, 10, 30) - offset * day).toISOString();
const now = Date.parse('2026-11-30T12:00:00.000Z');

const log = (days: number) => Array.from({ length: days }, (_, index) => ({ at: at(index) }));

test('серия: 7 дней открывает награду, 6 — нет', () => {
  const six = streakRewardStatus({ log: log(6), reward: 50 }, now);
  assert.equal(six.streak, 6);
  assert.equal(six.daysToReward, 1);
  assert.equal(six.ready, false);
  assert.match(six.reason ?? '', /1 день/);

  const seven = streakRewardStatus({ log: log(7), reward: 50 }, now);
  assert.equal(seven.streak, 7);
  assert.equal(seven.ready, true);
  assert.equal(seven.reward, 50);
});

test('серия: пропуск дня сбрасывает окно', () => {
  const withGap = [{ at: at(0) }, { at: at(1) }, { at: at(3) }, { at: at(4) }];
  const status = streakRewardStatus({ log: withGap }, now);
  assert.equal(status.streak, 2);
  assert.equal(status.ready, false);
});

test('серия: награда один раз за окно и не платится на паузе', () => {
  const claimed = streakRewardStatus({ log: log(8), lastClaimAt: at(2), reward: 50 }, now);
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.ready, false);
  assert.match(claimed.reason ?? '', /уже получена/);

  const paused = streakRewardStatus({ log: log(7), selfExcluded: true, reward: 50 }, now);
  assert.equal(paused.ready, false);
  assert.match(paused.reason ?? '', /паузе/);
});

test('серия: новая серия после разрыва снова доступна', () => {
  const status = streakRewardStatus(
    { log: log(7), lastClaimAt: new Date(Date.UTC(2026, 10, 10)).toISOString(), reward: 50 },
    now,
  );
  assert.equal(status.claimed, false);
  assert.equal(status.ready, true);
  assert.ok(STREAK_REWARD_DAYS === 7);
});

test('серия: нулевая награда не открывает кнопку', () => {
  const status = streakRewardStatus({ log: log(7), reward: 0 }, now);
  assert.equal(status.ready, false);
});
