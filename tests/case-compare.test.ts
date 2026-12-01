import assert from 'node:assert/strict';
import test from 'node:test';
import { compareCaseSimulations } from '../src/shared/case-compare.ts';
import type { CaseSimulation } from '../src/shared/catalog.ts';

function sim(patch: Partial<CaseSimulation>): CaseSimulation {
  return {
    rolls: 5000,
    price: 100,
    topName: 'AWP',
    topPrice: 1000,
    topChance: 2,
    topHits: 100,
    topObserved: 2,
    topChanceLow: 1.6,
    topChanceHigh: 2.4,
    topChanceMargin: 0.8,
    averageDrop: 94,
    medianMultiple: 0.8,
    p90Multiple: 2,
    lossRate: 60,
    profitRate: 40,
    best: null,
    worst: null,
    samples: [],
    ...patch,
  };
}

test('сравнение кейсов: ровнее тот, у кого выше медиана', () => {
  const result = compareCaseSimulations(
    { name: 'Текущий', rtp: 94, simulation: sim({ medianMultiple: 0.9, lossRate: 55 }) },
    { name: 'Шаблон', rtp: 94, simulation: sim({ medianMultiple: 0.7, lossRate: 65 }) },
  );
  assert.equal(result.lean, 'left');
  assert.match(result.title, /Текущий/);
  assert.match(result.verdict, /медиана/);
  assert.ok(result.reasons.some((line) => line.includes('RTP в пределах шума') || line.includes('RTP')));
});

test('сравнение кейсов: разница RTP важнее косметики', () => {
  const result = compareCaseSimulations(
    { name: 'Дешёвый', rtp: 91, simulation: sim({ medianMultiple: 0.9, lossRate: 52 }) },
    { name: 'Дорогой', rtp: 96, simulation: sim({ medianMultiple: 0.7, lossRate: 61 }) },
  );
  // Медиана перевешивает только при равенстве RTP; здесь явно указан RTP.
  assert.ok(result.reasons.some((line) => line.includes('RTP') && line.includes('п.п.')));
  assert.equal(result.deltas.rtpPp, -5);
});

test('сравнение кейсов: одинаковые наборы — tie', () => {
  const same = sim({});
  const result = compareCaseSimulations(
    { name: 'A', rtp: 94, simulation: same },
    { name: 'B', rtp: 94, simulation: same },
  );
  assert.equal(result.lean, 'tie');
  assert.match(result.title, /неразличимы/);
});

test('сравнение кейсов: два набора ниже цели не дают победителя', () => {
  const result = compareCaseSimulations(
    { name: 'A', rtp: 21, targetRtp: 94, simulation: sim({ medianMultiple: 0.9, lossRate: 55 }) },
    { name: 'B', rtp: 25, targetRtp: 94, simulation: sim({ medianMultiple: 0.7, lossRate: 65 }) },
  );
  assert.equal(result.lean, 'tie');
  assert.match(result.title, /ниже цели/);
});
