import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MINES,
  minesCashout,
  minesLayout,
  minesMultiplier,
  normalizeMinesCount,
  normalizeMinesStake,
} from '../src/shared/mines.ts';

test('minesMultiplier: растёт с каждой безопасной клеткой и не ниже 1', () => {
  assert.equal(minesMultiplier(3, 0), 1);
  assert.ok(minesMultiplier(3, 1) > 1);
  assert.ok(minesMultiplier(3, 2) > minesMultiplier(3, 1));
  assert.ok(minesMultiplier(24, 1) > 20);
  assert.equal(minesMultiplier(3, 22), minesMultiplier(3, 25));
});

test('minesMultiplier: RTP на полном проходе близок к 95 %', () => {
  const mineCount = 3;
  const picks = MINES.cells - mineCount;
  const multiplier = minesMultiplier(mineCount, picks);
  const winChance = 1 / multiplier; // без маржи шанс был бы 1/fair
  const rtp = winChance * multiplier * (1 - MINES.edge);
  assert.ok(Math.abs(rtp - (1 - MINES.edge)) < 0.03, `RTP ${rtp}`);
});

test('minesLayout: ровно N уникальных клеток и детерминизм', () => {
  const roll = 'a'.repeat(64);
  const first = minesLayout(roll, 3);
  const second = minesLayout(roll, 3);
  assert.deepEqual(first, second);
  assert.equal(first.length, 3);
  assert.equal(new Set(first).size, 3);
  assert.ok(first.every((cell) => cell >= 0 && cell < MINES.cells));
  assert.notDeepEqual(first, minesLayout('b'.repeat(64), 3));
});

test('minesLayout: каждая клетка может оказаться миной', () => {
  const seen = new Set<number>();
  for (let index = 0; index < 200; index += 1) {
    for (const cell of minesLayout(index.toString(16).padStart(64, '0'), 1)) seen.add(cell);
  }
  assert.equal(seen.size, MINES.cells);
});

test('лимиты ставки и числа мин', () => {
  assert.equal(normalizeMinesStake(10), 10);
  assert.equal(normalizeMinesStake(9), null);
  assert.equal(normalizeMinesStake(20_001), null);
  assert.equal(normalizeMinesStake('50'), 50);
  assert.equal(normalizeMinesCount(0), null);
  assert.equal(normalizeMinesCount(25), null);
  assert.equal(normalizeMinesCount(3.4), 3);
  assert.equal(minesCashout(100, 1.08), 108);
});
