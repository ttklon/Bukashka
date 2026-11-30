import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cryptoToRub, rubToCrypto, sameCryptoAmount } from '../src/shared/crypto.ts';

test('рубли в USDT по курсу', () => {
  assert.equal(rubToCrypto(1000, 90), 11.111111);
  assert.equal(rubToCrypto(100, 90), 1.111111);
  assert.equal(rubToCrypto(0, 90), 0);
  assert.equal(rubToCrypto(1000, 0), 0);
});

test('USDT обратно в рубли', () => {
  assert.equal(cryptoToRub(11.111111, 90), 1000);
  assert.equal(cryptoToRub(-1, 90), 0);
});

test('допуск сверки криптосчёта', () => {
  assert.equal(sameCryptoAmount(11.111111, 11.1111111), true);
  assert.equal(sameCryptoAmount(11.111111, 11.12), false);
});
