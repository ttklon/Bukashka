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
  emptyDirty,
  type Connectable,
  type LedgerRow,
  type Persisted,
} from '../src/server/db/backend.ts';

const migrations = readdirSync('migrations')
  .filter((name) => name.endsWith('.sql'))
  .sort();

const emptySnapshot: Persisted = {
  users: [],
  sessions: {},
  feed: [],
  audit: [],
  seeds: {},
  invoices: [],
  deposits: [],
  tickets: [],
  battles: [],
};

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

  await backend.save(emptySnapshot, emptyDirty(), [row('l1', 'u1', 1000), row('l2', 'u1', -300), row('l3', 'u2', 50)]);
  await backend.save(emptySnapshot, emptyDirty(), [row('l2', 'u1', -300), row('l4', 'u1', 25)]);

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
    await backend.save(emptySnapshot, emptyDirty(), [row('l1', 'u1', 500), row('l2', 'u2', -100)]);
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

test('Postgres: баланс и строка леджера пишутся одной транзакцией', async () => {
  const db = newDb();
  for (const name of migrations) db.public.none(readFileSync(`migrations/${name}`, 'utf8'));
  const pg = db.adapters.createPg();
  const backend = createPostgresBackend(new pg.Pool() as unknown as Connectable);

  // Профиль собираем прямо в тесте: он не должен зависеть от файла состояния,
  // который появляется только после первого запуска сервера.
  const user = {
    id: 'pg-user',
    name: 'PG',
    balance: 900,
    inventory: [],
    history: [],
    ledger: [],
    stats: { opened: 0, spent: 0, won: 0, best: 0, upgrades: 0, contracts: 0 },
  } as unknown as Persisted['users'][number];
  const snapshot: Persisted = { ...emptySnapshot, users: [user] };
  const dirty = emptyDirty();
  dirty.users.add(user.id);
  await backend.save(snapshot, dirty, [row('atomic-1', user.id, 900)]);

  const loaded = await backend.load();
  assert.equal(loaded?.users.find((entry) => entry.id === user.id)?.balance, 900);
  assert.equal((await backend.ledgerTotals())[user.id], 900);
  await backend.close();
});

test('JSON-леджер: дубль по id не удваивает сумму', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bubs-ledger-'));
  try {
    const backend = createJsonBackend(join(dir, 'state.json'));
    const duplicate = row('same-id', 'u1', 300);
    await backend.save(emptySnapshot, emptyDirty(), [duplicate]);
    await backend.save(emptySnapshot, emptyDirty(), [duplicate]);
    assert.equal((await backend.ledgerTotals()).u1, 300);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('JSON-леджер: пустой файл — пустые суммы', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bubs-ledger-'));
  try {
    const backend = createJsonBackend(join(dir, 'state.json'));
    assert.deepEqual(await backend.ledgerTotals(), {});
    await backend.save(emptySnapshot, emptyDirty(), []);
    assert.deepEqual(await backend.ledgerTotals(), {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
