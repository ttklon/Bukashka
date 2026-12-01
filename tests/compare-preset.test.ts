import assert from 'node:assert/strict';
import test from 'node:test';
import { planComparePreset } from '../src/shared/compare-preset.ts';

const at = '2026-12-01T10:00:00.000Z';

test('пресет сравнения: нормализует названия и предметы', () => {
  const planned = planComparePreset(
    {
      name: '  Дешёвый   вход ',
      leftName: 'Текущий',
      leftItemIds: ['a', 'b', 'c', 'a'],
      rightItemIds: ['d', 'e', 'f'],
      price: '120',
      rolls: 9999,
      seed: 'demo',
    },
    at,
    'admin',
    'cmp-1',
  );
  assert.ok(planned.ok);
  if (!planned.ok) return;
  assert.equal(planned.preset.name, 'Дешёвый вход');
  assert.deepEqual(planned.preset.leftItemIds, ['a', 'b', 'c']);
  assert.equal(planned.preset.price, 120);
  assert.equal(planned.preset.rolls, 9999);
});

test('пресет сравнения: три предмета обязательны с каждой стороны', () => {
  const planned = planComparePreset(
    { name: 'Пара', leftItemIds: ['a'], rightItemIds: ['b', 'c', 'd'] },
    at,
    'admin',
    'cmp-2',
  );
  assert.equal(planned.ok, false);
  if (planned.ok) return;
  assert.equal(planned.code, 'items_required');
});

test('пресет сравнения: пустое имя отклоняется', () => {
  const planned = planComparePreset(
    { name: ' x ', leftItemIds: ['a', 'b', 'c'], rightItemIds: ['d', 'e', 'f'] },
    at,
    'admin',
    'cmp-3',
  );
  assert.equal(planned.ok, false);
});

test('пресет сравнения: прокрутки зажаты в безопасный диапазон', () => {
  const low = planComparePreset(
    { name: 'Низ', leftItemIds: ['a', 'b', 'c'], rightItemIds: ['d', 'e', 'f'], rolls: 1 },
    at,
    'admin',
    'cmp-4',
  );
  const high = planComparePreset(
    { name: 'Верх', leftItemIds: ['a', 'b', 'c'], rightItemIds: ['d', 'e', 'f'], rolls: 99_999 },
    at,
    'admin',
    'cmp-5',
  );
  assert.ok(low.ok && high.ok);
  if (!low.ok || !high.ok) return;
  assert.equal(low.preset.rolls, 1_000);
  assert.equal(high.preset.rolls, 20_000);
});
