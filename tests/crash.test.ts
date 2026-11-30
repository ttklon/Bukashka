import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CRASH,
  crashMsFor,
  crashMultiplierAt,
  crashPayout,
  crashPointFromHex,
  normalizeCrashStake,
} from '../src/shared/crash.ts';

test('множитель краша растёт и стартует с 1', () => {
  assert.equal(crashMultiplierAt(0), 1);
  assert.equal(crashMultiplierAt(-100), 1);
  assert.equal(crashMultiplierAt(crashMsFor(2)), 2);
  assert.ok(crashMultiplierAt(30_000) > crashMultiplierAt(10_000));
});

test('точка краша ограничена и учитывает маржу', () => {
  assert.equal(crashPointFromHex('00000000'), CRASH.maxMultiplier);
  assert.equal(crashPointFromHex('ffffffff'), 1);
  const fair = crashPointFromHex('3fffffff', 0);
  const withEdge = crashPointFromHex('3fffffff', 0.05);
  assert.ok(withEdge < fair);
  assert.ok(withEdge >= 1);
});

test('выплата и валидация ставки', () => {
  assert.equal(crashPayout(100, 1.9), 190);
  assert.equal(crashPayout(100, 1), 0);
  assert.equal(normalizeCrashStake(10), 10);
  assert.equal(normalizeCrashStake(9), null);
  assert.equal(normalizeCrashStake(20_001), null);
});
