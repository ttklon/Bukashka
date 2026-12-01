import assert from 'node:assert/strict';
import test from 'node:test';
import { csvCell, csvText } from '../src/shared/csv.ts';

test('CSV: формула в текстовой ячейке обезврежена табом', () => {
  assert.equal(csvCell('=1+2'), '"\t=1+2"');
  assert.equal(csvCell('+7 900'), '"\t+7 900"');
  assert.equal(csvCell('@user'), '"\t@user"');
  assert.equal(csvCell('＝1+2'), '"\t＝1+2"');
});

test('CSV: отрицательное число остаётся числом', () => {
  assert.equal(csvCell(-5150), '-5150');
  assert.equal(csvCell(0), '0');
});

test('CSV: разделитель, кавычки и переносы экранируются', () => {
  assert.equal(csvCell('Иван; Петров'), '"Иван; Петров"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.match(csvText([['имя', 'сумма'], ['=cmd', -5]]), /^\uFEFFимя;сумма\r\n"\t=cmd";-5\r\n$/);
});
