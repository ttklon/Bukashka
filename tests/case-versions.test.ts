import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CASE_REVISION_LIMIT,
  duplicateName,
  findRevision,
  makeRevision,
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
