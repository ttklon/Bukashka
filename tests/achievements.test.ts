import assert from 'node:assert/strict';
import test from 'node:test';
import {
  achievementViews,
  ACHIEVEMENTS,
  dailyClaimStreak,
  nextAchievement,
  type AchievementFacts,
} from '../src/shared/achievements.ts';

const base: AchievementFacts = {
  opens: 0,
  best: 0,
  upgrades: 0,
  contracts: 0,
  battles: 0,
  sales: 0,
  depositedTotal: 0,
  inventoryCount: 0,
  creditedInvites: 0,
  level: 1,
  dailyStreak: 0,
};

test('достижения: старт без прогресса, все цели закрыты', () => {
  const views = achievementViews(base);
  assert.equal(views.length, ACHIEVEMENTS.length);
  assert.equal(views.filter((view) => view.unlocked).length, 0);
  assert.ok(views.every((view) => !view.unlocked));
  assert.equal(views.find((view) => view.id === 'first-open')?.progress, 0);
});

test('достижения: порог открывает цель, прогресс не переполняется', () => {
  const views = achievementViews({
    ...base,
    opens: 10,
    best: 1_500,
    depositedTotal: 500,
    inventoryCount: 25,
    level: 10,
    dailyStreak: 7,
  });
  const unlocked = new Set(views.filter((view) => view.unlocked).map((view) => view.id));
  for (const id of ['first-open', 'open-10', 'best-1000', 'deposit-first', 'inventory-25', 'level-10', 'daily-7']) {
    assert.ok(unlocked.has(id), id);
  }
  assert.ok(!unlocked.has('open-100'));
  assert.equal(views.find((view) => view.id === 'open-100')?.progress, 0.1);
  const next = nextAchievement(views);
  assert.ok(next && !next.unlocked);
  for (const view of views.filter((entry) => !entry.unlocked)) {
    assert.ok(next.progress >= view.progress, `${next.id} не ближе, чем ${view.id}`);
  }
});

test('серия кейса дня: календарные дни UTC, дубли не удваивают', () => {
  const now = new Date('2026-11-30T12:00:00.000Z').getTime();
  assert.equal(dailyClaimStreak(undefined, now), 0);
  assert.equal(dailyClaimStreak([], now), 0);
  assert.equal(
    dailyClaimStreak(
      [
        { at: '2026-11-30T09:00:00.000Z' },
        { at: '2026-11-30T18:00:00.000Z' },
        { at: '2026-11-29T10:00:00.000Z' },
        { at: '2026-11-28T23:59:00.000Z' },
      ],
      now,
    ),
    3,
  );
  assert.equal(dailyClaimStreak([{ at: '2026-11-29T10:00:00.000Z' }], now), 1);
  assert.equal(dailyClaimStreak([{ at: '2026-11-27T10:00:00.000Z' }], now), 0);
  assert.equal(
    dailyClaimStreak(
      [
        { at: '2026-11-30T10:00:00.000Z' },
        { at: '2026-11-28T10:00:00.000Z' },
      ],
      now,
    ),
    1,
  );
});
