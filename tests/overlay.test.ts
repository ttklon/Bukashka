import assert from 'node:assert/strict';
import test from 'node:test';
import { overlayDrops, parseOverlayOptions } from '../src/shared/overlay.ts';
import type { DropEvent } from '../src/shared/types.ts';

const drop = (id: string, price: number): DropEvent => ({
  id,
  userName: 'Игрок',
  avatar: '',
  item: {
    id: `skin-${id}`,
    name: `AWP | ${id}`,
    image: '',
    rarity: 'Covert',
    category: 'Rifles',
    wear: 'Factory New',
    float: 0.01,
    price,
  },
  caseName: 'Кейс',
  at: '2026-11-30T12:00:00.000Z',
});

test('оверлей: параметры ограничены и не ломают подпись', () => {
  assert.deepEqual(parseOverlayOptions(''), {
    min: 0,
    limit: 3,
    label: 'BUBS DROP',
    title: true,
    layout: 'wide',
    sound: false,
  });
  assert.deepEqual(parseOverlayOptions('?min=250&limit=99&label=%D0%9B%D0%98%D0%92%D0%95&title=0'), {
    min: 250,
    limit: 6,
    label: 'ЛИВЕ',
    title: false,
    layout: 'wide',
    sound: false,
  });
  assert.equal(parseOverlayOptions('?layout=9%3A16').layout, 'vertical');
  assert.equal(parseOverlayOptions('?layout=vertical&sound=1').sound, true);
  assert.equal(parseOverlayOptions('?layout=shorts&sound=true').layout, 'vertical');
  assert.equal(parseOverlayOptions('?sound=off').sound, false);
  assert.equal(parseOverlayOptions('?min=-5&limit=0').min, 0);
  assert.equal(parseOverlayOptions('?limit=0').limit, 3);
  assert.equal(parseOverlayOptions('?label=' + 'x'.repeat(60)).label.length, 28);
});

test('оверлей: показывает только дорогие дропы и не больше лимита', () => {
  const list = [drop('a', 50), drop('b', 500), drop('c', 2_000), drop('d', 100)];
  assert.deepEqual(overlayDrops(list, { min: 100, limit: 2 }).map((entry) => entry.id), ['b', 'c']);
  assert.deepEqual(overlayDrops(list, { min: 0, limit: 3 }).map((entry) => entry.id), ['a', 'b', 'c']);
  assert.deepEqual(overlayDrops([], { min: 0, limit: 3 }), []);
});
