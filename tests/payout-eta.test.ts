import assert from 'node:assert/strict';
import test from 'node:test';
import { payoutEtaStats } from '../src/shared/payout-eta.ts';

const done = (index: number, hours: number, status = 'done') => ({
  status,
  createdAt: `2026-12-01T00:00:00.000Z`,
  doneAt: new Date(Date.parse('2026-12-01T00:00:00.000Z') + hours * 3_600_000).toISOString(),
  id: `r${index}`,
});

test('срок вывода: на малой выборке остаётся правило', () => {
  const stats = payoutEtaStats([done(1, 4), done(2, 6), done(3, 5)], { configuredHours: 48 });
  assert.equal(stats.sample, 3);
  assert.equal(stats.source, 'rule');
  assert.equal(stats.effectiveHours, 48);
  assert.equal(stats.medianHours, 5);
});

test('срок вывода: auto включает медиану после 10 выдач', () => {
  const stats = payoutEtaStats(Array.from({ length: 10 }, (_, index) => done(index, 5 + (index % 3))), {
    configuredHours: 48,
  });
  assert.equal(stats.source, 'observed');
  assert.equal(stats.effectiveHours, 6);
  assert.equal(stats.p90Hours, 7);
});

test('срок вывода: незавершённые и битые заявки не считаются', () => {
  const stats = payoutEtaStats(
    [
      done(1, 5),
      { ...done(2, 5), status: 'pending' },
      { ...done(3, 5), doneAt: 'не дата' },
      { ...done(4, 5), doneAt: '2026-11-01T00:00:00.000Z' },
    ],
    { configuredHours: 48, mode: 'observed' },
  );
  assert.equal(stats.sample, 1);
  assert.equal(stats.source, 'rule');
});

test('срок вывода: observed доверяет трём выдачам', () => {
  const stats = payoutEtaStats([done(1, 8), done(2, 10), done(3, 12)], { configuredHours: 48, mode: 'observed' });
  assert.equal(stats.source, 'observed');
  assert.equal(stats.effectiveHours, 10);
  assert.equal(stats.breaches, 0);
});

test('срок вывода: правило 0 не подменяется фактом', () => {
  const stats = payoutEtaStats(Array.from({ length: 12 }, (_, index) => done(index, 4)), { configuredHours: 0 });
  assert.equal(stats.source, 'rule');
  assert.equal(stats.effectiveHours, 0);
});

test('срок вывода: хвост медленнее правила считается', () => {
  const stats = payoutEtaStats([done(1, 4), done(2, 6), done(3, 80)], { configuredHours: 48, mode: 'observed' });
  assert.equal(stats.medianHours, 6);
  assert.equal(stats.breaches, 1);
  assert.equal(stats.breachRate, 33.3);
});
