import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { test } from 'node:test';
import { drawItem, listCases, rawCase } from '../src/shared/catalog.ts';
import { TIER_WEIGHTS, pickCaseItem, pickTier, unitFromHex, wearFromFloat } from '../src/shared/provable.ts';
import { hmac256 } from '../src/shared/rng.ts';

const rolls = [
  '00000000' + '00000000' + '0000000000000000',
  'cccccccc' + '11111111' + '2222222222222222',
  'ffffffff' + 'ffffffff' + 'ffffffffffffffff',
  '5f3a91c2' + '7b0d4e11' + '0011223344556677',
];

test('клиентский пересчёт совпадает с серверным drawItem', () => {
  const caseId = listCases()[0]?.id;
  assert.ok(caseId);
  const record = rawCase(caseId);
  assert.ok(record);
  for (const roll of rolls) {
    for (const float of [0.01, 0.5, 0.99]) {
      const server = drawItem(record, roll, float);
      const pick = pickCaseItem(record.contents, roll);
      assert.ok(pick);
      assert.equal(server.id, pick.skin.id);
      assert.equal(server.rarity, pick.tier);
      assert.equal(server.wear, wearFromFloat(Math.min(0.9999, Math.max(0.0001, float))));
    }
  }
});

test('полосы редкости и float на границах', () => {
  assert.equal(wearFromFloat(0.0699), 'Factory New');
  assert.equal(wearFromFloat(0.07), 'Minimal Wear');
  assert.equal(wearFromFloat(0.15), 'Field-Tested');
  assert.equal(wearFromFloat(0.45), 'Battle-Scarred');
  assert.ok(Math.abs(unitFromHex('ffffffff', 0) - 1) < 1e-9);
  assert.equal(unitFromHex('00000000', 0), 0);

  const caseId = listCases()[0]?.id as string;
  const record = rawCase(caseId);
  assert.ok(record);
  const low = pickTier(record.contents, '00000000ffffffff');
  const high = pickTier(record.contents, 'ffffffffffffffff');
  assert.notEqual(low, high);
});

test('веса редкостей — собственные и нормируются на неполном кейсе', () => {
  const total = TIER_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `сумма весов ${total}`);
  assert.deepEqual(
    TIER_WEIGHTS.map((entry) => entry.weight),
    [0.8, 0.155, 0.034, 0.008, 0.003],
  );

  const caseId = listCases()[0]?.id as string;
  const record = rawCase(caseId);
  assert.ok(record);
  const partial = record.contents.filter((item) => item.tier === 'Mil-Spec Grade' || item.tier === 'Covert');
  assert.ok(partial.some((item) => item.tier === 'Covert'));
  // Раньше «хвост» ролла выше суммы сырых весов возвращал первый тир.
  assert.equal(pickTier(partial, 'ffffffffffffffff'), 'Covert');
});

test('Web Crypto HMAC в браузере даёт тот же roll, что и сервер', async () => {
  const key = 'a'.repeat(64);
  const message = 'client123' + ':' + 7 + ':crate-4011';
  const encoder = new TextEncoder();
  const cryptoKey = await webcrypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await webcrypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
  const hex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  assert.equal(hex, hmac256(key, message));
});
