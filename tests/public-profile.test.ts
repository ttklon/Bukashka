import assert from 'node:assert/strict';
import test from 'node:test';
import { publicProfilePath } from '../src/shared/public-profile.ts';

test('ссылка на витрину кодирует id и живёт в /u/', () => {
  assert.equal(publicProfilePath('abc-123'), '/u/abc-123');
  assert.equal(publicProfilePath('a/b c'), '/u/a%2Fb%20c');
});
