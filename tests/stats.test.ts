import assert from 'node:assert/strict';
import test from 'node:test';
import { wilsonInterval } from '../src/shared/stats.ts';

test('Уилсон: интервал сжимается с ростом выборки', () => {
  const small = wilsonInterval(1, 1000);
  const large = wilsonInterval(10, 10_000);
  assert.ok(small.margin > large.margin);
  assert.ok(small.low <= 0.1 && small.high >= 0.1);
  assert.ok(large.low <= 0.1 && large.high >= 0.1);
});

test('Уилсон: крайние значения не выходят за 0–100', () => {
  const none = wilsonInterval(0, 5000);
  assert.equal(none.low, 0);
  assert.ok(none.high > 0 && none.high < 1);
  const all = wilsonInterval(5000, 5000);
  assert.equal(all.high, 100);
  assert.ok(all.low < 100);
  assert.deepEqual(wilsonInterval(0, 0), { low: 0, high: 100, margin: 100 });
});
