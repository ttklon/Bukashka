import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_RACE,
  isoWeekStart,
  normalizeRaceConfig,
  previousWeekWindow,
  racePool,
  splitPrize,
} from '../src/shared/race.ts';

test('racePool: доля GGR, потолок и минимум', () => {
  assert.equal(racePool(10_000, DEFAULT_RACE), 1000);
  assert.equal(racePool(10_000, { ...DEFAULT_RACE, maxPool: 300, minPool: 100 }), 300);
  assert.equal(racePool(10_000, { ...DEFAULT_RACE, minPool: 2000 }), 0);
  assert.equal(racePool(-5_000, DEFAULT_RACE), 0);
  assert.equal(racePool(10_000, { ...DEFAULT_RACE, enabled: false }), 0);
});

test('splitPrize: суммы сходятся к фонду, остаток у первого места', () => {
  const parts = splitPrize(101, 3);
  assert.equal(parts.reduce((sum, value) => sum + value, 0), 101);
  assert.ok(parts[0] >= parts[1] && parts[1] >= parts[2]);
  assert.deepEqual(splitPrize(0, 3), []);
  assert.equal(splitPrize(100, 1).length, 1);
});

test('нормализация гонки: проценты и доли приводятся к безопасному виду', () => {
  const config = normalizeRaceConfig({
    enabled: true,
    poolPercent: 99,
    maxPool: 10_000,
    minPool: 20_000,
    prizes: [2, 1, 'bad'],
  });
  assert.equal(config.poolPercent, 20);
  assert.equal(config.minPool, 10_000);
  assert.deepEqual(config.prizes, [2 / 3, 1 / 3]);
  assert.equal(normalizeRaceConfig(null).poolPercent, DEFAULT_RACE.poolPercent);
});

test('окно прошлой недели: понедельник и воскресенье дают тот же ключ', () => {
  const monday = new Date('2026-11-30T10:00:00Z');
  const sunday = new Date('2026-12-06T23:00:00Z');
  assert.equal(previousWeekWindow(monday).key, '2026-W48');
  assert.equal(previousWeekWindow(sunday).key, '2026-W48');
  assert.equal(isoWeekStart(monday).toISOString(), '2026-11-30T00:00:00.000Z');
  const window = previousWeekWindow(monday);
  assert.equal(window.start.toISOString(), '2026-11-23T00:00:00.000Z');
  assert.equal(window.end.toISOString(), '2026-11-30T00:00:00.000Z');
});
