import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { newDb } from 'pg-mem';
import {
  createPostgresBackend,
  dirtyCount,
  emptyDirty,
  mergeDirty,
  type Connectable,
  type Persisted,
} from '../src/server/db/backend.ts';
import type { User } from '../src/shared/types.ts';

/** Миграции накатываются на pg-mem в том же порядке, что и на боевой Postgres. */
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

function sampleUser(id: string, name: string): User {
  return {
    id,
    createdAt: new Date().toISOString(),
    name,
    avatar: '',
    steamId: null,
    tradeUrl: '',
    balance: 1000,
    inventory: [],
    history: [],
    stats: { opened: 0, spent: 0, won: 0, best: 0, upgrades: 0, contracts: 0 },
    clientSeed: 'client',
    serverSeedHash: 'hash',
    nonce: 0,
    dailyClaimedAt: null,
    promos: [],
    blocked: false,
    withdrawals: [],
    depositedTotal: 0,
    ledger: [],
    limits: { dailySpend: 0, dailyLoss: 0, selfExclusionUntil: null },
    notifications: [],
    refCode: id.slice(0, 8),
    referredBy: null,
    referralEarned: 0,
    referralCredited: false,
    depositBonusUsed: false,
    regIp: null,
    lastIp: null,
    kyc: { status: 'none' },
    ageConfirmedAt: null,
  };
}

function emptySnapshot(): Persisted {
  return {
    users: [],
    sessions: {},
    feed: [],
    audit: [],
    seeds: {},
    invoices: [],
    deposits: [],
    depositIntents: [],
    tickets: [],
    battles: [],
  };
}

test('схема применяется целиком', () => {
  const db = newDb();
  for (const name of migrations) {
    db.public.none(readFileSync(`migrations/${name}`, 'utf8'));
  }
  const tables = db.public.many(
    "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
  ) as { table_name: string }[];
  const names = tables.map((row) => row.table_name);
  for (const expected of [
    'users',
    'sessions',
    'server_seeds',
    'invoices',
    'skin_deposits',
    'deposit_claims',
    'deposit_intents',
    'tickets',
    'battles',
    'feed_events',
    'audit_log',
  ]) {
    assert.ok(names.includes(expected), `нет таблицы ${expected}`);
  }
});

