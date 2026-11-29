import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePrice } from '../src/shared/steam-price.ts';

test('цена Steam в рублях с запятой и пробелом', () => {
  assert.equal(parsePrice('1 299,00 ₽'), 1299);
  assert.equal(parsePrice('0,03 ₽'), 0.03);
  assert.equal(parsePrice('12,34 ₽'), 12.34);
});

test('цены с точкой и тысячами', () => {
  assert.equal(parsePrice('$1,234.56'), 1234.56);
  assert.equal(parsePrice('1.299,00 €'), 1299);
  assert.equal(parsePrice('1,299.00'), 1299);
  assert.equal(parsePrice('1.299'), 1299);
});

test('пустые и мусорные строки не дают цены', () => {
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice(undefined), null);
  assert.equal(parsePrice('—'), null);
  assert.equal(parsePrice('0'), null);
});
