import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignExperiment,
  buildExperimentReport,
  experimentBucket,
  FTD_EXPERIMENT,
  type ExperimentUserRow,
} from '../src/shared/experiments.ts';

const row = (userId: string, variant: string, firstDeposit = 0, tickets = 0, bonus = 0): ExperimentUserRow => ({
  userId,
  variant,
  exposedAt: '2026-11-20T10:00:00.000Z',
  firstDeposit,
  bonus,
  tickets,
  blocked: false,
});

test('эксперимент: назначение стабильно и покрывает обе группы', () => {
  const buckets = new Set<string>();
  for (let index = 0; index < 200; index += 1) {
    const first = assignExperiment(`user-${index}`);
    const again = assignExperiment(`user-${index}`);
    assert.equal(first, again);
    buckets.add(first);
  }
  assert.deepEqual([...buckets].sort(), ['clear', 'control']);
  assert.ok(experimentBucket('abc', 'ftd_nudge_v1') >= 0);
});

test('эксперимент: мало данных — не раскатываем', () => {
  const rows = Array.from({ length: 20 }, (_, index) => row(`a-${index}`, 'control', index % 3 === 0 ? 1000 : 0));
  rows.push(...Array.from({ length: 20 }, (_, index) => row(`b-${index}`, 'clear', 1000)));
  const report = buildExperimentReport(rows);
  assert.equal(report.decision, 'insufficient');
  assert.equal(report.sampleReady, false);
  assert.equal(report.remaining, 80);
  assert.match(report.reason, /100/);
});

test('эксперимент: рост конверсии без гардрейлов — раскатка', () => {
  const rows = [
    ...Array.from({ length: 120 }, (_, index) => row(`a-${index}`, 'control', index < 12 ? 1000 : 0)),
    ...Array.from({ length: 120 }, (_, index) => row(`b-${index}`, 'clear', index < 24 ? 1500 : 0, index < 2 ? 1 : 0, 100)),
  ];
  const report = buildExperimentReport(rows);
  const control = report.groups.find((group) => group.variant === 'control')!;
  const clear = report.groups.find((group) => group.variant === 'clear')!;
  assert.equal(control.conversion, 10);
  assert.equal(clear.conversion, 20);
  assert.equal(clear.averageFirstDeposit, 1500);
  assert.equal(clear.bonusCost, 12000);
  assert.equal(report.upliftPp, 10);
  assert.equal(report.sampleReady, true);
  assert.equal(report.remaining, 0);
  assert.equal(report.decision, 'ship');
  assert.equal(FTD_EXPERIMENT.variants.length, 2);
});

test('эксперимент: гардрейл по тикетам останавливает вариант', () => {
  const rows = [
    ...Array.from({ length: 120 }, (_, index) => row(`a-${index}`, 'control', 1000, 0)),
    ...Array.from({ length: 120 }, (_, index) => row(`b-${index}`, 'clear', 1000, index < 20 ? 1 : 0)),
  ];
  const report = buildExperimentReport(rows);
  assert.equal(report.decision, 'stop');
  assert.match(report.reason, /Гардрейлы/);
});
