import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLINKO,
  PLINKO_TABLES,
  normalizePlinkoStake,
  plinkoMultiplier,
  plinkoPath,
  plinkoPayout,
} from '../src/shared/plinko.ts';
import { hash256 } from '../src/shared/rng.ts';

function binomial(rows: number, k: number) {
  let value = 1;
  for (let index = 0; index < k; index += 1) value = (value * (rows - index)) / (index + 1);
  return value / 2 ** rows;
}

test('plinko: таблицы дают RTP в коридоре 93–97 %', () => {
  for (const [risk, table] of Object.entries(PLINKO_TABLES)) {
    assert.equal(table.length, PLINKO.rows + 1);
    const ev = table.reduce((sum, multiplier, slot) => sum + multiplier * binomial(PLINKO.rows, slot), 0);
    assert.ok(ev >= 0.93 && ev <= 0.97, `${risk}: EV ${ev}`);
  }
});

test('plinko: путь детерминирован, слот совпадает с числом правых шагов', () => {
  const roll = 'f0e1d2c3b4a5968778695a4b3c2d1e0f'.repeat(4);
  const first = plinkoPath(roll);
  assert.deepEqual(first.path, plinkoPath(roll).path);
  assert.equal(first.path.length, PLINKO.rows);
  assert.equal(first.slot, first.path.filter((step) => step === 'right').length);
});

test('plinko: каждая сторона достижима, множители симметричны', () => {
  const slots = new Set<number>();
  for (let index = 0; index < 20_000; index += 1) {
    slots.add(plinkoPath(hash256(`plinko:${index}`)).slot);
  }
  assert.equal(slots.size, PLINKO.rows + 1);
  for (const table of Object.values(PLINKO_TABLES)) {
    assert.deepEqual(table, [...table].reverse());
  }
  assert.equal(plinkoMultiplier('medium', 0), PLINKO_TABLES.medium[0]);
  assert.equal(plinkoMultiplier('unknown', 6), PLINKO_TABLES.medium[6]);
});

test('plinko: маржа владельца масштабирует таблицу без поломки RTP', () => {
  for (const edge of [0, 0.05, 0.1, 0.2, 0.3]) {
    const table = PLINKO.rows ? Array.from({ length: PLINKO.rows + 1 }, (_, slot) => plinkoMultiplier('medium', slot, edge)) : [];
    const ev = table.reduce((sum, multiplier, slot) => sum + multiplier * binomial(PLINKO.rows, slot), 0);
    assert.ok(Math.abs(ev - (1 - edge)) < 0.01, `edge ${edge}: EV ${ev}`);
  }
  assert.equal(plinkoMultiplier('medium', 6, 0.05), 0.4);
  assert.ok(plinkoMultiplier('medium', 0, 0.15) < PLINKO_TABLES.medium[0]);
});

test('plinko: лимиты и выплата', () => {
  assert.equal(normalizePlinkoStake(10), 10);
  assert.equal(normalizePlinkoStake(9), null);
  assert.equal(normalizePlinkoStake(20_001), null);
  assert.equal(plinkoPayout(100, 1.54), 154);
  assert.equal(plinkoPayout(100, 0.48), 48);
});
