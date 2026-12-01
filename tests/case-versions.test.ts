import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CASE_REVISION_LIMIT,
  duplicateName,
  findRevision,
  makeRevision,
  planRollback,
  pushRevision,
} from '../src/shared/case-versions.ts';

const source = { name: 'Ночная смена', itemIds: ['a', 'b', 'c'], price: 30, published: true };

test('версии: снимок копирует предметы и не даёт менять исходник', () => {
  const revision = makeRevision(source, '2026-11-30T10:00:00.000Z', 'rev-1');
  source.itemIds.push('d');
  assert.deepEqual(revision.itemIds, ['a', 'b', 'c']);
  assert.equal(revision.published, true);
  assert.equal(revision.price, 30);
});

test('версии: лимит хвоста и поиск по id', () => {
  let revisions = [];
  for (let index = 0; index < CASE_REVISION_LIMIT + 5; index += 1) {
    revisions = pushRevision(revisions, { ...source, price: index }, '2026-11-30T10:00:00.000Z', `rev-${index}`);
  }
  assert.equal(revisions.length, CASE_REVISION_LIMIT);
  assert.equal(findRevision(revisions, 'rev-0'), null);
  assert.equal(findRevision(revisions, `rev-${CASE_REVISION_LIMIT + 4}`)?.price, CASE_REVISION_LIMIT + 4);
});

test('версии: имя копии влезает в лимит', () => {
  assert.equal(duplicateName('Кейс'), 'Кейс (копия)');
  const long = duplicateName('а'.repeat(48));
  assert.ok(long.length <= 48);
  assert.match(long, /\(копия\)$/);
});

test('версии: rollback возвращает цену и состав, но публикует только черновик', () => {
  const current = { name: 'Текущий', itemIds: ['a', 'b', 'c'], price: 30, published: true };
  const revision = { ...makeRevision({ name: 'Старый', itemIds: ['x', 'y', 'z'], price: 250, published: true }, '2026-11-29T10:00:00.000Z', 'rev-9') };
  const plan = planRollback({ ...current, revisions: [] }, revision, '2026-11-30T10:00:00.000Z', 'rev-10');
  assert.equal(plan.price, 250);
  assert.equal(plan.published, false);
  assert.deepEqual(plan.itemIds, ['x', 'y', 'z']);
  assert.equal(plan.revisions.length, 1);
  assert.equal(plan.revisions[0].price, 30, 'текущая цена сохраняется в истории');
  revision.itemIds.push('w');
  assert.deepEqual(plan.itemIds, ['x', 'y', 'z'], 'план не делит массив с версией');
});

test('версии: цена в rollback не уходит за границы', () => {
  const revision = makeRevision({ name: 'Кейс', itemIds: ['a', 'b', 'c'], price: 0, published: false }, '2026-11-30T10:00:00.000Z', 'rev-1');
  const plan = planRollback({ name: 'Кейс', itemIds: ['a', 'b', 'c'], price: 99, published: true }, { ...revision, price: Number.NaN }, '2026-11-30T11:00:00.000Z', 'rev-2');
  assert.equal(plan.price, 0);
  assert.equal(plan.published, false);
});
