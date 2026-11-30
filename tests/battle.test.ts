import assert from 'node:assert/strict';
import test from 'node:test';
import { battleReveal, battleRevealLeft } from '../src/shared/battle.ts';

const FINISH = '2026-01-01T00:00:00.000Z';
const START = new Date(FINISH).getTime();

test('раскладка открывает по одному игроку за шаг', () => {
  assert.equal(battleReveal(FINISH, 4, 1000, START).revealed, 1);
  assert.equal(battleReveal(FINISH, 4, 1000, START + 999).revealed, 1);
  assert.equal(battleReveal(FINISH, 4, 1000, START + 1000).revealed, 2);
  assert.equal(battleReveal(FINISH, 4, 1000, START + 2500).revealed, 3);
  const done = battleReveal(FINISH, 4, 1000, START + 4000);
  assert.equal(done.revealed, 4);
  assert.equal(done.done, true);
  assert.equal(done.current, null);
});

test('до финала и без финала никто не раскрыт', () => {
  assert.deepEqual(
    { ...battleReveal(FINISH, 2, 1000, START - 500) },
    { revealed: 0, total: 2, current: null, done: false, elapsedMs: 0 },
  );
  assert.equal(battleReveal(null, 2, 1000, START).revealed, 0);
  assert.equal(battleReveal(FINISH, 0, 1000, START).revealed, 0);
});

test('шаг 0 раскрывает всё сразу, лишние роли не выходят за места', () => {
  const instant = battleReveal(FINISH, 3, 0, START);
  assert.equal(instant.revealed, 3);
  assert.equal(instant.done, true);
  assert.equal(battleReveal(FINISH, 3, 0, START - 1).revealed, 0);
  assert.equal(battleReveal(FINISH, 3, 500, START + 60_000).revealed, 3);
});

test('остаток времени до полного вскрытия', () => {
  assert.equal(battleRevealLeft(FINISH, 4, 1000, START), 4000);
  assert.equal(battleRevealLeft(FINISH, 4, 1000, START + 1500), 2500);
  assert.equal(battleRevealLeft(FINISH, 4, 1000, START + 5000), 0);
  assert.equal(battleRevealLeft(null, 4, 1000, START), 0);
});
