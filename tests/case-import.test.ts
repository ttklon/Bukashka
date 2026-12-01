import assert from 'node:assert/strict';
import test from 'node:test';
import { caseExportPayload, parseCaseCsv, parseCasesJson } from '../src/shared/case-import.ts';

test('CSV: заголовок, кавычки и точка с запятой', () => {
  const parsed = parseCaseCsv('itemId;name;case\nskin-a;"AK-47 | Redline";Ночь\nskin-b;AWP | Asiimov;Ночь\n');
  assert.equal(parsed.delimiter, ';');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].itemId, 'skin-a');
  assert.equal(parsed.rows[0].name, 'AK-47 | Redline');
  assert.deepEqual(parsed.cases, ['Ночь']);
});

test('CSV: без заголовка и с пустой строкой', () => {
  const parsed = parseCaseCsv('skin-a\n\nskin-b\n');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[1].line, 3);
});

test('CSV: название без id — понятная ошибка, а не молчаливый пропуск', () => {
  const parsed = parseCaseCsv('name\nAK-47 | Redline\n');
  assert.equal(parsed.rows.length, 0);
  assert.match(parsed.errors[0], /нет itemId/);
});

test('JSON: экспорт читается обратно и публикация сбрасывается в черновик', () => {
  const payload = caseExportPayload([{ name: 'Ночь', itemIds: ['a', 'b', 'a', 'c'], price: 30, published: true }]);
  const parsed = parseCasesJson(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.cases[0].itemIds, ['a', 'b', 'c']);
  assert.equal(parsed.cases[0].published, false);
});

test('JSON: лимиты и мусор не проходят', () => {
  const parsed = parseCasesJson(JSON.stringify({ cases: [{ name: 'x', itemIds: ['a'] }, null] }));
  assert.equal(parsed.cases.length, 0);
  assert.equal(parsed.errors.length, 2);
  const broken = parseCasesJson('{oops');
  assert.match(broken.errors[0], /JSON не разобран/);
});
