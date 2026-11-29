import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeBase32, totp, verifyTotp } from '../src/server/totp.ts';

const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // '12345678901234567890' в Base32

test('Base32 декодируется в ASCII из примера RFC', () => {
  assert.equal(decodeBase32(SECRET).toString('utf8'), '12345678901234567890');
});

test('TOTP совпадает с векторами RFC 6238', () => {
  assert.equal(totp(SECRET, 59_000), '287082');
  assert.equal(totp(SECRET, 1_111_111_109_000), '081804');
});

test('проверка принимает текущий код и соседний шаг, отклоняет мусор', () => {
  const now = 1_700_000_000_000;
  const code = totp(SECRET, now);
  assert.ok(verifyTotp(SECRET, code, 1, now));
  assert.ok(verifyTotp(SECRET, totp(SECRET, now - 30_000), 1, now));
  assert.ok(!verifyTotp(SECRET, code, 1, now + 5 * 60_000));
  assert.ok(!verifyTotp(SECRET, '123', 1, now));
  assert.ok(!verifyTotp('', code, 1, now));
});
