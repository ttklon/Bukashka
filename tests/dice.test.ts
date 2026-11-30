import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DICE,
  diceMultiplier,
  dicePayout,
  diceRoll,
  diceThreshold,
  diceWin,
  normalizeDiceChance,
  normalizeDiceDirection,
} from '../src/shared/dice.ts';
import { hash256 } from '../src/shared/rng.ts';

test('dice: лимиты шанса и ставки', () => {
  assert.equal(normalizeDiceChance(2), 2);
  assert.equal(normalizeDiceChance(95), 95);
  assert.equal(normalizeDiceChance(1), null);
  assert.equal(normalizeDiceChance(96), null);
  assert.equal(normalizeDiceChance(49.6), 50);
  assert.equal(normalizeDiceDirection('over'), 'over');
  assert.equal(normalizeDiceDirection('что-то'), 'under');
});

test('dice: RTP близок к 95 % на всём диапазоне шансов', () => {
  for (let chance = DICE.minChance; chance <= DICE.maxChance; chance += 1) {
    const rtp = (chance / 100) * diceMultiplier(chance);
    assert.ok(rtp > 0.94 && rtp < 0.951, `chance ${chance}: RTP ${rtp}`);
  }
  assert.equal(diceMultiplier(95), 1);
  assert.equal(diceMultiplier(50), 1.9);
});

test('dice: границы и исход согласованы', () => {
  assert.equal(diceThreshold('under', 30), 30);
  assert.equal(diceThreshold('over', 30), 70);
  assert.equal(diceWin('under', 30, 29.99), true);
  assert.equal(diceWin('under', 30, 30), false);
  assert.equal(diceWin('over', 30, 70), true);
  assert.equal(diceWin('over', 30, 69.99), false);
  assert.equal(dicePayout(100, 50), 190);
  assert.equal(dicePayout(100, 95), 100);
});

test('dice: маржа владельца меняет множитель, но не шанс', () => {
  assert.equal(diceMultiplier(50, 0), 2);
  assert.equal(diceMultiplier(50, 0.1), 1.8);
  assert.equal(dicePayout(100, 50, 0.1), 180);
  assert.ok(diceMultiplier(50, 0.3) < diceMultiplier(50, 0.05));
});

test('dice: ролл детерминирован и лежит в 0–99.99', () => {
  for (let index = 0; index < 500; index += 1) {
    const roll = diceRoll(hash256(`dice:${index}`));
    assert.ok(roll >= 0 && roll <= 99.99, `roll ${roll}`);
    assert.equal(roll, diceRoll(hash256(`dice:${index}`)));
  }
  assert.equal(diceRoll('00000000'), 0);
  assert.equal(diceRoll('ffffffff'), 99.99);
});
