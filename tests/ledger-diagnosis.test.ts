import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnoseLedgerGap, summariseLedgerCauses } from '../src/shared/ledger-diagnosis.ts';

test('диагноз: нет строк леджера', () => {
  const diagnosis = diagnoseLedgerGap({ balance: 500, ledger: 0, entries: [] });
  assert.equal(diagnosis.code, 'no_ledger');
  assert.equal(diagnosis.amount, 500);
});

test('диагноз: вступительный остаток виден по backfill', () => {
  const diagnosis = diagnoseLedgerGap({
    balance: 500,
    ledger: 400,
    entries: [{ kind: 'adjust', amount: 400, ref: 'backfill', note: 'вступительный остаток' }],
  });
  assert.equal(diagnosis.code, 'opening_balance');
  assert.equal(diagnosis.confidence, 'high');
});

test('диагноз: бонус в истории без строки леджера', () => {
  const diagnosis = diagnoseLedgerGap({
    balance: 300,
    ledger: 200,
    entries: [{ kind: 'deposit', amount: 200 }],
    history: [{ kind: 'bonus', value: 100 }],
  });
  assert.equal(diagnosis.code, 'bonus_unrecorded');
  assert.match(diagnosis.detail, /100/);
});

test('диагноз: положительная разница без подсказок — начисление', () => {
  const diagnosis = diagnoseLedgerGap({ balance: 300, ledger: 200, entries: [{ kind: 'deposit', amount: 200 }] });
  assert.equal(diagnosis.code, 'income_unrecorded');
  assert.equal(diagnosis.confidence, 'medium');
});

test('диагноз: леджер выше баланса — списание', () => {
  const diagnosis = diagnoseLedgerGap({ balance: 100, ledger: 400, entries: [{ kind: 'deposit', amount: 400 }] });
  assert.equal(diagnosis.code, 'withdrawal_unrecorded');
  assert.equal(diagnosis.amount, -300);
});

test('диагноз: сводка группирует причины', () => {
  const causes = summariseLedgerCauses([
    diagnoseLedgerGap({ balance: 300, ledger: 200, entries: [{ kind: 'deposit', amount: 200 }] }),
    diagnoseLedgerGap({ balance: 500, ledger: 300, entries: [{ kind: 'deposit', amount: 300 }] }),
    diagnoseLedgerGap({ balance: 100, ledger: 400, entries: [{ kind: 'deposit', amount: 400 }] }),
  ]);
  assert.equal(causes[0].code, 'income_unrecorded');
  assert.equal(causes[0].count, 2);
});
