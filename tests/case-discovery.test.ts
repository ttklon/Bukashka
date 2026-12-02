import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CASE_ART_OVERRIDES, caseRiskOf, listCases } from '../src/shared/catalog.ts';

test('риск кейса: кратность топ-дропа и три уровня', () => {
  assert.deepEqual(caseRiskOf(100, 3000), { multiplier: 30, level: 'low' });
  assert.deepEqual(caseRiskOf(100, 9000), { multiplier: 90, level: 'mid' });
  assert.deepEqual(caseRiskOf(50, 20_000), { multiplier: 400, level: 'high' });
  assert.equal(caseRiskOf(0, 100).multiplier, 0);
});

test('у каждого кейса есть риск и он согласован с ценой', () => {
  for (const entry of listCases()) {
    assert.ok(entry.risk, `${entry.name}: нет риска`);
    assert.ok(entry.risk.multiplier > 0, `${entry.name}: ${entry.risk.multiplier}`);
    assert.ok(['low', 'mid', 'high'].includes(entry.risk.level), `${entry.name}: ${entry.risk.level}`);
  }
});

test('свои обложки существуют и не подменяют чужие кейсы', () => {
  assert.ok(Object.keys(CASE_ART_OVERRIDES).length >= 16);
  const ids = new Set(listCases().map((entry) => entry.id));
  for (const [id, path] of Object.entries(CASE_ART_OVERRIDES)) {
    assert.ok(ids.has(id), `${id}: кейса нет в каталоге`);
    assert.ok(path.startsWith('/art/cases/'), `${id}: ${path}`);
    const file = fileURLToPath(new URL(`../public${path}`, import.meta.url));
    assert.ok(existsSync(file), `${id}: файла ${path} нет`);
  }
  const replaced = listCases().filter((entry) => entry.image.startsWith('/art/cases/'));
  assert.equal(replaced.length, Object.keys(CASE_ART_OVERRIDES).length);
});
