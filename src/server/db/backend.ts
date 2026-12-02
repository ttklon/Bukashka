import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AuditEntry, Battle, DepositIntent, DropEvent, Invoice, PromoCode, SkinDeposit, Ticket, User } from '../../shared/types.ts';

/**
 * Два бэкенда хранилища с одинаковым контрактом:
 *  - json     — файл с атомарной записью, по умолчанию для разработки и маленьких инсталляций;
 *  - postgres — таблицы с jsonb-документами, пофайловые upsert'ы одной транзакцией (STORE_DRIVER=postgres).
 *
 * Сервис держит состояние в памяти и пишет только изменённые строки — это осознанный этап 1:
 * API остаётся синхронным, а данные уже переживают падение процесса и попадают в pg_dump.
 * Этап 2 (нормализация леджера, SERIALIZABLE-транзакции) описан в docs/ARCHITECTURE.md.
 */

/** Сессия живёт на сервере: без срока годности утёкший токен работал бы вечно. */
export interface SessionRecord {
  userId: string;
  createdAt: string;
  /** Маска IP и подпись устройства — только для центра сессий, не для публичного профиля. */
  ip?: string | null;
  userAgent?: string | null;
  lastSeenAt: string;
  expiresAt: string;
}

export interface Persisted {
  users: User[];
  sessions: Record<string, SessionRecord>;
  feed: DropEvent[];
  audit: AuditEntry[];
  seeds: Record<string, string>;
  invoices: Invoice[];
  deposits: SkinDeposit[];
  /** События воронки пополнения: верх — клиент, деньги и приём — только сервер. */
  depositIntents: DepositIntent[];
  tickets: Ticket[];
  battles: Battle[];
  promos: PromoCode[];
  /** Настройки владельца (экономика, фичефлаги) — один документ на ключ. */
  settings?: Record<string, unknown>;
}

export interface DirtyState {
  users: Set<string>;
  sessions: Set<string>;
  droppedSessions: Set<string>;
  seeds: Set<string>;
  invoices: Set<string>;
  deposits: Set<string>;
  depositIntents: Set<string>;
  tickets: Set<string>;
  battles: Set<string>;
  promos: Set<string>;
  feed: Set<string>;
  audit: Set<string>;
  settings: Set<string>;
}

export function emptyDirty(): DirtyState {
  return {
    users: new Set(),
    sessions: new Set(),
    droppedSessions: new Set(),
    seeds: new Set(),
    invoices: new Set(),
    deposits: new Set(),
    depositIntents: new Set(),
    tickets: new Set(),
    battles: new Set(),
    promos: new Set(),
    feed: new Set(),
    audit: new Set(),
    settings: new Set(),
  };
}

export function dirtyCount(dirty: DirtyState): number {
  return (
    dirty.users.size +
    dirty.sessions.size +
    dirty.droppedSessions.size +
    dirty.seeds.size +
    dirty.invoices.size +
    dirty.deposits.size +
    dirty.depositIntents.size +
    dirty.tickets.size +
    dirty.battles.size +
    dirty.promos.size +
    dirty.feed.size +
    dirty.audit.size +
    dirty.settings.size
  );
}

export function mergeDirty(target: DirtyState, source: DirtyState) {
  for (const key of Object.keys(source) as (keyof DirtyState)[]) {
    for (const value of source[key]) target[key].add(value);
  }
}

/**
 * Строка глобального леджера: не документ, а событие. Пишется только на добавление,
 * никогда не перезаписывается — поэтому `save` ей не управляет.
 */
export interface LedgerRow {
  id: string;
  userId: string;
  kind: string;
  /** Со знаком: минус — списание, плюс — зачисление. */
  amount: number;
  balanceAfter: number;
  ref?: string;
  note?: string;
  at: string;
}

