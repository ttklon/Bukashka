import assert from 'node:assert/strict';
import test from 'node:test';
import { FIRST_CASE_GUARANTEE_PERCENT, firstCaseFloor, firstCaseGuarantee } from '../src/shared/first-case.ts';

test('первый кейс: порог — 100 % цены, округление до капли', () => {
  assert.equal(FIRST_CASE_GUARANTEE_PERCENT, 110);
  assert.equal(firstCaseFloor(100), 110);
  assert.equal(firstCaseFloor(45), 50);
  assert.equal(firstCaseFloor(0), 0);
  assert.equal(firstCaseFloor(-50), 0);
});

test('первый кейс: добирает разницу до порога', () => {
  assert.deepEqual(firstCaseGuarantee(100, 5), { percent: 110, floor: 110, amount: 105 });
  assert.deepEqual(firstCaseGuarantee(100, 0), { percent: 110, floor: 110, amount: 110 });
  assert.equal(firstCaseGuarantee(100, 110), null, 'ровно порог — доплаты нет');
  assert.equal(firstCaseGuarantee(100, 130), null);
  assert.equal(firstCaseGuarantee(100, 5, true), null, 'повторно не срабатывает');
  assert.equal(firstCaseGuarantee(0, 0), null);
});

test('первый кейс: кривые числа не ломают расчёт', () => {
  assert.deepEqual(firstCaseGuarantee(99.6, -10), { percent: 110, floor: 110, amount: 110 });
  assert.equal(firstCaseGuarantee(Number.NaN, 5), null);
  assert.equal(firstCaseGuarantee(100, Number.NaN)?.amount, 110);
  assert.equal(firstCaseGuarantee(1000, 0)?.amount, 160, 'защита ограничена 160 каплями');
});
