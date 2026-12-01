import assert from 'node:assert/strict';
import test from 'node:test';
import { CASE_TAGS, caseTagIds } from '../src/shared/case-tags.ts';
import { listCases } from '../src/shared/catalog.ts';

const item = (name: string) => ({ skin: { name } });

test('подборки: оружие, ножи и перчатки различаются', () => {
  assert.deepEqual(caseTagIds([item('AK-47 | Redline'), item('AWP | Asiimov')]), ['ak', 'awp']);
  assert.deepEqual(caseTagIds([item('★ M9 Bayonet | Night')]), ['knife']);
  assert.deepEqual(caseTagIds([item('★ Moto Gloves | Spearmint')]), ['gloves']);
  assert.deepEqual(caseTagIds([item('USP-S | Kill Confirmed'), item('M4A1-S | Printstream')]), ['m4', 'usp']);
  assert.deepEqual(caseTagIds([]), []);
});

test('подборки: теги есть у каталога и не дублируются', () => {
  const cases = listCases();
  assert.ok(cases.some((entry) => entry.tags?.includes('gloves')));
  assert.ok(cases.some((entry) => entry.tags?.includes('knife')));
  assert.ok(cases.some((entry) => entry.tags?.includes('ak')));
  for (const entry of cases) {
    assert.ok(Array.isArray(entry.tags));
    assert.equal(new Set(entry.tags).size, entry.tags?.length);
    for (const tag of entry.tags ?? []) {
      assert.ok(CASE_TAGS.some((known) => known.id === tag), `неизвестный тег ${tag}`);
    }
  }
});
