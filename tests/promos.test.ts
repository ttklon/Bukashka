import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { newDb } from 'pg-mem';
import {
  createPostgresBackend,
  emptyDirty,
  type Connectable,
  type Persisted,
} from '../src/server/db/backend.ts';
import { checkPromo, normalizePromoCode, promoCodeValid, promoCodesEqual } from '../src/shared/promos.ts';

const base = {
  code: 'DROP2026',
  amount: 500,
  maxUses: 10,
  uses: 0,
  active: true,
  expiresAt: null as string | null,
  usedCodes: [] as string[],
};

test('код нормализуется: регистр, пробелы, дефисы', () => {
  assert.equal(normalizePromoCode(' drop-2026 '), 'DROP2026');
  assert.equal(normalizePromoCode('bubs_150'), 'BUBS150');
  assert.ok(promoCodesEqual('Drop 2026', 'DROP-2026'));
  assert.ok(promoCodeValid('DROP2026'));
  assert.ok(!promoCodeValid('DR'));
  assert.ok(!promoCodeValid('DROP 2026'));
});

test('погашение: использован, выключен, истёк, исчерпан', () => {
  assert.deepEqual(checkPromo({ ...base, usedCodes: ['drop-2026'] }), { ok: false, reason: 'used' });
  assert.deepEqual(checkPromo({ ...base, active: false }), { ok: false, reason: 'inactive' });
  assert.deepEqual(checkPromo({ ...base, expiresAt: '2020-01-01T00:00:00.000Z' }), { ok: false, reason: 'expired' });
  assert.deepEqual(checkPromo({ ...base, uses: 10 }), { ok: false, reason: 'exhausted' });
  assert.deepEqual(checkPromo({ ...base, amount: 0 }), { ok: false, reason: 'unknown' });
  assert.deepEqual(checkPromo(base), { ok: true });
});

test('срок в будущем и последняя попытка погашения проходят', () => {
  assert.deepEqual(checkPromo({ ...base, expiresAt: new Date(Date.now() + 60_000).toISOString() }), { ok: true });
  assert.deepEqual(checkPromo({ ...base, uses: 9, maxUses: 10 }), { ok: true });
});

test('Postgres: промокод переживает save/load и обновление', async () => {
  const db = newDb();
  for (const name of readdirSync('migrations').filter((entry) => entry.endsWith('.sql')).sort()) {
    db.public.none(readFileSync(`migrations/${name}`, 'utf8'));
  }
  const pg = db.adapters.createPg();
  const backend = createPostgresBackend(new pg.Pool() as unknown as Connectable);

  const promo = {
    id: 'promo-1',
    code: 'DROP2026',
    amount: 500,
    maxUses: 10,
    uses: 0,
    createdAt: new Date().toISOString(),
    createdBy: 'admin',
    expiresAt: null,
    active: true,
  };
  const snapshot: Persisted = {
    users: [],
    sessions: {},
    feed: [],
    audit: [],
    seeds: {},
    invoices: [],
    deposits: [],
    tickets: [],
    battles: [],
    promos: [promo],
  };
  const dirty = emptyDirty();
  dirty.promos.add(promo.id);
  await backend.save(snapshot, dirty, []);

  promo.uses = 3;
  promo.active = false;
  const second = emptyDirty();
  second.promos.add(promo.id);
  await backend.save(snapshot, second, []);

  const loaded = await backend.load();
  const stored = loaded?.promos?.find((entry) => entry.id === promo.id);
  assert.equal(stored?.uses, 3);
  assert.equal(stored?.active, false);
  await backend.close();
});
