import assert from 'node:assert/strict';
import test from 'node:test';
import { caseMastery, CASE_RANKS } from '../src/shared/case-mastery.ts';

test('мастерство кейса: границы званий и прогресс', () => {
  assert.equal(caseMastery(0).title, CASE_RANKS[0]!.title);
  assert.equal(caseMastery(4).next?.left, 1);
  assert.equal(caseMastery(5).title, 'Разведчик');
  assert.equal(caseMastery(5).progress, 0);
  assert.equal(caseMastery(15).progress, 0.5);
  assert.equal(caseMastery(300).next, null);
  assert.equal(caseMastery(9999).progress, 1);
});

test('мастерство кейса: отрицательные и мусорные значения не ломают профиль', () => {
  assert.equal(caseMastery(-10).opens, 0);
  assert.equal(caseMastery(Number.NaN).opens, 0);
  assert.equal(caseMastery(12.9).opens, 12);
});
