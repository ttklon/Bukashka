import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CaseItem, Skin } from '../src/shared/types.ts';
import { buildDemoReel, drawCaseItem } from '../src/shared/demo-draw.ts';

const skin = (id: string): Skin => ({
  id,
  name: id,
  image: `${id}.png`,
  rarity: 'Mil-Spec Grade',
  category: 'Rifle',
  collection: 'Test',
});

const item = (id: string, chance: number, price = 100): CaseItem => ({
  skin: skin(id),
  price,
  chance,
  tier: 'Mil-Spec Grade',
});

test('демо-ролл берёт предмет по весу шанса', () => {
  const common = item('common', 0.9);
  const rare = item('rare', 0.1);
  assert.equal(drawCaseItem([common, rare], () => 0)?.skin.id, 'common');
  assert.equal(drawCaseItem([common, rare], () => 0.95)?.skin.id, 'rare');
  assert.equal(drawCaseItem([common, rare], () => 0.999)?.skin.id, 'rare');
});

test('демо-лента всегда содержит победителя в предсказуемой позиции', () => {
  const contents = [item('a', 0.5), item('b', 0.5)];
  const winner = item('jackpot', 0.001);
  const { reel, winIndex } = buildDemoReel(contents, winner, 40, () => 0);
  assert.equal(reel.length, 40);
  assert.equal(winIndex, 24);
  assert.equal(reel[winIndex].skin.id, 'jackpot');
  assert.ok(reel.filter((entry) => entry.skin.id === 'jackpot').length === 1);
});

test('пустой кейс не ломает демо-ролл', () => {
  assert.equal(drawCaseItem([]), null);
});