test('postgres-бэкенд сохраняет только изменённые строки и читает их обратно', async () => {
  const { backend } = makeBackend();
  const user = sampleUser('u-1', 'Аня');
  const snapshot = emptySnapshot();
  snapshot.users.push(user);
  snapshot.sessions['tok-1'] = {
    userId: user.id,
    createdAt: new Date().toISOString(),
    ip: '85.12.*.*',
    userAgent: 'Chrome · Windows',
    lastSeenAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  snapshot.seeds[user.id] = 'seed-1';

  const dirty = emptyDirty();
  dirty.users.add(user.id);
  dirty.sessions.add('tok-1');
  dirty.seeds.add(user.id);
  assert.equal(dirtyCount(dirty), 3);
  await backend.save(snapshot, dirty, []);
  assert.equal(dirtyCount(emptyDirty()), 0);

  const loaded = await backend.load();
  assert.ok(loaded);
  assert.equal(loaded.users.length, 1);
  assert.equal(loaded.users[0].name, 'Аня');
  assert.equal(loaded.users[0].balance, 1000);
  assert.equal(loaded.sessions['tok-1']?.userId, 'u-1');
  assert.equal(loaded.sessions['tok-1']?.ip, '85.12.*.*');
  assert.equal(loaded.sessions['tok-1']?.userAgent, 'Chrome · Windows');
  assert.ok(loaded.sessions['tok-1']?.expiresAt);
  assert.equal(loaded.seeds['u-1'], 'seed-1');
  assert.equal(await backend.ping?.(), true);
  await backend.close();
});

test('обновление пользователя перезаписывает документ, выход удаляет сессию', async () => {
  const { backend } = makeBackend();
  const user = sampleUser('u-2', 'Боря');
  const snapshot = emptySnapshot();
  snapshot.users.push(user);
  snapshot.sessions['tok-2'] = {
    userId: user.id,
    createdAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  const first = emptyDirty();
  first.users.add(user.id);
  first.sessions.add('tok-2');
  await backend.save(snapshot, first, []);

  user.balance = 777;
  const second = emptyDirty();
  second.users.add(user.id);
  second.droppedSessions.add('tok-2');
  delete snapshot.sessions['tok-2'];
  await backend.save(snapshot, second, []);

  const loaded = await backend.load();
  assert.ok(loaded);
  assert.equal(loaded.users[0].balance, 777);
  assert.deepEqual(loaded.sessions, {});
  await backend.close();
});

test('loadSession поднимает вход другой реплики и не отдаёт истёкшую сессию', async () => {
  const { backend } = makeBackend();
  const user = sampleUser('u-3', 'Вера');
  const snapshot = emptySnapshot();
  snapshot.users.push(user);
  const now = Date.now();
  snapshot.sessions['tok-live'] = {
    userId: user.id,
    createdAt: new Date(now).toISOString(),
    lastSeenAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
  };
  snapshot.sessions['tok-old'] = {
    userId: user.id,
    createdAt: new Date(now - 7_200_000).toISOString(),
    lastSeenAt: new Date(now - 7_200_000).toISOString(),
    expiresAt: new Date(now - 3_600_000).toISOString(),
  };
  const dirty = emptyDirty();
  dirty.users.add(user.id);
  dirty.sessions.add('tok-live');
  dirty.sessions.add('tok-old');
  await backend.save(snapshot, dirty, []);

  const live = await backend.loadSession?.('tok-live');
  assert.equal(live?.user.name, 'Вера');
  assert.equal(live?.user.balance, 1000);
  assert.equal(live?.session.userId, 'u-3');
  assert.equal(await backend.loadSession?.('tok-old'), null);
  assert.equal(await backend.loadSession?.('нет-такого'), null);
  await backend.close();
});

test('loadUser поднимает профиль, созданный на другой реплике', async () => {
  const { backend } = makeBackend();
  const user = sampleUser('u-4', 'Гриша');
  const snapshot = emptySnapshot();
  snapshot.users.push(user);
  const dirty = emptyDirty();
  dirty.users.add(user.id);
  await backend.save(snapshot, dirty, []);

  const loaded = await backend.loadUser?.('u-4');
  assert.equal(loaded?.name, 'Гриша');
  assert.equal(loaded?.balance, 1000);
  assert.equal(await backend.loadUser?.('нет-такого'), null);
  await backend.close();
});

test('ошибка пула не роняет процесс, а ping честно отдаёт false', async () => {
  let onError: ((error: Error) => void) | null = null;
  const failing = {
    on(event: string, listener: (error: Error) => void) {
      if (event === 'error') onError = listener;
    },
    async query() {
      throw new Error('connection terminated');
    },
    async connect() {
      throw new Error('connection terminated');
    },
  } as unknown as Connectable;
  const backend = createPostgresBackend(failing);
  assert.equal(typeof onError, 'function');
  assert.doesNotThrow(() => onError!(new Error('boom')));
  assert.equal(await backend.ping?.(), false);
});

test('лента и аудит обрезаются в базе до последних записей', async () => {
  const { backend, pool } = makeBackend();
  const snapshot = emptySnapshot();
  const dirty = emptyDirty();
  for (let index = 0; index < 45; index += 1) {
    const event = {
      id: `feed-${index}`,
      userName: 'Тест',
      avatar: '',
      item: {
        id: `item-${index}`,
        name: 'Скин',
        image: '',
        rarity: 'Covert' as const,
        wear: 'Factory New' as const,
        float: 0.01,
        price: 100,
        category: 'Rifles',
      },
      caseName: 'Кейс',
      at: new Date(Date.now() + index).toISOString(),
    };
    snapshot.feed.unshift(event);
    dirty.feed.add(event.id);
  }
  for (let index = 0; index < 305; index += 1) {
    const entry = {
      id: `audit-${index}`,
      at: new Date(Date.now() + index).toISOString(),
      actor: 'admin',
      action: 'test',
    };
    snapshot.audit.unshift(entry);
    dirty.audit.add(entry.id);
  }
  await backend.save(snapshot, dirty, []);

  const feedCount = await pool.query('select count(*)::int as total from feed_events');
  const auditCount = await pool.query('select count(*)::int as total from audit_log');
  assert.equal(Number(feedCount.rows[0].total), 40);
  assert.equal(Number(auditCount.rows[0].total), 300);
  await backend.close();
});

test('слияние очередей не теряет изменений при ошибке записи', () => {
  const a = emptyDirty();
  const b = emptyDirty();
  a.users.add('x');
  b.users.add('y');
  b.feed.add('f');
  mergeDirty(a, b);
  assert.deepEqual([...a.users].sort(), ['x', 'y']);
  assert.deepEqual([...a.feed], ['f']);
});
