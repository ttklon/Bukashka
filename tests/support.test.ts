import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SUPPORT_MACROS,
  insertSupportMacro,
  normalizeSupportMacros,
  SUPPORT_MACRO_LIMIT,
} from '../src/shared/support.ts';

test('support: шаблоны нормализуются и не ломают админку', () => {
  const macros = normalizeSupportMacros([
    { id: ' KYC Docs ', label: '  Документы   KYC ', text: 'Первая строка\nВторая строка' },
    { id: 'kyc-docs', label: 'Дубль', text: 'не должен попасть' },
    { label: 'x', text: 'y' },
    null,
  ]);
  assert.equal(macros.length, 1);
  assert.equal(macros[0].id, 'kyc-docs');
  assert.equal(macros[0].label, 'Документы KYC');
  assert.match(macros[0].text, /Вторая строка/);
  assert.ok(normalizeSupportMacros('broken').length >= 6);
  assert.ok(normalizeSupportMacros(undefined).length >= 6);
  assert.ok(DEFAULT_SUPPORT_MACROS.length <= SUPPORT_MACRO_LIMIT);
});

test('support: вставка не затирает начатый ответ', () => {
  assert.equal(insertSupportMacro('', 'Текст'), 'Текст');
  assert.equal(insertSupportMacro('Привет', 'Текст'), 'Привет\n\nТекст');
  assert.equal(insertSupportMacro('Привет\n', ''), 'Привет');
});
