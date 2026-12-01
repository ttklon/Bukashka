import assert from 'node:assert/strict';
import test from 'node:test';
import { hexToUnit, newClientSeed, provableRoll } from '../src/shared/rng.ts';

/**
 * Идея 20k-прогона взята из открытого GunDone.case (MIT) и CaseForge (MIT):
 * проверяем не «красивый хеш», а распределение и воспроизводимость ролла.
 * Код собственный — импортирован только подход к тестированию.
 */
test('provably fair: 20 000 роллов равномерны и воспроизводимы', () => {
  const serverSeed = 'f'.repeat(64);
  const clientSeed = newClientSeed();
  const buckets = new Array(10).fill(0);
  let sum = 0;
  const total = 20_000;
  for (let nonce = 1; nonce <= total; nonce += 1) {
    const unit = hexToUnit(provableRoll(serverSeed, clientSeed, nonce, 'case:smoke'));
    assert.ok(unit >= 0 && unit < 1);
    sum += unit;
    buckets[Math.min(9, Math.floor(unit * 10))] += 1;
  }
  const mean = sum / total;
  assert.ok(Math.abs(mean - 0.5) < 0.01, `среднее ${mean.toFixed(4)}`);
  for (const [index, count] of buckets.entries()) {
    assert.ok(count > 1_800 && count < 2_200, `бакет ${index}: ${count}`);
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
