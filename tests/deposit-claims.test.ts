import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { newDb } from 'pg-mem';
import {
  createPostgresBackend,
  emptyDirty,
  type Connectable,
  type Persisted,
} from '../src/server/db/backend.ts';
import type { DepositItem, SkinDeposit } from '../src/shared/types.ts';

const migrations = readdirSync('migrations')
  .filter((name) => name.endsWith('.sql'))
  .sort();

function makeBackend() {
  const db = newDb();
  for (const name of migrations) db.public.none(readFileSync(`migrations/${name}`, 'utf8'));
  const pg = db.adapters.createPg();
  const pool = new pg.Pool() as unknown as Connectable;
  return { backend: createPostgresBackend(pool), pool };
}

function item(assetId: string): DepositItem {
  return {
    assetId,
    name: `AK-47 | ${assetId}`,
    marketHashName: `AK-47 | Redline (${assetId})`,
    image: '',
    wear: 'Field-Tested',
    skinId: 'skin-1',
    price: 100,
  };
}

function deposit(id: string, assetIds: string[]): SkinDeposit {
  const at = new Date().toISOString();
  return {
    id,
    userId: 'u-1',
    items: assetIds.map(item),
    totalValue: assetIds.length * 100,
    status: 'pending',
    createdAt: at,
    updatedAt: at,
  };
}

function snapshot(deposits: SkinDeposit[] = []): Persisted {
  return {
    users: [],
    sessions: {},
    feed: [],
    audit: [],
    seeds: {},
    invoices: [],
    deposits,
    depositIntents: [],
    tickets: [],
    battles: [],
  };
}

test('замок asset_id: две реплики не создают две заявки на один скин', async () => {
  const { backend } = makeBackend();
  const first = await backend.claimDeposit?.(deposit('dep-1', ['asset-1']));
  assert.deepEqual(first, { ok: true });

  const second = await backend.claimDeposit?.(deposit('dep-2', ['asset-1']));
  assert.deepEqual(second, { ok: false, assetId: 'asset-1' });

  const other = await backend.claimDeposit?.(deposit('dep-3', ['asset-2']));
  assert.deepEqual(other, { ok: true });
  await backend.close();
});

test('отклонение снимает замок, чтобы предмет можно было отправить снова', async () => {
  const { backend } = makeBackend();
  const first = deposit('dep-1', ['asset-1']);
  assert.deepEqual(await backend.claimDeposit?.(first), { ok: true });

  first.status = 'rejected';
  first.updatedAt = new Date().toISOString();
  first.note = 'обмен не получен';
  await backend.saveDepositDecision?.(first, true);

  const again = await backend.claimDeposit?.(deposit('dep-2', ['asset-1']));
  assert.deepEqual(again, { ok: true });
  await backend.close();
});

test('бэкфилл старых заявок идемпотентен и не блокирует отклонённые', async () => {
  const { backend } = makeBackend();
  const accepted = deposit('dep-1', ['asset-1']);
  accepted.status = 'accepted';
  const rejected = deposit('dep-2', ['asset-2']);
  rejected.status = 'rejected';
  const data = snapshot([accepted, rejected]);
  const dirty = emptyDirty();
  dirty.deposits.add(accepted.id);
  dirty.deposits.add(rejected.id);
  await backend.save(data, dirty, []);

  const inserted = await backend.backfillDepositClaims?.(data.deposits);
  assert.equal(inserted, 1);
  assert.equal(await backend.backfillDepositClaims?.(data.deposits), 0);

  assert.deepEqual(await backend.claimDeposit?.(deposit('dep-3', ['asset-2'])), { ok: true });
  await backend.close();
});

test('события воронки переживают save/load', async () => {
  const { backend } = makeBackend();
  const data = snapshot();
  data.depositIntents.push({
    id: 'intent-1',
    userId: 'u-1',
    stage: 'page_view',
    amount: 0,
    items: 0,
    source: 'telegram',
    ref: null,
    at: new Date().toISOString(),
  });
  const dirty = emptyDirty();
  dirty.depositIntents.add('intent-1');
  await backend.save(data, dirty, []);

  const loaded = await backend.load();
  assert.equal(loaded?.depositIntents?.length, 1);
  assert.equal(loaded?.depositIntents?.[0]?.source, 'telegram');
  await backend.close();
});
