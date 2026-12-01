import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CASE_RTP_TOLERANCE,
  evaluateCase,
  fitCasePrice,
  summariseCases,
} from '../src/shared/case-health.ts';

const base = { id: 'case', name: 'Кейс', basePrice: 100 };

test('case health: допуск, высокая и низкая маржа', () => {
  const ok = evaluateCase({ ...base, price: 106, ev: 100 }, 0.94);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.rtpPercent, 94.3);
  assert.equal(ok.label, 'в норме');

  const high = evaluateCase({ ...base, price: 88, ev: 100 }, 0.94);
  assert.equal(high.status, 'high');
  assert.ok(high.rtp > 0.94);

  const low = evaluateCase({ ...base, price: 130, ev: 100 }, 0.94);
  assert.equal(low.status, 'low');
  assert.ok(low.rtp < 0.94);

  const invalid = evaluateCase({ ...base, price: 0, ev: 100 }, 0.94);
  assert.equal(invalid.status, 'invalid');
});

test('case health: fit price даёт цель и не уходит ниже 25', () => {
  assert.equal(fitCasePrice(100, 0.94), 106);
  assert.equal(fitCasePrice(1000, 0.94), 1064);
  assert.equal(fitCasePrice(1, 0.94), 25);
  assert.equal(fitCasePrice(0, 0.94), 0);
  const fitted = fitCasePrice(1234, 0.92);
  const row = evaluateCase({ ...base, price: fitted, ev: 1234 }, 0.92);
  assert.ok(Math.abs(row.rtp - 0.92) < 0.01);
});

test('case health: сводка считает статусы и средние', () => {
  const rows = [
    evaluateCase({ ...base, id: 'a', price: 106, ev: 100 }, 0.94),
    evaluateCase({ ...base, id: 'b', price: 88, ev: 100 }, 0.94),
    evaluateCase({ ...base, id: 'c', price: 130, ev: 100 }, 0.94),
    evaluateCase({ ...base, id: 'd', price: 0, ev: 0 }, 0.94),
  ];
  const summary = summariseCases(rows, 0.94);
  assert.equal(summary.total, 4);
  assert.equal(summary.ok, 1);
  assert.equal(summary.high, 1);
  assert.equal(summary.low, 1);
  assert.equal(summary.invalid, 1);
  assert.equal(summary.targetRtp, 94);
  assert.ok(summary.averageRtp > 90 && summary.averageRtp < 100);
  assert.ok(CASE_RTP_TOLERANCE > 0);
});
