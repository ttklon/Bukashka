import assert from 'node:assert/strict';
import test from 'node:test';
import { ledgerTrend } from '../src/shared/ledger-trend.ts';
import type { LedgerRun } from '../src/shared/ledger-history.ts';

const now = Date.parse('2026-11-30T12:00:00.000Z');
const run = (at: string, ok: boolean, mismatchCount = 0, durationMs = 10): LedgerRun => ({
  at,
  ok,
  users: 10,
  ledgerUsers: 10,
  mismatchCount,
  uncovered: 0,
  source: 'auto',
  durationMs,
});

test('тренд: 24 бакета и матч-рейт по прогонам', () => {
  const trend = ledgerTrend(
    [run('2026-11-30T10:05:00.000Z', true), run('2026-11-30T10:25:00.000Z', false, 2), run('2026-11-30T11:05:00.000Z', true)],
    now,
  );
  assert.equal(trend.buckets.length, 24);
  assert.equal(trend.runs, 3);
  assert.equal(trend.badRuns, 1);
  assert.equal(trend.matchRate, 66.7);
  assert.equal(trend.buckets.find((bucket) => bucket.hour === '2026-11-30T11:00:00.000Z')?.runs, 1);
});

test('тренд: три грязных запуска подряд — критичный алерт', () => {
  const trend = ledgerTrend(
    [run('2026-11-30T09:00:00.000Z', false, 1), run('2026-11-30T10:00:00.000Z', false, 2), run('2026-11-30T11:00:00.000Z', false, 3)],
    now,
  );
  assert.equal(trend.consecutiveBad, 3);
  assert.equal(trend.alert?.level, 'critical');
  assert.match(trend.alert?.text ?? '', /3 сверки подряд/);
});

test('тренд: пустая история не поднимает ложный алерт', () => {
  const trend = ledgerTrend([], now);
  assert.equal(trend.runs, 0);
  assert.equal(trend.alert, null);
});

test('тренд: после коррекции зелёный не врёт про грязную историю', () => {
  const history = [
    run('2026-11-30T09:00:00.000Z', false, 2),
    run('2026-11-30T10:00:00.000Z', false, 2),
    run('2026-11-30T11:00:00.000Z', true),
  ];
  const trend = ledgerTrend(history, now);
  assert.equal(trend.consecutiveBad, 0);
  assert.equal(trend.alert?.level, 'warn');
  assert.match(trend.alert?.text ?? '', /2 из 3|коррекции/);
});
