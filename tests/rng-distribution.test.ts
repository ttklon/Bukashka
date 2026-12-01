import assert from 'node:assert/strict';
import test from 'node:test';
import { hexToUnit, provableRoll } from '../src/shared/rng.ts';
import { wilsonInterval } from '../src/shared/stats.ts';

/**
 * Идея 20k-прогона взята из открытого GunDone.case (MIT) и CaseForge (MIT):
 * проверяем не «красивый хеш», а распределение и воспроизводимость ролла.
 * Код собственный — импортирован только подход к тестированию.
 */
test('provably fair: 100 000 роллов равномерны, интервал Уилсона и воспроизводимость', () => {
  const serverSeed = 'f'.repeat(64);
  const clientSeed = 'distribution-seed-001';
  const buckets = new Array(10).fill(0);
  let sum = 0;
  const total = 100_000;
  for (let nonce = 1; nonce <= total; nonce += 1) {
    const unit = hexToUnit(provableRoll(serverSeed, clientSeed, nonce, 'case:smoke'));
    assert.ok(unit >= 0 && unit < 1);
    sum += unit;
    buckets[Math.min(9, Math.floor(unit * 10))] += 1;
  }
  const mean = sum / total;
  assert.ok(Math.abs(mean - 0.5) < 0.005, `среднее ${mean.toFixed(5)}`);
  for (const [index, count] of buckets.entries()) {
    assert.ok(count > 9_000 && count < 11_000, `бакет ${index}: ${count}`);
    // Ожидаемые 10 % должны попадать в 95 %-интервал наблюдения, а не наоборот.
    const interval = wilsonInterval(count, total);
    assert.ok(interval.low <= 10 && interval.high >= 10, `бакет ${index}: ${interval.low}–${interval.high}%`);
  }
  assert.equal(
    provableRoll(serverSeed, clientSeed, 42, 'case:smoke'),
    provableRoll(serverSeed, clientSeed, 42, 'case:smoke'),
  );
  assert.notEqual(
    provableRoll(serverSeed, clientSeed, 42, 'case:smoke'),
    provableRoll(serverSeed, clientSeed, 43, 'case:smoke'),
  );
});