export interface StoreBackend {
  kind: 'json' | 'postgres';
  load(): Promise<Partial<Persisted> | null>;
  /**
   * Сохраняет изменённые документы и строки леджера. В Postgres — одной транзакцией:
   * баланс и операция не могут разъехаться. В JSON — сначала леджер, потом состояние,
   * повторная запись безопасна благодаря дедупликации по id.
   */
  save(snapshot: Persisted, dirty: DirtyState, ledger: LedgerRow[]): Promise<void>;
  /** Сессия и её владелец одним запросом: вторая реплика поднимает вход по cookie. */
  loadSession?(token: string): Promise<{ session: SessionRecord; user: User } | null>;
  /** Профиль по id: админка находит пользователя, созданного на другой реплике. */
  loadUser?(id: string): Promise<User | null>;
  /**
   * Атомарная заявка на скины: документ и уникальные asset_id одной транзакцией.
   * Возвращает конфликт, если предмет уже в другой заявке на любой реплике.
   */
  claimDeposit?(deposit: SkinDeposit): Promise<{ ok: true } | { ok: false; assetId: string }>;
  /** Решение по заявке: сохранить статус и (при отказе) снять замки с предметов. */
  saveDepositDecision?(deposit: SkinDeposit, releaseClaims: boolean): Promise<void>;
  /** Идемпотентный бэкфилл замков из старых jsonb-заявок при старте. */
  backfillDepositClaims?(deposits: SkinDeposit[]): Promise<number>;
  /** Удаляет все сессии профиля и возвращает их токены (админский сброс на любой реплике). */
  dropSessionsForUser?(userId: string): Promise<string[]>;
  /** Проверка доступности хранилища для healthcheck (select 1 / чтение файла). */
  ping?(): Promise<boolean>;
  /** Сумма операций по пользователю (по уникальным id): для сверки с балансами. */
  ledgerTotals(): Promise<Record<string, number>>;
  close(): Promise<void>;
}

/* ─────────────────────────── JSON ─────────────────────────── */

