import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OVERLAY_SAFE_ZONES,
  OVERLAY_SOUND_GAP_MS,
  overlayChimeAllowed,
  overlayDrops,
  parseOverlayOptions,
} from '../src/shared/overlay.ts';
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
    mode: 'list',
    sound: false,
  });
  assert.deepEqual(parseOverlayOptions('?min=250&limit=99&label=%D0%9B%D0%98%D0%92%D0%95&title=0'), {
    min: 250,
    limit: 6,
    label: 'ЛИВЕ',
    title: false,
    layout: 'wide',
    mode: 'list',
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

test('оверлей: режим «последний дроп» сильнее лимита', () => {
  for (const query of ['?mode=last', '?mode=LATEST', '?mode=1', '?compact=1', '?mode=last&limit=6']) {
    const options = parseOverlayOptions(query);
    assert.equal(options.mode, 'last', query);
    assert.equal(options.limit, 1, query);
  }
  assert.equal(parseOverlayOptions('?mode=list&limit=4').mode, 'list');
  assert.equal(parseOverlayOptions('?mode=list&limit=4').limit, 4);
  assert.equal(parseOverlayOptions('?mode=compact').mode, 'list');
  assert.equal(parseOverlayOptions('?compact=1').sound, false);
});

test('оверлей: sound в режиме last не включается сам', () => {
  const options = parseOverlayOptions('?mode=last&sound=1');
  assert.equal(options.sound, true);
  assert.equal(options.limit, 1);
  assert.equal(parseOverlayOptions('?mode=last&sound=off').sound, false);
});

test('оверлей: последний дроп уважает min и берёт верхний элемент', () => {
  const list = [drop('a', 50), drop('b', 500), drop('c', 2_000)];
  assert.deepEqual(overlayDrops(list, { min: 0, limit: 6, mode: 'last' }).map((entry) => entry.id), ['a']);
  assert.deepEqual(overlayDrops(list, { min: 100, limit: 6, mode: 'last' }).map((entry) => entry.id), ['b']);
  assert.deepEqual(overlayDrops(list, { min: 3_000, limit: 6, mode: 'last' }), []);
  assert.deepEqual(overlayDrops(list, { min: 100, limit: 2, mode: 'list' }).map((entry) => entry.id), [
    'b',
    'c',
  ]);
});

test('оверлей: безопасные зоны 9:16 не пересекаются и оставляют центр', () => {
  const zones = OVERLAY_SAFE_ZONES.vertical;
  assert.ok(zones.top > 0 && zones.bottom > 0);
  assert.ok(zones.left > 0 && zones.right > 0);
  assert.ok(zones.top + zones.bottom < 0.6, 'по вертикали остаётся больше 40% кадра');
  assert.ok(zones.left + zones.right < 0.3, 'по горизонтали остаётся больше 70% кадра');
  assert.ok(zones.railStart > zones.top && zones.railStart < 1 - zones.bottom);
  assert.ok(zones.railWidth > 0 && zones.railWidth < 0.5);
  assert.ok(zones.railStart + zones.railWidth > 0.6, 'рельс доходит до низа кадра');
});

test('оверлей: звук не чаще раза в gap', () => {
  const now = 1_000_000;
  assert.equal(overlayChimeAllowed(0, now), true);
  assert.equal(overlayChimeAllowed(now - OVERLAY_SOUND_GAP_MS + 1, now), false);
  assert.equal(overlayChimeAllowed(now - OVERLAY_SOUND_GAP_MS, now), true);
  assert.equal(overlayChimeAllowed(now, now), false);
  assert.equal(overlayChimeAllowed(now, now, 0), true);
});

test('оверлей: показывает только дорогие дропы и не больше лимита', () => {
  const list = [drop('a', 50), drop('b', 500), drop('c', 2_000), drop('d', 100)];
  assert.deepEqual(overlayDrops(list, { min: 100, limit: 2 }).map((entry) => entry.id), ['b', 'c']);
  assert.deepEqual(overlayDrops(list, { min: 0, limit: 3 }).map((entry) => entry.id), ['a', 'b', 'c']);
  assert.deepEqual(overlayDrops([], { min: 0, limit: 3 }), []);
});
