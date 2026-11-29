import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AuditEntry, DropEvent, HistoryEntry, InventoryItem, User } from '../shared/types.ts';
import { newClientSeed, newServerSeed, hash256 } from '../shared/rng.ts';

/**
 * Хранилище прототипа: JSON-файл с атомарной записью.
 * Контракт совпадает с будущим Postgres-адаптером (см. docs/ARCHITECTURE.md).
 */

const STATE_PATH = process.env.STATE_PATH ?? 'var/state.json';

interface Persisted {
  users: User[];
  sessions: Record<string, string>;
  feed: DropEvent[];
  audit: AuditEntry[];
}

const emptyState: Persisted = { users: [], sessions: {}, feed: [], audit: [] };

/** Состояние из старой версии могло не знать про поля профиля — добиваем дефолтами. */
function normalizeUser(raw: User): User {
  return {
    ...raw,
    tradeUrl: raw.tradeUrl ?? '',
    inventory: raw.inventory ?? [],
    history: raw.history ?? [],
    stats: {
      opened: raw.stats?.opened ?? 0,
      spent: raw.stats?.spent ?? 0,
      won: raw.stats?.won ?? 0,
      best: raw.stats?.best ?? 0,
      upgrades: raw.stats?.upgrades ?? 0,
    },
    dailyClaimedAt: raw.dailyClaimedAt ?? null,
    promos: raw.promos ?? [],
    blocked: raw.blocked ?? false,
  };
}

function load(): Persisted {
  try {
    if (!existsSync(STATE_PATH)) return structuredClone(emptyState);
    const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as Partial<Persisted>;
    return {
      users: (parsed.users ?? []).map(normalizeUser),
      sessions: parsed.sessions ?? {},
      feed: parsed.feed ?? [],
      audit: parsed.audit ?? [],
    };
  } catch {
    return structuredClone(emptyState);
  }
}

const state = load();
const users = new Map(state.users.map((u) => [u.id, u]));
const sessions = new Map(Object.entries(state.sessions));
const feed: DropEvent[] = state.feed.slice(0, 40);
const audit: AuditEntry[] = state.audit.slice(0, 300);

let flushTimer: NodeJS.Timeout | null = null;

function flush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      mkdirSync(dirname(STATE_PATH), { recursive: true });
      writeFileSync(
        STATE_PATH,
        JSON.stringify({
          users: [...users.values()],
          sessions: Object.fromEntries(sessions),
          feed: feed.slice(0, 40),
          audit: audit.slice(0, 300),
        }),
      );
    } catch (error) {
      console.error('[store] не удалось сохранить состояние', error);
    }
  }, 120);
}

export function createUser(input: { name?: string; steamId?: string; balance?: number }): User {
  const id = randomUUID();
  const serverSeed = newServerSeed();
  const user: User = {
    id,
    name: input.name?.slice(0, 28) || `Гость ${id.slice(0, 4)}`,
    avatar: '',
    steamId: input.steamId ?? null,
    tradeUrl: '',
    balance: input.balance ?? 5000,
    inventory: [],
    history: [],
    stats: { opened: 0, spent: 0, won: 0, best: 0, upgrades: 0 },
    clientSeed: newClientSeed(),
    serverSeedHash: hash256(serverSeed),
    nonce: 0,
    dailyClaimedAt: null,
    promos: [],
    blocked: false,
  };
  users.set(id, user);
  secrets.set(id, serverSeed);
  flush();
  return user;
}

/** serverSeed живёт только в памяти: в БД попадёт после ротации, как в честных рулетках. */
const secrets = new Map<string, string>();

export function secretOf(userId: string): string {
  let secret = secrets.get(userId);
  if (!secret) {
    secret = newServerSeed();
    secrets.set(userId, secret);
    const user = users.get(userId);
    if (user) user.serverSeedHash = hash256(secret);
  }
  return secret;
}

export function rotateSeed(user: User): { revealed: string; hash: string } {
  const previous = secretOf(user.id);
  const next = newServerSeed();
  secrets.set(user.id, next);
  user.serverSeedHash = hash256(next);
  user.nonce = 0;
  flush();
  return { revealed: previous, hash: user.serverSeedHash };
}

export function createSession(userId: string): string {
  const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
  sessions.set(token, userId);
  flush();
  return token;
}

export function userBySession(token?: string): User | null {
  if (!token) return null;
  const userId = sessions.get(token);
  return userId ? users.get(userId) ?? null : null;
}

export function dropSession(token?: string) {
  if (token) sessions.delete(token);
  flush();
}

export function addHistory(user: User, entry: HistoryEntry) {
  if (!user.history) user.history = [];
  user.history.unshift(entry);
  if (user.history.length > 60) user.history.length = 60;
}

export function userById(id: string): User | null {
  return users.get(id) ?? null;
}

export function allUsers(): User[] {
  return [...users.values()];
}

export function sessionCount(): number {
  return sessions.size;
}

export function addAudit(entry: AuditEntry) {
  audit.unshift(entry);
  if (audit.length > 300) audit.length = 300;
  flush();
}

export function auditSnapshot(limit = 40): AuditEntry[] {
  return audit.slice(0, limit);
}

export function updateUser(user: User) {
  users.set(user.id, user);
  flush();
}

export function pushFeed(event: DropEvent, persist = true) {
  feed.unshift(event);
  if (feed.length > 40) feed.length = 40;
  if (persist) flush();
}

export function feedSnapshot(limit = 18): DropEvent[] {
  return feed.slice(0, limit);
}

export function sellItem(user: User, uid: string): InventoryItem | null {
  const index = user.inventory.findIndex((i) => i.uid === uid);
  if (index < 0) return null;
  const [item] = user.inventory.splice(index, 1);
  user.balance += Math.round(item.item.price * 0.9);
  updateUser(user);
  return item;
}
