import assert from 'node:assert/strict';
import test from 'node:test';
import { csvCell, csvText } from '../src/shared/csv.ts';

test('CSV: формулы экранируются табом, числа остаются числами', () => {
  assert.equal(csvCell('=1+1'), '"\t=1+1"');
  assert.equal(csvCell('+7 999'), '"\t+7 999"');
  assert.equal(csvCell('-100'), '"\t-100"');
  assert.equal(csvCell('@user'), '"\t@user"');
  assert.equal(csvCell(-100), '-100');
  assert.equal(csvCell(0), '0');
});

test('CSV: кавычки, разделители и переводы строк', () => {
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell('a";b'), '"a"";b"');
  assert.equal(csvCell('a\nb'), '"a\nb"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
});

test('CSV: BOM, CRLF и конец строки', () => {
  const csv = csvText([
    ['имя', 'сумма'],
    ['=злой', -50],
  ]);
  assert.equal(csv, '\uFEFFимя;сумма\r\n"\t=злой";-50\r\n');
});