export function createJsonBackend(path: string): StoreBackend {
  /** Леджер живёт рядом с состоянием отдельным файлом: JSONL дописывается, а не перезаписывается. */
  const ledgerPath = path.endsWith('.json') ? `${path.slice(0, -5)}-ledger.jsonl` : `${path}-ledger.jsonl`;
  return {
    kind: 'json',
    async load() {
      if (!existsSync(path)) return null;
      try {
        return JSON.parse(readFileSync(path, 'utf8')) as Partial<Persisted>;
      } catch (error) {
        console.error('[store] JSON повреждён, начинаем с пустого состояния', error);
        return null;
      }
    },
    async save(snapshot, _dirty, ledger) {
      mkdirSync(dirname(path), { recursive: true });
      // Леджер — вперёд: если упадём на записи состояния, повтор допишет его, а дубли схлопнутся по id.
      if (ledger.length > 0) {
        appendFileSync(ledgerPath, ledger.map((row) => `${JSON.stringify(row)}\n`).join(''), 'utf8');
      }
      const temp = `${path}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      writeFileSync(temp, JSON.stringify(snapshot));
      renameSync(temp, path);
    },
    async ping() {
      try {
        if (existsSync(path)) readFileSync(path, 'utf8');
        return true;
      } catch {
        return false;
      }
    },
    async ledgerTotals() {
      if (!existsSync(ledgerPath)) return {};
      const byId = new Map<string, LedgerRow>();
      for (const line of readFileSync(ledgerPath, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line) as LedgerRow;
          if (!row.id || !row.userId) continue;
          byId.set(row.id, row);
        } catch {
          // оборванная последняя строка после падения процесса — читаем остальное
        }
      }
      const totals: Record<string, number> = {};
      for (const row of byId.values()) {
        totals[row.userId] = (totals[row.userId] ?? 0) + Number(row.amount ?? 0);
      }
      return totals;
    },
    async close() {},
  };
}

/* ─────────────────────────── Postgres ─────────────────────────── */

export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface Connectable extends Queryable {
  connect(): Promise<Queryable & { release: () => void }>;
  /** pg.Pool — EventEmitter; без обработчика `error` падение соединения роняет процесс. */
  on?(event: 'error', listener: (error: Error) => void): unknown;
}

const FEED_LIMIT = 40;
const AUDIT_LIMIT = 300;

export function createPostgresBackend(pool: Connectable): StoreBackend {
  // Idle-клиент может умереть (рестарт базы, сеть). Без слушателя Node завершит
  // процесс по unhandled 'error'; healthcheck покажет storeOk:false, а пул оживёт сам.
  pool.on?.('error', (error) => {
    console.error('[store] ошибка пула Postgres:', error.message);
  });

  // Разные таблицы имеют разные дополнительные колонки — проще явные запросы.
  const upsertUser = (client: Queryable, user: User) =>
    client.query(
      `insert into users (id, doc, updated_at) values ($1, $2::jsonb, now())
       on conflict (id) do update set doc = excluded.doc, updated_at = now()`,
      [user.id, JSON.stringify(user)],
    );
  const upsertSession = (client: Queryable, token: string, session: SessionRecord) =>
    client.query(
      `insert into sessions (token, user_id, created_at, expires_at, ip, user_agent)
       values ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6)
       on conflict (token) do update set user_id = excluded.user_id, created_at = excluded.created_at,
         expires_at = excluded.expires_at, ip = excluded.ip, user_agent = excluded.user_agent`,
      [token, session.userId, session.createdAt, session.expiresAt, session.ip ?? null, session.userAgent ?? null],
    );
  const upsertSeed = (client: Queryable, userId: string, seed: string) =>
    client.query(
      `insert into server_seeds (user_id, seed, updated_at) values ($1, $2, now())
       on conflict (user_id) do update set seed = excluded.seed, updated_at = now()`,
      [userId, seed],
    );
  const upsertInvoice = (client: Queryable, invoice: Invoice) =>
    client.query(
      `insert into invoices (id, user_id, doc, updated_at) values ($1, $2, $3::jsonb, now())
       on conflict (id) do update set doc = excluded.doc, updated_at = now()`,
      [invoice.id, invoice.userId, JSON.stringify(invoice)],
    );
  const upsertDeposit = (client: Queryable, deposit: SkinDeposit) =>
    client.query(
      `insert into skin_deposits (id, user_id, doc, updated_at) values ($1, $2, $3::jsonb, now())
       on conflict (id) do update set doc = excluded.doc, updated_at = now()`,
      [deposit.id, deposit.userId, JSON.stringify(deposit)],
    );
  const upsertTicket = (client: Queryable, ticket: Ticket) =>
    client.query(
      `insert into tickets (id, user_id, doc, updated_at) values ($1, $2, $3::jsonb, now())
       on conflict (id) do update set doc = excluded.doc, updated_at = now()`,
      [ticket.id, ticket.userId, JSON.stringify(ticket)],
    );
  const upsertBattle = (client: Queryable, battle: Battle) =>
    client.query(
      `insert into battles (id, doc, updated_at) values ($1, $2::jsonb, now())
       on conflict (id) do update set doc = excluded.doc, updated_at = now()`,
      [battle.id, JSON.stringify(battle)],
    );
  const upsertPromo = (client: Queryable, promo: PromoCode) =>
    client.query(
      `insert into promo_codes (id, doc, updated_at) values ($1, $2::jsonb, now())
       on conflict (id) do update set doc = excluded.doc, updated_at = now()`,
      [promo.id, JSON.stringify(promo)],
    );
  const insertFeed = (client: Queryable, event: DropEvent) =>
    client.query(
      `insert into feed_events (id, doc, created_at) values ($1, $2::jsonb, $3::timestamptz)
       on conflict (id) do nothing`,
      [event.id, JSON.stringify(event), event.at],
    );
  const insertAudit = (client: Queryable, entry: AuditEntry) =>
    client.query(
      `insert into audit_log (id, doc, created_at) values ($1, $2::jsonb, $3::timestamptz)
       on conflict (id) do nothing`,
      [entry.id, JSON.stringify(entry), entry.at],
    );

  /**
   * Держим в базе столько же строк, сколько в памяти. Список id считаем в JS и удаляем пачками:
   * так запрос одинаково работает и в Postgres, и в pg-mem, и не зависит от LIMIT в подзапросе.
   */
  async function prune(client: Queryable, table: string, keep: number) {
    const rows = await client.query(`select id from ${table} order by created_at asc`);
    const extra = rows.rows.length - keep;
    if (extra <= 0) return;
    const ids = rows.rows.slice(0, extra).map((row) => String(row.id));
    for (let index = 0; index < ids.length; index += 100) {
      const chunk = ids.slice(index, index + 100);
      const placeholders = chunk.map((_, position) => `$${position + 1}`).join(', ');
      await client.query(`delete from ${table} where id in (${placeholders})`, chunk);
    }
  }

  return {
    kind: 'postgres',

    async load() {
      const [users, sessions, seeds, invoices, deposits, depositIntents, tickets, battles, promos, feed, audit, settings] = await Promise.all([
        pool.query('select doc from users'),
        pool.query('select token, user_id, created_at, expires_at, ip, user_agent from sessions'),
        pool.query('select user_id, seed from server_seeds'),
        pool.query('select doc from invoices'),
        pool.query('select doc from skin_deposits'),
        pool.query('select doc from deposit_intents order by created_at desc limit $1', [20_000]),
        pool.query('select doc from tickets'),
        pool.query('select doc from battles'),
        pool.query('select doc from promo_codes'),
        pool.query('select doc from feed_events order by created_at desc limit $1', [FEED_LIMIT]),
        pool.query('select doc from audit_log order by created_at desc limit $1', [AUDIT_LIMIT]),
        pool.query('select key, doc from app_settings'),
      ]);
      return {
        users: users.rows.map((row) => row.doc as User),
        sessions: Object.fromEntries(
          sessions.rows.map((row) => [
            String(row.token),
            {
              userId: String(row.user_id),
              createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
              ip: row.ip ? String(row.ip) : null,
              userAgent: row.user_agent ? String(row.user_agent) : null,
              lastSeenAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
              expiresAt: row.expires_at
                ? new Date(String(row.expires_at)).toISOString()
                : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
            } satisfies SessionRecord,
          ]),
        ),
        seeds: Object.fromEntries(seeds.rows.map((row) => [String(row.user_id), String(row.seed)])),
        invoices: invoices.rows.map((row) => row.doc as Invoice),
        deposits: deposits.rows.map((row) => row.doc as SkinDeposit),
        depositIntents: depositIntents.rows.map((row) => row.doc as DepositIntent),
        tickets: tickets.rows.map((row) => row.doc as Ticket),
        battles: battles.rows.map((row) => row.doc as Battle),
        promos: promos.rows.map((row) => row.doc as PromoCode),
        feed: feed.rows.map((row) => row.doc as DropEvent),
        audit: audit.rows.map((row) => row.doc as AuditEntry),
        settings: Object.fromEntries(settings.rows.map((row) => [String(row.key), row.doc])),
      };
    },

    async save(snapshot, dirty, ledger) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        for (const id of dirty.users) {
          const user = snapshot.users.find((entry) => entry.id === id);
          if (user) await upsertUser(client, user);
        }
        for (const token of dirty.droppedSessions) {
          await client.query('delete from sessions where token = $1', [token]);
        }
        for (const token of dirty.sessions) {
          const session = snapshot.sessions[token];
          if (session) await upsertSession(client, token, session);
        }
        for (const id of dirty.seeds) {
          const seed = snapshot.seeds[id];
          if (seed) await upsertSeed(client, id, seed);
        }
        for (const id of dirty.invoices) {
          const invoice = snapshot.invoices.find((entry) => entry.id === id);
          if (invoice) await upsertInvoice(client, invoice);
        }
        for (const id of dirty.deposits) {
          const deposit = snapshot.deposits.find((entry) => entry.id === id);
          if (deposit) await upsertDeposit(client, deposit);
        }
        for (const id of dirty.depositIntents) {
          const intent = snapshot.depositIntents.find((entry) => entry.id === id);
          if (intent) {
            await client.query(
              `insert into deposit_intents (id, user_id, doc, created_at) values ($1, $2, $3::jsonb, $4::timestamptz)
               on conflict (id) do nothing`,
              [intent.id, intent.userId, JSON.stringify(intent), intent.at],
            );
          }
        }
        for (const id of dirty.tickets) {
          const ticket = snapshot.tickets.find((entry) => entry.id === id);
          if (ticket) await upsertTicket(client, ticket);
        }
        for (const id of dirty.battles) {
          const battle = snapshot.battles.find((entry) => entry.id === id);
          if (battle) await upsertBattle(client, battle);
        }
        for (const id of dirty.promos) {
          const promo = snapshot.promos.find((entry) => entry.id === id);
          if (promo) await upsertPromo(client, promo);
        }
        for (const id of dirty.feed) {
          const event = snapshot.feed.find((entry) => entry.id === id);
          if (event) await insertFeed(client, event);
        }
        for (const id of dirty.audit) {
          const entry = snapshot.audit.find((item) => item.id === id);
          if (entry) await insertAudit(client, entry);
        }
        for (const key of dirty.settings) {
          const value = snapshot.settings?.[key];
          if (value !== undefined) {
            await client.query(
              `insert into app_settings (key, doc, updated_at) values ($1, $2::jsonb, now())
               on conflict (key) do update set doc = excluded.doc, updated_at = now()`,
              [key, JSON.stringify(value)],
            );
          }
        }
        for (const row of ledger) {
          await client.query(
            `insert into ledger_entries (id, user_id, kind, amount, balance_after, ref, note, created_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)
             on conflict (id) do nothing`,
            [row.id, row.userId, row.kind, row.amount, row.balanceAfter, row.ref ?? null, row.note ?? null, row.at],
          );
        }
        await prune(client, 'feed_events', FEED_LIMIT);
        await prune(client, 'audit_log', AUDIT_LIMIT);
        await prune(client, 'deposit_intents', 20_000);
        await client.query('commit');
      } catch (error) {
        try {
          await client.query('rollback');
        } catch {
          /* соединение уже могло умереть */
        }
        throw error;
      } finally {
        client.release();
      }
    },

    /**
     * Замок на предметы Steam. Уникальный asset_id в deposit_claims не даёт двум
     * репликам принять один скин. Документ и замки пишутся одной транзакцией:
     * если предмет занят, не остаётся «висящей» заявки без предметов.
     */
    async claimDeposit(deposit: SkinDeposit) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        await upsertDeposit(client, deposit);
        for (const item of deposit.items) {
          await client.query(
            `insert into deposit_claims (asset_id, deposit_id, user_id)
             values ($1, $2, $3)
             on conflict (asset_id) do nothing`,
            [item.assetId, deposit.id, deposit.userId],
          );
          // `returning` при conflict ведёт себя по-разному в pg и pg-mem,
          // поэтому владельца замка читаем отдельно: так поведение одинаковое.
          const owner = await client.query(
            'select deposit_id from deposit_claims where asset_id = $1',
            [item.assetId],
          );
          if (String(owner.rows[0]?.deposit_id ?? '') !== deposit.id) {
            await client.query('rollback');
            return { ok: false as const, assetId: item.assetId };
          }
        }
        await client.query('commit');
        return { ok: true as const };
      } catch (error) {
        try {
          await client.query('rollback');
        } catch {
          /* соединение уже могло умереть */
        }
        throw error;
      } finally {
        client.release();
      }
    },

    async backfillDepositClaims(deposits: SkinDeposit[]) {
      const client = await pool.connect();
      let inserted = 0;
      try {
        await client.query('begin');
        for (const deposit of deposits) {
          if (deposit.status === 'rejected') continue;
          for (const item of deposit.items) {
            if (!item.assetId) continue;
            const exists = await client.query(
              'select 1 from deposit_claims where asset_id = $1',
              [item.assetId],
            );
            if (exists.rows.length > 0) continue;
            await client.query(
              `insert into deposit_claims (asset_id, deposit_id, user_id, created_at)
               values ($1, $2, $3, $4::timestamptz)
               on conflict (asset_id) do nothing`,
              [item.assetId, deposit.id, deposit.userId, deposit.createdAt],
            );
            inserted += 1;
          }
        }
        await client.query('commit');
        return inserted;
      } catch (error) {
        try {
          await client.query('rollback');
        } catch {
          /* соединение уже могло умереть */
        }
        throw error;
      } finally {
        client.release();
      }
    },

    async saveDepositDecision(deposit: SkinDeposit, releaseClaims: boolean) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        await upsertDeposit(client, deposit);
        if (releaseClaims) {
          await client.query('delete from deposit_claims where deposit_id = $1', [deposit.id]);
        }
        await client.query('commit');
      } catch (error) {
        try {
          await client.query('rollback');
        } catch {
          /* соединение уже могло умереть */
        }
        throw error;
      } finally {
        client.release();
      }
    },

    /**
     * Поднимает сессию второй реплики: cookie пришла на процесс, который этот
     * вход не создавал. Отдаём и пользователя, чтобы не ходить в БД дважды.
     */
    async loadSession(token) {
      const result = await pool.query(
        `select s.user_id, s.created_at, s.expires_at, s.ip, s.user_agent, u.doc
           from sessions s join users u on u.id = s.user_id
          where s.token = $1 and s.expires_at > now()`,
        [token],
      );
      const row = result.rows[0];
      if (!row) return null;
      const doc = row.doc as User;
      const created = new Date(row.created_at as string | Date);
      const expires = new Date(row.expires_at as string | Date);
      if (Number.isNaN(created.getTime()) || Number.isNaN(expires.getTime())) return null;
      return {
        user: doc,
        session: {
          userId: String(row.user_id),
          createdAt: created.toISOString(),
          ip: row.ip ? String(row.ip) : null,
          userAgent: row.user_agent ? String(row.user_agent) : null,
          lastSeenAt: new Date().toISOString(),
          expiresAt: expires.toISOString(),
        },
      };
    },

    async ping() {
      try {
        await pool.query('select 1');
        return true;
      } catch {
        return false;
      }
    },

    async loadUser(id) {
      const result = await pool.query('select doc from users where id = $1', [id]);
      return (result.rows[0]?.doc as User | undefined) ?? null;
    },

    async dropSessionsForUser(userId) {
      const result = await pool.query('delete from sessions where user_id = $1 returning token', [userId]);
      return result.rows.map((row) => String(row.token));
    },

    async ledgerTotals() {
      const result = await pool.query(
        'select user_id, sum(amount) as total from ledger_entries group by user_id',
      );
      const totals: Record<string, number> = {};
      for (const row of result.rows) totals[String(row.user_id)] = Number(row.total ?? 0);
      return totals;
    },

    async close() {
      const maybePool = pool as Connectable & { end?: () => Promise<void> };
      if (typeof maybePool.end === 'function') await maybePool.end();
    },
  };
}

/* ─────────────────────────── выбор бэкенда ─────────────────────────── */

export async function createBackend(options: {
  driver?: string;
  statePath?: string;
  databaseUrl?: string;
}): Promise<StoreBackend> {
  const driver = (options.driver ?? process.env.STORE_DRIVER ?? 'json').toLowerCase();
  if (driver === 'json') {
    return createJsonBackend(options.statePath ?? process.env.STATE_PATH ?? 'var/state.json');
  }
  if (driver === 'postgres' || driver === 'pg') {
    const url = options.databaseUrl ?? process.env.DATABASE_URL ?? '';
    if (!url) {
      throw new Error('STORE_DRIVER=postgres требует DATABASE_URL');
    }
    const { Pool } = await import('pg');
    const pool = new Pool({
      connectionString: url,
      max: Number(process.env.DATABASE_POOL ?? 5),
      ssl: process.env.DATABASE_SSL === 'require' ? { rejectUnauthorized: false } : undefined,
    });
    return createPostgresBackend(pool as unknown as Connectable);
  }
  throw new Error(`Неизвестный STORE_DRIVER=${driver}: ожидается json или postgres`);
}
