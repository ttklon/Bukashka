import assert from 'node:assert/strict';
import test from 'node:test';
import {
  contractFactor,
  UPGRADE_MAX_CHANCE,
  UPGRADE_MIN_CHANCE,
  upgradeChance,
} from '../src/shared/economy.ts';

test('шанс апгрейда: комиссия, потолок и минимальный порог', () => {
  assert.equal(upgradeChance(100, 1000, 0), 0.1);
  assert.equal(upgradeChance(100, 1000, 0.05), 0.095);
  // Огромная ставка не даёт шанс выше потолка.
  assert.equal(upgradeChance(1_000_000, 100, 0), UPGRADE_MAX_CHANCE);
  // Слишком дорогая цель — шанс ниже минимума, сервер попросит добавить предметы.
  assert.equal(upgradeChance(1, 1_000_000, 0.05), null);
  assert.equal(upgradeChance(0, 100, 0), null);
  assert.equal(upgradeChance(100, 0, 0), null);
});

test('шанс апгрейда: границы комиссии не ломают формулу', () => {
  assert.equal(upgradeChance(1000, 1000, -1), UPGRADE_MAX_CHANCE);
  // Комиссия защищена от бессмысленных значений: больше 50% не вычитаем.
  assert.equal(upgradeChance(100, 1000, 2), 0.05);
  assert.ok(upgradeChance(100, 1000, 0.05)! > UPGRADE_MIN_CHANCE);
});

test('множитель раскладки лежит в вилке и растёт с роллом', () => {
  assert.equal(contractFactor(0, 0.6, 1.2), 0.6);
  assert.equal(contractFactor(1, 0.6, 1.2), 1.2);
  assert.ok(Math.abs(contractFactor(0.5, 0.6, 1.2) - 0.9) < 1e-12);
  assert.ok(contractFactor(0.25, 0.6, 1.2) < contractFactor(0.75, 0.6, 1.2));
  // Мусорные значения не выходят за границы.
  assert.equal(contractFactor(Number.NaN, 0.6, 1.2), 0.6);
  assert.equal(contractFactor(-5, 0.6, 1.2), 0.6);
  assert.equal(contractFactor(5, 0.6, 1.2), 1.2);
});
