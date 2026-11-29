import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { newDb } from 'pg-mem';
import {
  createJsonBackend,
  createPostgresBackend,
  type Connectable,
  type LedgerRow,
} from '../src/server/db/backend.ts';

const migrations = readdirSync('migrations')
  .filter((name) => name.endsWith('.sql'))
  .sort();

function row(id: string, userId: string, amount: number): LedgerRow {
  return {
    id,
    userId,
    kind: amount < 0 ? 'purchase' : 'deposit',
    amount,
    balanceAfter: amount,
    at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
  };
}

test('Postgres-леджер: дописывает, игнорирует дубли, считает суммы', async () => {
  const db = newDb();
  for (const name of migrations) db.public.none(readFileSync(`migrations/${name}`, 'utf8'));
  const pg = db.adapters.createPg();
  const backend = createPostgresBackend(new pg.Pool() as unknown as Connectable);

  await backend.appendLedger([row('l1', 'u1', 1000), row('l2', 'u1', -300), row('l3', 'u2', 50)]);
  await backend.appendLedger([row('l2', 'u1', -300), row('l4', 'u1', 25)]);

  const totals = await backend.ledgerTotals();
  assert.equal(totals.u1, 725);
  assert.equal(totals.u2, 50);
  await backend.close();
});

test('JSON-леджер: отдельный JSONL, оборванная строка не ломает чтение', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bubs-ledger-'));
  try {
    const statePath = join(dir, 'state.json');
    const backend = createJsonBackend(statePath);
    await backend.appendLedger([row('l1', 'u1', 500), row('l2', 'u2', -100)]);
    const ledgerPath = join(dir, 'state-ledger.jsonl');
    assert.ok(existsSync(ledgerPath));
    assert.equal(readFileSync(ledgerPath, 'utf8').trim().split('\n').length, 2);

    writeFileSync(ledgerPath, `${readFileSync(ledgerPath, 'utf8')}{"id":"broken"`, 'utf8');
    const totals = await backend.ledgerTotals();
    assert.equal(totals.u1, 500);
    assert.equal(totals.u2, -100);
    await backend.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('JSON-леджер: пустой файл — пустые суммы, повторные id не важны для сумм', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bubs-ledger-'));
  try {
    const backend = createJsonBackend(join(dir, 'state.json'));
    assert.deepEqual(await backend.ledgerTotals(), {});
    await backend.appendLedger([]);
    assert.deepEqual(await backend.ledgerTotals(), {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
