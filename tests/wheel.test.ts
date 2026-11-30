import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WHEEL,
  WHEEL_SEGMENTS,
  WHEEL_WEIGHT_TOTAL,
  normalizeWheelStake,
  wheelAngle,
  wheelBaseRtp,
  wheelIndex,
  wheelPayout,
  wheelRtp,
  wheelSegments,
} from '../src/shared/wheel.ts';
import { hash256 } from '../src/shared/rng.ts';

test('wheel: веса покрывают диск, RTP 95 % при марже 5 %', () => {
  assert.equal(
    WHEEL_SEGMENTS.reduce((sum, segment) => sum + segment.weight, 0),
    WHEEL_WEIGHT_TOTAL,
  );
  assert.ok(Math.abs(wheelBaseRtp() - 0.95) < 1e-9, `base ${wheelBaseRtp()}`);
  assert.ok(Math.abs(wheelRtp(0.05) - 0.95) < 0.002, `rtp ${wheelRtp(0.05)}`);
  assert.ok(wheelRtp(0.1) > 0.89 && wheelRtp(0.1) < 0.901, `rtp 10 ${wheelRtp(0.1)}`);
  assert.ok(wheelRtp(0) > 0.99);
  assert.equal(wheelRtp(0.3) >= 0.69, true);
});

test('wheel: ставка нормализуется, выплата округляется до капли', () => {
  assert.equal(normalizeWheelStake(10), 10);
  assert.equal(normalizeWheelStake(20000), 20000);
  assert.equal(normalizeWheelStake(9), null);
  assert.equal(normalizeWheelStake(20001), null);
  assert.equal(normalizeWheelStake('abc'), null);
  assert.equal(normalizeWheelStake(100.6), 101);
  assert.equal(wheelPayout(100, 2.5), 250);
  assert.equal(wheelPayout(333, 1.5), 500);
  assert.equal(wheelPayout(100, 0), 0);
});

test('wheel: выбор сектора детерминирован и уважает границы весов', () => {
  assert.equal(wheelIndex('00000000'), 0);
  assert.equal(wheelIndex('ffffffff'), WHEEL_SEGMENTS.length - 1);
  for (let index = 0; index < 2000; index += 1) {
    const first = wheelIndex(hash256(`wheel:${index}`));
    assert.equal(first, wheelIndex(hash256(`wheel:${index}`)));
    assert.ok(first >= 0 && first < WHEEL_SEGMENTS.length);
  }
});

test('wheel: углы секторов складываются в полный круг', () => {
  const total = wheelAngle(WHEEL_SEGMENTS.length);
  assert.ok(Math.abs(total - 360) < 1e-9);
  assert.equal(wheelAngle(0), 0);
  assert.ok(wheelAngle(1) > 129 && wheelAngle(1) < 130);
});
