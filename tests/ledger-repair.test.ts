import assert from 'node:assert/strict';
import test from 'node:test';
import { planLedgerRepair } from '../src/shared/ledger-repair.ts';

const base = { userId: 'u1', name: 'RewardTester', balance: 4172, ledger: 4252 };

test('коррекция леджера: разница идёт в леджер, баланс не меняется', () => {
  const result = planLedgerRepair(base, 'dev: строки прошлого стенда', '2026-12-01T10:00:00.000Z', 'abc');
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.plan.amount, -80);
  assert.equal(result.plan.balance, 4172);
  assert.match(result.plan.note, /^сверка: /);
  assert.match(result.plan.ref, /^repair:/);
});

test('коррекция леджера: причина обязательна и ограничена', () => {
  assert.equal(planLedgerRepair(base, 'мало', '2026-12-01T10:00:00.000Z', 'x').ok, false);
  const long = planLedgerRepair(base, 'а'.repeat(201), '2026-12-01T10:00:00.000Z', 'x');
  assert.equal(long.ok, false);
  if (!long.ok) assert.equal(long.code, 'reason_long');
});

test('коррекция леджера: сходящийся профиль не трогаем', () => {
  const result = planLedgerRepair({ ...base, ledger: 4172 }, 'ручная сверка после инцидента', '2026-12-01T10:00:00.000Z', 'x');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'balanced');
});
