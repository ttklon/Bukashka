import assert from 'node:assert/strict';
import test from 'node:test';
import { appendLedgerRun, ledgerRunsCsv, summariseLedgerRuns } from '../src/shared/ledger-history.ts';

const at = (hour: number) => `2026-11-30T${String(hour).padStart(2, '0')}:00:00.000Z`;

test('леджер: история ограничена и чистая серия считается по хвосту', () => {
  let history = [];
  for (let index = 0; index < 80; index += 1) {
    history = appendLedgerRun(history, { at: at(index % 24), ok: true, users: 10, ledgerUsers: 10, mismatchCount: 0, source: 'auto', durationMs: 5 });
  }
  assert.equal(history.length, 72);
  const summary = summariseLedgerRuns(history);
  assert.equal(summary.status, 'ok');
  assert.equal(summary.stableSince, 72);
  assert.equal(summary.last?.users, 10);
});

test('леджер: новые расхождения и критический статус', () => {
  let history = appendLedgerRun([], { at: at(1), ok: true, users: 20, ledgerUsers: 18, mismatchCount: 0, source: 'auto', durationMs: 4 });
  history = appendLedgerRun(history, { at: at(2), ok: false, users: 20, ledgerUsers: 18, mismatchCount: 2, source: 'auto', durationMs: 6 });
  const summary = summariseLedgerRuns(history, Date.parse(at(4)));
  assert.equal(summary.status, 'degraded');
  assert.equal(summary.openMismatches, 2);
  assert.equal(summary.newMismatches, 2);
  assert.equal(summary.last?.uncovered, 2);
  assert.ok(summary.dirtyHours >= 2);
  history = appendLedgerRun(history, { at: at(3), ok: false, users: 20, ledgerUsers: 18, mismatchCount: 3, source: 'manual', durationMs: 8 });
  assert.equal(summariseLedgerRuns(history).status, 'critical');
});

test('леджер: пустая история и CSV', () => {
  assert.equal(summariseLedgerRuns([]).status, 'empty');
  const csv = ledgerRunsCsv([
    { at: at(1), ok: false, users: 3, ledgerUsers: 2, uncovered: 1, mismatchCount: 1, source: 'startup', durationMs: 7 },
  ]);
  assert.match(csv, /^\uFEFFat;ok;users/);
  assert.match(csv, /2026-11-30T01:00:00.000Z;no;3;2;1;1;startup;7/);
});
