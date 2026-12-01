import assert from 'node:assert/strict';
import test from 'node:test';
import { summariseOgHistory, type OgRun } from '../src/shared/og-history.ts';

const run = (at: string, patch: Partial<OgRun> = {}): OgRun => ({
  id: at,
  at,
  scope: 'all',
  checked: 10,
  average: 98,
  below90: 0,
  failed: 0,
  worstPath: '/',
  worstScore: 98,
  durationMs: 20,
  source: 'auto',
  ...patch,
});

const now = Date.parse('2026-12-02T12:00:00.000Z');

test('OG: пустая история просит первый прогон', () => {
  const summary = summariseOgHistory([], now);
  assert.equal(summary.alert.level, 'info');
  assert.equal(summary.runs, 0);
});

test('OG: свежий зелёный прогон считается нормой', () => {
  const summary = summariseOgHistory([run('2026-12-02T10:00:00.000Z')], now);
  assert.equal(summary.alert.level, 'ok');
  assert.equal(summary.staleHours, 2);
});

test('OG: 48 часов без проверки — amber', () => {
  const summary = summariseOgHistory([run('2026-11-30T10:00:00.000Z')], now);
  assert.equal(summary.alert.level, 'amber');
  assert.match(summary.alert.text, /50 ч/);
});

test('OG: замечания последнего прогона важнее возраста', () => {
  const summary = summariseOgHistory([run('2026-12-02T11:00:00.000Z', { failed: 2, worstPath: '/case/x', worstScore: 60 })], now);
  assert.equal(summary.alert.level, 'amber');
  assert.match(summary.alert.text, /2 страниц/);
});

test('OG: падение среднего на 5 пунктов ловится в тренде', () => {
  const summary = summariseOgHistory(
    [run('2026-12-02T09:00:00.000Z', { average: 100 }), run('2026-12-02T11:00:00.000Z', { average: 94 })],
    now,
  );
  assert.equal(summary.delta, -6);
  assert.equal(summary.alert.level, 'amber');
});
