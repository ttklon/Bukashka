import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexToUnit, hmac256, provableRoll } from '../src/shared/rng.ts';

test('ролл детерминирован для одинаковых входов', () => {
  const a = provableRoll('server-seed', 'client', 1, 'crate-1');
  const b = provableRoll('server-seed', 'client', 1, 'crate-1');
  assert.equal(a, b);
  assert.equal(a.length, 64);
});

test('смена nonce или контекста меняет ролл', () => {
  const base = provableRoll('s', 'c', 1, 'crate-1');
  assert.notEqual(base, provableRoll('s', 'c', 2, 'crate-1'));
  assert.notEqual(base, provableRoll('s', 'c', 1, 'crate-2'));
});

test('hexToUnit раскладывает байты в [0,1)', () => {
  assert.ok(hexToUnit('ffffffff' + '0'.repeat(56), 0) > 0.999);
  assert.ok(hexToUnit('ffffffff' + '0'.repeat(56), 0) < 1);
  assert.ok(hexToUnit('0'.repeat(64), 0) === 0);
  for (let i = 0; i < 1000; i += 1) {
    const roll = hmac256('seed', String(i));
    const unit = hexToUnit(roll, 0);
    assert.ok(unit >= 0 && unit < 1);
  }
});

test('распределение первого байта близко к равномерному', () => {
  const buckets = new Array(10).fill(0);
  const total = 20_000;
  for (let i = 0; i < total; i += 1) {
    const unit = hexToUnit(hmac256('seed', `nonce-${i}`), 0);
    buckets[Math.min(9, Math.floor(unit * 10))] += 1;
  }
  for (const bucket of buckets) {
    assert.ok(Math.abs(bucket / total - 0.1) < 0.01, `бакет ${bucket} выбивается из равномерности`);
  }
});
