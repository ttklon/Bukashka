import assert from 'node:assert/strict';
import test from 'node:test';
import { validateOwnPageUrl } from '../src/shared/og-fetch.ts';

const allowed = ['https://bubs.example', 'http://127.0.0.1:3000'];

test('OG-загрузка: свой origin и публичный путь разрешены', () => {
  const result = validateOwnPageUrl('https://bubs.example/case/crate-4061?x=1', allowed);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.origin, 'https://bubs.example');
    assert.equal(result.path, '/case/crate-4061');
  }
});

test('OG-загрузка: чужой домен, подделка суффикса и IP отклоняются', () => {
  for (const url of [
    'https://bubs.example.evil.com/',
    'https://169.254.169.254/latest/meta-data/',
    'file:///etc/passwd',
    'https://user:pass@bubs.example/',
  ]) {
    const result = validateOwnPageUrl(url, allowed);
    assert.equal(result.ok, false, url);
  }
});

test('OG-загрузка: служебные пути не проксируем', () => {
  for (const path of ['/api/me', '/admin', '/overlay?x=1']) {
    const result = validateOwnPageUrl(`https://bubs.example${path}`, allowed);
    assert.equal(result.ok, false, path);
  }
});

test('OG-загрузка: dev-origin с портом работает только при точном совпадении', () => {
  assert.equal(validateOwnPageUrl('http://127.0.0.1:3000/games', allowed).ok, true);
  assert.equal(validateOwnPageUrl('http://127.0.0.1:6379/', allowed).ok, false);
});
