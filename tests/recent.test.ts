import assert from 'node:assert/strict';
import test from 'node:test';
import { addRecent, parseRecent, type RecentDrop } from '../src/web/lib/recent.ts';

const drop = (uid: string, price = 100): RecentDrop => ({
  uid,
  name: `AWP | ${uid}`,
  image: '',
  price,
  rarity: 'Covert',
  at: '2026-12-01T12:00:00.000Z',
});

test('недавние открытия: новые сверху, дубликаты схлопываются', () => {
  const list = addRecent([drop('a'), drop('b')], drop('c'));
  assert.deepEqual(list.map((entry) => entry.uid), ['c', 'a', 'b']);
  assert.deepEqual(addRecent(list, drop('a')).map((entry) => entry.uid), ['a', 'c', 'b']);
});

test('недавние открытия: лимит шесть и мусор не проходит', () => {
  let list: RecentDrop[] = [];
  for (const uid of ['1', '2', '3', '4', '5', '6', '7']) list = addRecent(list, drop(uid));
  assert.equal(list.length, 6);
  assert.deepEqual(list.map((entry) => entry.uid), ['7', '6', '5', '4', '3', '2']);

  assert.deepEqual(parseRecent(null), []);
  assert.deepEqual(parseRecent('{'), []);
  assert.deepEqual(parseRecent('{"uid":"a"}'), []);
  assert.deepEqual(parseRecent(JSON.stringify([{ ...drop('a'), price: '100' }])), []);
  assert.deepEqual(parseRecent(JSON.stringify([drop('a')])).map((entry) => entry.uid), ['a']);
});
