import { randomUUID } from 'node:crypto';
import { PLAY_MODES } from '../shared/types.ts';
import type {
  AuditEntry,
  Battle,
  DepositIntent,
  DepositStage,
  DropEvent,
  HistoryEntry,
  InventoryItem,
  Invoice,
  LedgerEntry,
  LedgerKind,
  NotificationItem,
  PromoCode,
  SkinDeposit,
  Ticket,
  User,
} from '../shared/types.ts';
import { newClientSeed, newServerSeed, hash256 } from '../shared/rng.ts';
import { deviceLabel, maskIp, type SessionView } from '../shared/sessions.ts';
import { emptyQuestState, emptyRakebackState } from '../shared/rewards.ts';
import { normalizePromoCode } from '../shared/promos.ts';
import {
  createBackend,
  dirtyCount,
  emptyDirty,
  mergeDirty,
  type DirtyState,
  type LedgerRow,
  type Persisted,
  type SessionRecord,
} from './db/backend.ts';

/**
 * Хранилище: состояние в памяти + изменённые строки в бэкенд.
 * Бэкенд выбирается через env: `STORE_DRIVER=json` (файл) или `STORE_DRIVER=postgres` (DATABASE_URL).
 * Контракт одинаковый, поэтому роуты не знают, где лежат данные.
 */

const emptyState: Persisted = {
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
  promos: [],
  settings: {},
};

/** Книга режимов: чистим мусор из старых JSON, чтобы P&L не считал NaN. */
function normalizeModes(raw: User['stats']['modes']): User['stats']['modes'] {
  if (!raw || typeof raw !== 'object') return {};
  const out: NonNullable<User['stats']['modes']> = {};
  for (const mode of PLAY_MODES) {
    const row = raw[mode];
    if (!row || typeof row !== 'object') continue;
    out[mode] = {
      stake: Math.max(0, Math.round(Number(row.stake) || 0)),
      payout: Math.max(0, Math.round(Number(row.payout) || 0)),
    };
  }
  return out;
}

/** Состояние из старой версии могло не знать про поля профиля — добиваем дефолтами. */
export function normalizeUser(raw: User): User {
  /** Старые профили не знали createdAt — берём самую раннюю дату из их же записей. */
  const earliest = raw.createdAt
    ? raw.createdAt
    : [
        ...(raw.history ?? []).map((entry) => entry.at),
        ...(raw.ledger ?? []).map((entry) => entry.at),
        ...(raw.withdrawals ?? []).map((entry) => entry.createdAt),
      ]
        .filter((value): value is string => Boolean(value))
        .sort()[0] ?? null;
  return {
    ...raw,
    createdAt: earliest,
    tradeUrl: raw.tradeUrl ?? '',
    inventory: raw.inventory ?? [],
    history: raw.history ?? [],
    // Сохраняем все пожизненные счётчики: раньше нормализация молча теряла
    // battles/sales/bonusValue/upgradeWon после рестарта, и P&L «худел» на глазах.
    stats: {
      ...(raw.stats ?? {}),
      opened: raw.stats?.opened ?? 0,
      spent: raw.stats?.spent ?? 0,
      won: raw.stats?.won ?? 0,
      best: raw.stats?.best ?? 0,
      upgrades: raw.stats?.upgrades ?? 0,
      contracts: raw.stats?.contracts ?? 0,
      battles: Math.max(0, Math.round(Number(raw.stats?.battles) || 0)),
      sales: Math.max(0, Math.round(Number(raw.stats?.sales) || 0)),
      soldValue: Math.max(0, Math.round(Number(raw.stats?.soldValue) || 0)),
      soldPayout: Math.max(0, Math.round(Number(raw.stats?.soldPayout) || 0)),
      bonusValue: Math.max(0, Math.round(Number(raw.stats?.bonusValue) || 0)),
      upgradeWon: Math.max(0, Math.round(Number(raw.stats?.upgradeWon) || 0)),
      modes: normalizeModes(raw.stats?.modes),
    },
    publicProfile: raw.publicProfile === true,
    dailyClaimedAt: raw.dailyClaimedAt ?? null,
    freeCaseAt: raw.freeCaseAt ?? null,
    freeCaseWagerBase: Math.max(0, Math.round(Number(raw.freeCaseWagerBase) || 0)),
    freeCaseLog: Array.isArray(raw.freeCaseLog)
      ? raw.freeCaseLog
          .filter((entry) => entry && typeof entry.at === 'string')
          .slice(0, 90)
          .map((entry) => ({ at: entry.at, value: Math.max(0, Math.round(Number(entry.value) || 0)) }))
      : [],
    promos: raw.promos ?? [],
    blocked: raw.blocked ?? false,
    withdrawals: raw.withdrawals ?? [],
    depositedTotal: raw.depositedTotal ?? 0,
    ledger: raw.ledger ?? [],
    limits: {
      dailySpend: raw.limits?.dailySpend ?? 0,
      dailyLoss: raw.limits?.dailyLoss ?? 0,
      selfExclusionUntil: raw.limits?.selfExclusionUntil ?? null,
    },
    notifications: raw.notifications ?? [],
    refCode: raw.refCode ?? raw.id.slice(0, 8),
    referredBy: raw.referredBy ?? null,
    refSource: raw.refSource ?? null,
    referralEarned: raw.referralEarned ?? 0,
    referralCredited: raw.referralCredited ?? false,
    firstCaseGuaranteeUsed:
      typeof raw.firstCaseGuaranteeUsed === 'boolean'
        ? raw.firstCaseGuaranteeUsed
        : (raw.stats?.spent ?? 0) > 0,
    referralPayouts: Array.isArray(raw.referralPayouts)
      ? raw.referralPayouts
          .filter(
            (entry) =>
              entry &&
              typeof entry.id === 'string' &&
              typeof entry.inviteeId === 'string' &&
              typeof entry.availableAt === 'string' &&
              Number(entry.amount) > 0,
          )
          .slice(0, 200)
          .map((entry) => ({
            id: entry.id,
            inviteeId: entry.inviteeId,
            inviteeCode: String(entry.inviteeCode ?? entry.inviteeId.slice(0, 8)).slice(0, 12),
            inviteeName: String(entry.inviteeName ?? 'игрок').slice(0, 40),
            amount: Math.max(0, Math.round(Number(entry.amount) || 0)),
            percent: Math.max(0, Number(entry.percent) || 0),
            level: entry.level === 2 ? 2 : 1,
            createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
            availableAt: entry.availableAt,
            status: entry.status === 'paid' || entry.status === 'clawed' ? entry.status : 'pending',
            paidAt: typeof entry.paidAt === 'string' ? entry.paidAt : null,
            clawedAt: typeof entry.clawedAt === 'string' ? entry.clawedAt : null,
            source: typeof entry.source === 'string' ? entry.source : null,
          }))
      : [],
    referralReview:
      raw.referralReview === 'same_ip' || raw.referralReview === 'approved' || raw.referralReview === 'rejected'
        ? raw.referralReview
        : null,
    referralReviewAt: typeof raw.referralReviewAt === 'string' ? raw.referralReviewAt : null,
    depositBonusUsed: raw.depositBonusUsed ?? false,
    regIp: raw.regIp ?? null,
    lastIp: raw.lastIp ?? raw.regIp ?? null,
    kyc: raw.kyc ?? { status: 'none' },
    ageConfirmedAt: raw.ageConfirmedAt ?? null,
    xp: Math.max(0, Math.round(raw.xp ?? 0)),
    rewardedLevel: Math.max(1, Math.round(raw.rewardedLevel ?? 1)),
    quests: raw.quests ?? emptyQuestState(),
    rakeback: raw.rakeback ?? emptyRakebackState(),
    welcomeBonusAt: raw.welcomeBonusAt ?? null,
    caseStats: raw.caseStats && typeof raw.caseStats === 'object' ? raw.caseStats : {},
    fairReceipts: Array.isArray(raw.fairReceipts) ? raw.fairReceipts.slice(0, 60) : [],
    seedArchive: Array.isArray(raw.seedArchive) ? raw.seedArchive.slice(0, 20) : [],
  };
}

/** Срок жизни сессии: 14 дней. Активный игрок продлевает её, неактивный — теряет вход. */
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
/** Тот же срок в секундах для cookie: браузер и БД не должны расходиться. */
export const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;
/** Продлеваем только на активности раз в час и только у сессий, которым осталось меньше недели. */
const SESSION_TOUCH_MS = 60 * 60 * 1000;
const SESSION_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeState(parsed: Partial<Persisted> | null): Persisted {
  if (!parsed) return structuredClone(emptyState);
  return {
    users: (parsed.users ?? []).map(normalizeUser),
    sessions: Object.fromEntries(
      Object.entries((parsed.sessions ?? {}) as Record<string, SessionRecord | string>).map(([token, value]) => {
        if (typeof value === 'string') {
          // Старый формат: токен → userId. Даём такому входу полный срок, чтобы не разлогинить всех разом.
          const now = new Date();
          return [
            token,
            {
              userId: value,
              createdAt: now.toISOString(),
              lastSeenAt: now.toISOString(),
              expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
            } satisfies SessionRecord,
          ];
        }
        // Сессии, выданные до сокращения срока, не должны жить дольше 14 дней с этого запуска.
        const expiry = value.expiresAt ? new Date(value.expiresAt).getTime() : Number.NaN;
        const cap = Date.now() + SESSION_TTL_MS;
        return [token, Number.isFinite(expiry) && expiry < cap ? value : { ...value, expiresAt: new Date(cap).toISOString() }];
      }),
    ),
    feed: (parsed.feed ?? []).filter((event) => !(event as DropEvent & { demo?: boolean }).demo),
    audit: parsed.audit ?? [],
    seeds: parsed.seeds ?? {},
    invoices: parsed.invoices ?? [],
    tickets: parsed.tickets ?? [],
    battles: (parsed.battles ?? []).map((battle) => ({
      ...battle,
      players: (battle.players ?? []).map((player) => ({ ...player, value: player.value ?? 0 })),
      totalValue: battle.totalValue ?? 0,
      status: battle.status ?? 'waiting',
    })),
    promos: (parsed.promos ?? []).map((promo) => ({
      ...promo,
      uses: promo.uses ?? 0,
      maxUses: promo.maxUses ?? 1,
      active: promo.active ?? true,
      expiresAt: promo.expiresAt ?? null,
    })),
    settings: parsed.settings ?? {},
    depositIntents: Array.isArray(parsed.depositIntents)
      ? parsed.depositIntents
          .filter((intent) => intent && typeof intent.userId === 'string' && typeof intent.stage === 'string')
          .slice(-20_000)
      : [],
    deposits: (parsed.deposits ?? []).map((deposit) => ({
      ...deposit,
      items: deposit.items ?? [],
      totalValue: deposit.totalValue ?? 0,
      status: deposit.status ?? 'pending',
      updatedAt: deposit.updatedAt ?? deposit.createdAt,
    })),
  };
}

const backend = await createBackend({});
const state = normalizeState(await backend.load());

const users = new Map(state.users.map((u) => [u.id, u]));
const sessions = new Map(Object.entries(state.sessions));
/** Старые состояния могли хранить фейковые дропы ботов — в ленту они не попадают. */
const feed: DropEvent[] = state.feed.filter((event) => !(event as DropEvent & { demo?: boolean }).demo).slice(0, 40);
const audit: AuditEntry[] = state.audit.slice(0, 300);
/** Серверные сиды переживают перезапуск: хеш, опубликованный до ролла, остаётся верным. */
const secrets = new Map<string, string>(Object.entries(state.seeds));
const invoices = new Map<string, Invoice>(state.invoices.slice(-500).map((invoice) => [invoice.id, invoice]));
const deposits = new Map<string, SkinDeposit>(state.deposits.slice(-1000).map((deposit) => [deposit.id, deposit]));
/** Воронка пополнения: до 20 000 последних событий, старые уходят в БД-прунинг. */
const depositIntents: DepositIntent[] = state.depositIntents.slice(-20_000);
try {
  const backfilled = await backend.backfillDepositClaims?.([...deposits.values()]);
  if (backfilled) console.info(`[store] замки депозитов: добавлено ${backfilled}`);
} catch (error) {
  console.warn('[store] бэкфилл замков депозитов не удался — примените миграцию 008', error);
}
const tickets = new Map<string, Ticket>((state.tickets ?? []).slice(-2000).map((ticket) => [ticket.id, ticket]));
const promos = new Map<string, PromoCode>((state.promos ?? []).map((promo) => [promo.id, promo]));
const battles = new Map<string, Battle>((state.battles ?? []).slice(-500).map((battle) => [battle.id, battle]));
/** Настройки владельца. Читаются на старте, пишутся только через админку. */
const settings = new Map<string, unknown>(Object.entries(state.settings ?? {}));

let flushTimer: NodeJS.Timeout | null = null;
let flushing = false;
const dirty: DirtyState = emptyDirty();
/** Леджер — события, а не документы: копим и дописываем пачкой. */
const pendingLedger: LedgerRow[] = [];

function snapshot(): Persisted {
  return {
    users: [...users.values()],
    sessions: Object.fromEntries(sessions),
    feed: feed.slice(0, 40),
    audit: audit.slice(0, 300),
    seeds: Object.fromEntries(secrets),
    invoices: [...invoices.values()].slice(-500),
    depositIntents: depositIntents.slice(-20_000),
    promos: [...promos.values()],
    deposits: [...deposits.values()].slice(-1000),
    tickets: [...tickets.values()].slice(-2000),
    battles: [...battles.values()].slice(-500),
    settings: Object.fromEntries(settings),
  };
}

function takeDirty(): DirtyState {
  const taken = emptyDirty();
  mergeDirty(taken, dirty);
  for (const key of Object.keys(dirty) as (keyof DirtyState)[]) dirty[key].clear();
  return taken;
}

async function persistOnce() {
  if (flushing) return;
  if (dirtyCount(dirty) === 0 && pendingLedger.length === 0) return;
  flushing = true;
  const changes = takeDirty();
  const rows = pendingLedger.splice(0, pendingLedger.length);
  try {
    await backend.save(snapshot(), changes, rows);
  } catch (error) {
    mergeDirty(dirty, changes);
    pendingLedger.unshift(...rows);
    console.error('[store] не удалось сохранить изменения', error);
  } finally {
    flushing = false;
    if (dirtyCount(dirty) > 0 || pendingLedger.length > 0) scheduleFlush();
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void persistOnce();
  }, 120);
}

function flush() {
  scheduleFlush();
}

/** Дождаться записи перед выключением: SIGTERM, тесты, ручные скрипты. */
export async function flushNow(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (flushing) {
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  await persistOnce();
}

/** Живо ли хранилище: Postgres отвечает на `select 1`, JSON-файл читается. */
export async function storeHealthy(): Promise<boolean> {
  try {
    return (await backend.ping?.()) ?? true;
  } catch {
    return false;
  }
}

/** Счётчик несохранённых изменений — для healthcheck и тестов. */
export function pendingChanges(): number {
  return dirtyCount(dirty) + pendingLedger.length;
}

/** Сколько строк леджера ещё не дописано. */
export function ledgerPending(): number {
  return pendingLedger.length;
}

export function createUser(input: {
  name?: string;
  steamId?: string;
  balance?: number;
  referredBy?: string | null;
  refSource?: string | null;
  referralReview?: 'same_ip' | 'approved' | 'rejected' | null;
  regIp?: string | null;
}): User {
  const id = randomUUID();
  const serverSeed = newServerSeed();
  const user: User = {
    id,
    createdAt: new Date().toISOString(),
    name: input.name?.slice(0, 28) || `Гость ${id.slice(0, 4)}`,
    avatar: '',
    steamId: input.steamId ?? null,
    tradeUrl: '',
    balance: 0,
    inventory: [],
    history: [],
    stats: { opened: 0, spent: 0, won: 0, best: 0, upgrades: 0, contracts: 0, battles: 0, sales: 0 },
    clientSeed: newClientSeed(),
    serverSeedHash: hash256(serverSeed),
    nonce: 0,
    dailyClaimedAt: null,
    freeCaseAt: null,
    freeCaseWagerBase: 0,
    freeCaseLog: [],
    promos: [],
    blocked: false,
    withdrawals: [],
    depositedTotal: 0,
    ledger: [],
    limits: { dailySpend: 0, dailyLoss: 0, selfExclusionUntil: null },
    notifications: [],
    refCode: id.slice(0, 8),
    referredBy: input.referredBy ?? null,
    refSource: input.refSource ?? null,
    referralEarned: 0,
    referralCredited: false,
    referralPayouts: [],
    firstCaseGuaranteeUsed: false,
    referralReview: input.referralReview ?? null,
    referralReviewAt: input.referralReview ? new Date().toISOString() : null,
    depositBonusUsed: false,
    regIp: input.regIp ?? null,
    lastIp: input.regIp ?? null,
    kyc: { status: 'none' },
    ageConfirmedAt: null,
    xp: 0,
    rewardedLevel: 1,
    quests: emptyQuestState(),
    rakeback: emptyRakebackState(),
    welcomeBonusAt: null,
    crash: null,
    crashLast: null,
  };
  // Стартовый баланс (dev-вход) — тоже операция леджера, иначе сверка не сойдётся.
  const initial = Math.round(input.balance ?? 0);
  if (initial !== 0) applyBalance(user, initial, 'bonus', 'стартовый баланс');
  users.set(id, user);
  secrets.set(id, serverSeed);
  dirty.users.add(id);
  dirty.seeds.add(id);
  flush();
  return user;
}

export function secretOf(userId: string): string {
  let secret = secrets.get(userId);
  if (!secret) {
    secret = newServerSeed();
    secrets.set(userId, secret);
    dirty.seeds.add(userId);
    const user = users.get(userId);
    if (user) {
      user.serverSeedHash = hash256(secret);
      dirty.users.add(userId);
    }
  }
  return secret;
}

export function rotateSeed(user: User): { revealed: string; hash: string } {
  const previous = secretOf(user.id);
  const next = newServerSeed();
  secrets.set(user.id, next);
  dirty.seeds.add(user.id);
  user.serverSeedHash = hash256(next);
  user.nonce = 0;
  // Старый сид раскрывается навсегда: без архива квитанции открытий нельзя
  // проверить после перезагрузки страницы или следующей ротации.
  user.seedArchive = [
    { hash: hash256(previous), seed: previous, at: new Date().toISOString() },
    ...(user.seedArchive ?? []).filter((entry) => entry.hash !== hash256(previous)),
  ].slice(0, 20);
  dirty.users.add(user.id);
  flush();
  return { revealed: previous, hash: user.serverSeedHash };
}

/**
 * События сессий для других реплик: `add` — новый токен, `drop` — выход,
 * истечение или админский сброс. Подписчик публикует их в Redis (см. index.ts).
 */
export type SessionEvent =
  | { action: 'add'; token: string; userId: string }
  | { action: 'drop'; token: string }
  | { action: 'drop-user'; userId: string };
let sessionListener: ((event: SessionEvent) => void) | null = null;

export function onSessionChange(listener: ((event: SessionEvent) => void) | null) {
  sessionListener = listener;
}

function emitSession(event: SessionEvent) {
  try {
    sessionListener?.(event);
  } catch {
    // сломанный транспорт не должен ломать вход и выход
  }
}

/** Гонки гидратации одного токена: два параллельных запроса не должны сходить в БД дважды. */
const hydrating = new Map<string, Promise<User | null>>();
/** Негативный кэш: чужой/протухший токен не должен бить в БД на каждый запрос. */
const hydrationMisses = new Map<string, number>();
const HYDRATION_MISS_MS = 15_000;

/**
 * Поднимает сессию, созданную на другой реплике: смотрит в общий бэкенд
 * (Postgres) и кладёт найденное в локальный кэш. Для JSON-драйвера это no-op.
 */
export async function hydrateSession(token?: string): Promise<User | null> {
  if (!token) return null;
  const cached = userBySession(token);
  if (cached) return cached;
  if (!backend.loadSession) return null;
  const missAt = hydrationMisses.get(token);
  if (missAt && Date.now() - missAt < HYDRATION_MISS_MS) return null;
  const running = hydrating.get(token);
  if (running) return running;
  const task = (async () => {
    try {
      const found = await backend.loadSession!(token);
      if (!found) {
        hydrationMisses.set(token, Date.now());
        if (hydrationMisses.size > 5000) hydrationMisses.clear();
        return null;
      }
      if (!users.has(found.session.userId)) users.set(found.user.id, normalizeUser(found.user));
      sessions.set(token, { ...found.session, lastSeenAt: new Date().toISOString() });
      return users.get(found.session.userId) ?? null;
    } catch (error) {
      console.warn('[store] не удалось поднять сессию из БД', error);
      return null;
    } finally {
      hydrating.delete(token);
    }
  })();
  hydrating.set(token, task);
  return task;
}

const hydratingUsers = new Map<string, Promise<User | null>>();

/** Поднимает профиль, созданный на другой реплике (админка, поддержка). */
export async function hydrateUser(id: string): Promise<User | null> {
  const local = users.get(id);
  if (local) return local;
  if (!backend.loadUser) return null;
  const running = hydratingUsers.get(id);
  if (running) return running;
  const task = (async () => {
    try {
      const found = await backend.loadUser!(id);
      if (!found) return null;
      const user = normalizeUser(found);
      if (!users.has(user.id)) users.set(user.id, user);
      return users.get(user.id) ?? null;
    } catch (error) {
      console.warn('[store] не удалось поднять профиль из БД', error);
      return null;
    } finally {
      hydratingUsers.delete(id);
    }
  })();
  hydratingUsers.set(id, task);
  return task;
}

/** Забыть сессию по событию другой реплики — без записи в бэкенд, там уже удалено. */
export function forgetSession(token: string): void {
  sessions.delete(token);
  dirty.sessions.delete(token);
  dirty.droppedSessions.delete(token);
}

/** То же для всех сессий профиля: админский сброс, пришедший с другой реплики. */
export function forgetUserSessions(userId: string): void {
  for (const [token, session] of sessions) {
    if (session.userId !== userId) continue;
    sessions.delete(token);
    dirty.sessions.delete(token);
    dirty.droppedSessions.delete(token);
  }
}

export function createSession(
  userId: string,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): string {
  const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
  const now = new Date();
  sessions.set(token, {
    userId,
    createdAt: now.toISOString(),
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
    lastSeenAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
  });
  dirty.sessions.add(token);
  dirty.droppedSessions.delete(token);
  flush();
  emitSession({ action: 'add', token, userId });
  return token;
}

export function userBySession(token?: string): User | null {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  const now = Date.now();
  if (new Date(session.expiresAt).getTime() <= now) {
    // Истёкшую сессию выкидываем из хранилища, а не просто «не пускаем».
    sessions.delete(token);
    dirty.sessions.delete(token);
    dirty.droppedSessions.add(token);
    flush();
    return null;
  }
  const lastSeen = new Date(session.lastSeenAt).getTime();
  const left = new Date(session.expiresAt).getTime() - now;
  if (now - lastSeen > SESSION_TOUCH_MS && left < SESSION_REFRESH_WINDOW_MS) {
    session.lastSeenAt = new Date(now).toISOString();
    session.expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
    dirty.sessions.add(token);
    flush();
  }
  return users.get(session.userId) ?? null;
}

/**
 * Список входов для владельца: токен заменён коротким id (хеш), IP маскирован,
 * User-Agent превращён в «Chrome · Windows». Полные значения остаются на сервере.
 */
export function userSessionViews(userId: string, currentToken?: string): SessionView[] {
  const now = Date.now();
  const rows: SessionView[] = [];
  for (const [token, session] of sessions) {
    if (session.userId !== userId || new Date(session.expiresAt).getTime() <= now) continue;
    rows.push({
      id: hash256(token).slice(0, 16),
      current: token === currentToken,
      device: deviceLabel(session.userAgent),
      ipMasked: maskIp(session.ip),
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
    });
  }
  return rows.sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt));
}

/** Закрыть один вход по публичному id. Текущую сессию так не закрываем: для неё есть выход. */
export function revokeUserSessionById(userId: string, publicId: string, currentToken?: string): boolean {
  if (!/^[a-f0-9]{16}$/.test(publicId)) return false;
  for (const [token, session] of sessions) {
    if (session.userId !== userId || token === currentToken) continue;
    if (hash256(token).slice(0, 16) !== publicId) continue;
    dropSession(token);
    return true;
  }
  return false;
}

/** Сколько живых сессий у профиля (для админки и антифрода). */
export function userSessionsCount(userId: string): number {
  const now = Date.now();
  let count = 0;
  for (const session of sessions.values()) {
    if (session.userId === userId && new Date(session.expiresAt).getTime() > now) count += 1;
  }
  return count;
}

/** Выйти на всех устройствах: `keepToken` оставляет текущую сессию, если нужно. */
export function dropUserSessions(userId: string, keepToken?: string): number {
  let dropped = 0;
  for (const [token, session] of sessions) {
    if (session.userId !== userId || token === keepToken) continue;
    sessions.delete(token);
    dirty.sessions.delete(token);
    dirty.droppedSessions.add(token);
    dropped += 1;
    emitSession({ action: 'drop', token });
  }
  // Удаление сессий фиксируем сразу: иначе другая реплика успеет поднять токен из БД.
  if (dropped > 0) void flushNow();
  return dropped;
}

/**
 * Админский сброс на любой реплике: локальные токены забываем, строки в общем
 * Postgres удаляем, остальным репликам шлём `drop-user`.
 */
export async function revokeUserSessions(userId: string): Promise<number> {
  const local = dropUserSessions(userId);
  let removed = local;
  if (backend.dropSessionsForUser) {
    try {
      const tokens = await backend.dropSessionsForUser(userId);
      removed = Math.max(removed, tokens.length);
    } catch (error) {
      console.warn('[store] не удалось удалить сессии из БД', error);
    }
  }
  emitSession({ action: 'drop-user', userId });
  return removed;
}

export function dropSession(token?: string) {
  if (!token) return;
  sessions.delete(token);
  dirty.sessions.delete(token);
  dirty.droppedSessions.add(token);
  // Сразу в БД, чтобы вторая реплика не воскресила токен запросом-гонкой.
  void flushNow();
  emitSession({ action: 'drop', token });
}

/**
 * Наблюдатель за историей: агрегаты (например, выплаты гонки) должны считать
 * каждый дроп, а не только последние 60 строк, которые остаются в профиле.
 */
let historyHook: ((user: User, entry: HistoryEntry) => void) | null = null;
let ledgerHook: ((user: User, entry: LedgerEntry) => void) | null = null;

export function setHistoryHook(hook: ((user: User, entry: HistoryEntry) => void) | null) {
  historyHook = hook;
}

export function setLedgerHook(hook: ((user: User, entry: LedgerEntry) => void) | null) {
  ledgerHook = hook;
}

export function addHistory(user: User, entry: HistoryEntry) {
  if (!user.history) user.history = [];
  user.history.unshift(entry);
  if (user.history.length > 60) user.history.length = 60;
  dirty.users.add(user.id);
  historyHook?.(user, entry);
}

export function createInvoice(userId: string, amount: number, provider: string, source?: string): Invoice {
  const invoice: Invoice = {
    id: randomUUID(),
    userId,
    amount,
    status: 'pending',
    provider,
    createdAt: new Date().toISOString(),
    ...(source ? { source: source.slice(0, 32) } : {}),
  };
  invoices.set(invoice.id, invoice);
  dirty.invoices.add(invoice.id);
  flush();
  return invoice;
}

export function invoiceById(id: string): Invoice | null {
  return invoices.get(id) ?? null;
}

export function invoiceFor(userId: string, id: string): Invoice | null {
  const invoice = invoices.get(id);
  return invoice && invoice.userId === userId ? invoice : null;
}

export function saveInvoice(invoice: Invoice) {
  invoices.set(invoice.id, invoice);
  dirty.invoices.add(invoice.id);
  flush();
}

export function allInvoices(): Invoice[] {
  return [...invoices.values()];
}

export function userBySteamId(steamId: string): User | null {
  for (const user of users.values()) {
    if (user.steamId === steamId) return user;
  }
  return null;
}

export function userById(id: string): User | null {
  return users.get(id) ?? null;
}

export type DepositCreateResult =
  | { ok: true; deposit: SkinDeposit }
  | { ok: false; assetId: string };

/**
 * Создаёт заявку и пытается поставить замок на каждый asset_id.
 *
 * JSON-бэкенд однопроцессный: хватает проверки по памяти. Postgres пишет документ
 * и замки одной транзакцией, поэтому гонка двух реплик заканчивается конфликтом,
 * а не двумя заявками на один скин.
 */
export async function createDeposit(input: {
  userId: string;
  items: SkinDeposit['items'];
  totalValue: number;
  risk?: SkinDeposit['risk'];
}): Promise<DepositCreateResult> {
  const at = new Date().toISOString();
  const deposit: SkinDeposit = {
    id: randomUUID(),
    userId: input.userId,
    items: input.items,
    totalValue: input.totalValue,
    status: 'pending',
    createdAt: at,
    updatedAt: at,
    ...(input.risk ? { risk: input.risk } : {}),
  };

  if (backend.claimDeposit) {
    const claimed = await backend.claimDeposit(deposit);
    if (!claimed.ok) return claimed;
    deposits.set(deposit.id, deposit);
    // Документ уже записан транзакцией; повторно помечать его dirty не нужно.
    return { ok: true, deposit };
  }

  const claimedNow = new Set(
    [...deposits.values()]
      .filter((entry) => entry.status !== 'rejected')
      .flatMap((entry) => entry.items.map((item) => item.assetId)),
  );
  const busy = deposit.items.find((item) => claimedNow.has(item.assetId));
  if (busy) return { ok: false, assetId: busy.assetId };

  deposits.set(deposit.id, deposit);
  dirty.deposits.add(deposit.id);
  flush();
  return { ok: true, deposit };
}

export function depositById(id: string): SkinDeposit | null {
  return deposits.get(id) ?? null;
}

export function saveDeposit(deposit: SkinDeposit) {
  deposits.set(deposit.id, deposit);
  dirty.deposits.add(deposit.id);
  flush();
}

/**
 * Фиксирует решение по заявке. При отказе замки снимаются в той же транзакции:
 * игрок сможет отправить предметы снова, и предмет не останется «занятым» навсегда.
 */
export async function saveDepositDecision(deposit: SkinDeposit, releaseClaims: boolean): Promise<void> {
  if (backend.saveDepositDecision) {
    await backend.saveDepositDecision(deposit, releaseClaims);
    deposits.set(deposit.id, deposit);
    dirty.deposits.delete(deposit.id);
    return;
  }
  deposits.set(deposit.id, deposit);
  dirty.deposits.add(deposit.id);
  flush();
}

/** Запись шага воронки. Повторный page_view в течение 30 минут не плодит события. */
export function recordDepositIntent(input: {
  userId: string;
  stage: DepositStage;
  amount?: number;
  items?: number;
  source?: string | null;
  ref?: string | null;
  at?: string;
}): DepositIntent | null {
  const at = input.at ?? new Date().toISOString();
  if (input.stage === 'page_view') {
    const since = Date.now() - 30 * 60_000;
    const recent = depositIntents.some(
      (intent) =>
        intent.userId === input.userId &&
        intent.stage === 'page_view' &&
        new Date(intent.at).getTime() >= since,
    );
    if (recent) return null;
  }
  const cleanSource = String(input.source ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'direct';
  const intent: DepositIntent = {
    id: randomUUID(),
    userId: input.userId,
    stage: input.stage,
    amount: Math.max(0, Math.min(50_000, Math.round(Number(input.amount) || 0))),
    items: Math.max(0, Math.min(20, Math.round(Number(input.items) || 0))),
    source: cleanSource,
    ref: input.ref ? String(input.ref).slice(0, 80) : null,
    at,
  };
  depositIntents.push(intent);
  if (depositIntents.length > 20_000) depositIntents.splice(0, depositIntents.length - 20_000);
  dirty.depositIntents.add(intent.id);
  flush();
  return intent;
}

export function allDepositIntents(): DepositIntent[] {
  return [...depositIntents];
}

export function depositsFor(userId: string): SkinDeposit[] {
  return [...deposits.values()].filter((deposit) => deposit.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function allDeposits(): SkinDeposit[] {
  return [...deposits.values()].slice(-500);
}

/** Уведомление в колокольчик: копится до 50 последних. */
export function notify(user: User, input: Omit<NotificationItem, 'id' | 'at' | 'read'>): NotificationItem {
  const item: NotificationItem = {
    id: randomUUID(),
    at: new Date().toISOString(),
    read: false,
    ...input,
  };
  if (!user.notifications) user.notifications = [];
  user.notifications.unshift(item);
  if (user.notifications.length > 50) user.notifications.length = 50;
  dirty.users.add(user.id);
  updateUser(user);
  return item;
}

export function userByRefCode(code: string): User | null {
  const clean = code.trim().toLowerCase();
  if (!clean) return null;
  for (const user of users.values()) {
    if (user.refCode.toLowerCase() === clean) return user;
  }
  return null;
}

export function createTicket(input: { userId: string; subject: string; text: string }): Ticket {
  const at = new Date().toISOString();
  const ticket: Ticket = {
    id: randomUUID(),
    userId: input.userId,
    subject: input.subject.slice(0, 120),
    status: 'open',
    createdAt: at,
    updatedAt: at,
    messages: [{ id: randomUUID(), at, author: 'user', text: input.text.slice(0, 2000) }],
  };
  tickets.set(ticket.id, ticket);
  dirty.tickets.add(ticket.id);
  flush();
  return ticket;
}

export function ticketById(id: string): Ticket | null {
  return tickets.get(id) ?? null;
}

export function ticketsFor(userId: string): Ticket[] {
  return [...tickets.values()].filter((ticket) => ticket.userId === userId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function allTickets(): Ticket[] {
  return [...tickets.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function saveTicket(ticket: Ticket) {
  ticket.updatedAt = new Date().toISOString();
  tickets.set(ticket.id, ticket);
  dirty.tickets.add(ticket.id);
  flush();
}

export function allUsers(): User[] {
  return [...users.values()];
}

/**
 * Удаляет автоматических смоук-ботов, их тикеты, сессии и временные SMOKE-промокоды,
 * чтобы живая касса и админка владельца оставались кристально чистыми после автотестов.
 */
export function purgeAutomatedSmokeData(
  isBotName: (name: string) => boolean,
  previewNames: readonly string[] = ['bubs_preview'],
  previewSteamId = 'dev-preview-owner',
): {
  removedUsers: number;
  removedTickets: number;
  removedPromos: number;
  removedFeedDrops: number;
  removedBattles: number;
} {
  const botIds = new Set<string>();
  const previewNameNorms = new Set(
    previewNames.map((n) => n.trim().toLowerCase()).filter(Boolean),
  );
  for (const [id, u] of users.entries()) {
    // Дубликаты предпросмотра — профили с тем же именем, что у канонического
    // владельца предпросмотра (текущее или историческое), но без его steamId
    // (бессессионные клоны, оставшиеся от автотестов или старых загрузок).
    // Они раздували кассу фантомными депозитами и обязательствами — вычищаем.
    const isDuplicatePreviewClone =
      previewNameNorms.has(u.name.trim().toLowerCase()) && u.steamId !== previewSteamId;
    if (isBotName(u.name) || isDuplicatePreviewClone) {
      botIds.add(id);
      users.delete(id);
      dirty.users.delete(id);
    }
  }
  for (const [token, sess] of sessions.entries()) {
    if (botIds.has(sess.userId)) {
      sessions.delete(token);
      dirty.sessions.delete(token);
      dirty.droppedSessions.add(token);
    }
  }
  let removedTickets = 0;
  for (const [tid, t] of tickets.entries()) {
    if (botIds.has(t.userId)) {
      tickets.delete(tid);
      removedTickets += 1;
    }
  }
  let removedPromos = 0;
  for (const [pid, p] of promos.entries()) {
    if (/^SMOKE/i.test(p.code)) {
      promos.delete(pid);
      removedPromos += 1;
    }
  }
  let removedFeedDrops = 0;
  for (let i = feed.length - 1; i >= 0; i -= 1) {
    const drop = feed[i]!;
    if (isBotName(drop.userName) || /^Гость\s+\d+/i.test(drop.userName) || drop.caseName.includes('· баттл')) {
      feed.splice(i, 1);
      removedFeedDrops += 1;
    }
  }
  let removedBattles = 0;
  for (const [bid, b] of battles.entries()) {
    const hasSmokePlayer = (b.players ?? []).some(
      (p) => botIds.has(p.userId) || (!p.userId.startsWith('bot:') && isBotName(p.name)),
    );
    if (hasSmokePlayer) {
      battles.delete(bid);
      dirty.battles.delete(bid);
      removedBattles += 1;
    }
  }
  if (
    botIds.size > 0 ||
    removedTickets > 0 ||
    removedPromos > 0 ||
    removedFeedDrops > 0 ||
    removedBattles > 0
  ) {
    flush();
  }
  return {
    removedUsers: botIds.size,
    removedTickets,
    removedPromos,
    removedFeedDrops,
    removedBattles,
  };
}

export function sessionCount(): number {
  const now = Date.now();
  let alive = 0;
  for (const session of sessions.values()) {
    if (new Date(session.expiresAt).getTime() > now) alive += 1;
  }
  return alive;
}

export function addAudit(entry: AuditEntry) {
  audit.unshift(entry);
  if (audit.length > 300) audit.length = 300;
  dirty.audit.add(entry.id);
  flush();
}

export function auditSnapshot(limit = 40): AuditEntry[] {
  return audit.slice(0, limit);
}

export function updateUser(user: User) {
  users.set(user.id, user);
  dirty.users.add(user.id);
  flush();
}

export function pushFeed(event: DropEvent, persist = true) {
  feed.unshift(event);
  if (feed.length > 40) feed.length = 40;
  if (persist) {
    dirty.feed.add(event.id);
    flush();
  }
}

export function feedSnapshot(limit = 18): DropEvent[] {
  return feed.slice(0, limit);
}

export function createBattle(battle: Battle): Battle {
  battles.set(battle.id, battle);
  dirty.battles.add(battle.id);
  flush();
  return battle;
}

export function battleById(id: string): Battle | null {
  return battles.get(id) ?? null;
}

export function allBattles(): Battle[] {
  return [...battles.values()];
}

/* ─────────────────────────── промокоды ─────────────────────────── */

export function allPromos(): PromoCode[] {
  return [...promos.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function promoByCode(raw: string): PromoCode | null {
  const code = normalizePromoCode(raw);
  for (const promo of promos.values()) {
    if (promo.code === code) return promo;
  }
  return null;
}

export function createPromo(input: {
  code: string;
  kind?: 'balance' | 'deposit_percent';
  amount: number;
  percent?: number;
  minDeposit?: number;
  freeDrumSpin?: boolean;
  maxUses: number;
  expiresAt: string | null;
  createdBy: string;
}): PromoCode {
  const kind = input.kind === 'deposit_percent' ? 'deposit_percent' : 'balance';
  const percent = kind === 'deposit_percent' ? Math.max(1, Math.min(100, Math.round(input.percent ?? input.amount))) : undefined;
  const promo: PromoCode = {
    id: randomUUID(),
    code: normalizePromoCode(input.code),
    kind,
    amount: kind === 'deposit_percent' ? (percent ?? 15) : Math.round(input.amount),
    percent,
    minDeposit: input.minDeposit && input.minDeposit > 0 ? Math.round(input.minDeposit) : undefined,
    freeDrumSpin: Boolean(input.freeDrumSpin),
    maxUses: Math.max(1, Math.round(input.maxUses)),
    uses: 0,
    createdAt: new Date().toISOString(),
    createdBy: input.createdBy,
    expiresAt: input.expiresAt,
    active: true,
  };
  promos.set(promo.id, promo);
  dirty.promos.add(promo.id);
  flush();
  return promo;
}

export function savePromo(promo: PromoCode) {
  promos.set(promo.id, promo);
  dirty.promos.add(promo.id);
  flush();
}

export function saveBattle(battle: Battle) {
  battles.set(battle.id, battle);
  dirty.battles.add(battle.id);
  flush();
}

/** Публичная страница дропа: ищем предмет в инвентарях по uid. */
export function inventoryItemByUid(uid: string): { user: User; item: InventoryItem } | null {
  for (const user of users.values()) {
    const found = user.inventory.find((entry) => entry.uid === uid);
    if (found) return { user, item: found };
  }
  return null;
}

export function sellItem(user: User, uid: string, rate = 0.9): InventoryItem | null {
  const index = user.inventory.findIndex((i) => i.uid === uid);
  if (index < 0) return null;
  const [item] = user.inventory.splice(index, 1);
  const share = Math.min(1, Math.max(0.5, Number(rate) || 0.9));
  const payout = Math.round(item.item.price * share);
  user.stats.soldValue = Math.round((user.stats.soldValue ?? 0) + item.item.price);
  user.stats.soldPayout = Math.round((user.stats.soldPayout ?? 0) + payout);
  user.stats.sales = (user.stats.sales ?? 0) + 1;
  applyBalance(user, payout, 'sale', `продажа: ${item.item.name}`);
  updateUser(user);
  return item;
}

/** Единая точка изменения баланса: каждая операция попадает в леджер. */
export function applyBalance(
  user: User,
  delta: number,
  kind: LedgerKind,
  note?: string,
  ref?: string,
): LedgerEntry {
  user.balance += delta;
  if (kind === 'bonus' && delta > 0 && note !== 'стартовый баланс' && note !== 'пополнение предпросмотра') {
    user.stats.bonusValue = Math.round((user.stats.bonusValue ?? 0) + delta);
  }
  const entry: LedgerEntry = {
    id: randomUUID(),
    at: new Date().toISOString(),
    kind,
    amount: delta,
    balanceAfter: user.balance,
    ref,
    note,
  };
  if (!user.ledger) user.ledger = [];
  user.ledger.unshift(entry);
  if (user.ledger.length > 200) user.ledger.length = 200;
  dirty.users.add(user.id);
  ledgerHook?.(user, entry);
  pendingLedger.push({
    id: entry.id,
    userId: user.id,
    kind: entry.kind,
    amount: entry.amount,
    balanceAfter: entry.balanceAfter,
    ref: entry.ref,
    note: entry.note,
    at: entry.at,
  });
  flush();
  return entry;
}

/**
 * Корректирующая строка леджера без изменения баланса. Нужна для сверки:
 * баланс — источник истины, недостающая разница дописывается в append-only
 * леджер, чтобы расхождение не «исчезало» и каждая копейка имела строку.
 */
export function appendLedgerCorrection(user: User, amount: number, note: string, ref: string): LedgerEntry {
  const entry: LedgerEntry = {
    id: randomUUID(),
    at: new Date().toISOString(),
    kind: 'adjust',
    amount: Math.round(amount),
    balanceAfter: Math.round(user.balance),
    ref,
    note,
  };
  if (!user.ledger) user.ledger = [];
  user.ledger.unshift(entry);
  if (user.ledger.length > 200) user.ledger.length = 200;
  updateUser(user);
  pendingLedger.push({
    id: entry.id,
    userId: user.id,
    kind: entry.kind,
    amount: entry.amount,
    balanceAfter: entry.balanceAfter,
    ref: entry.ref,
    note: entry.note,
    at: entry.at,
  });
  flush();
  return entry;
}

/* ─────────────────────────── настройки владельца ─────────────────────────── */

/**
 * Документ настроек по ключу. Возвращаем копию: случайная мутация объекта
 * в роуте не должна менять состояние до явного `saveSetting`.
 */
export function getSetting<T>(key: string): T | null {
  if (!settings.has(key)) return null;
  return structuredClone(settings.get(key)) as T;
}

/** Запоминает настройку и ставит её в очередь записи (JSON-файл или Postgres). */
export function saveSetting(key: string, value: unknown): void {
  settings.set(key, structuredClone(value));
  dirty.settings.add(key);
  flush();
}

export interface LedgerMismatch {
  userId: string;
  name: string;
  balance: number;
  ledger: number;
  diff: number;
}

/**
 * Сверка: сумма операций append-only леджера должна совпадать с балансом пользователя.
 * Вызывать из админки; проверяет только пользователей, у которых в леджере есть строки —
 * для старых профилей сначала нужен `backfillLedger`.
 */
export async function reconcileLedger(): Promise<{
  ok: boolean;
  checkedAt: string;
  users: number;
  ledgerUsers: number;
  mismatchCount: number;
  mismatches: LedgerMismatch[];
}> {
  await flushNow();
  const totals = await backend.ledgerTotals();
  const mismatches: LedgerMismatch[] = [];
  let ledgerUsers = 0;
  for (const user of users.values()) {
    if (!(user.id in totals)) continue;
    ledgerUsers += 1;
    const ledger = Math.round(totals[user.id] ?? 0);
    const balance = Math.round(user.balance);
    if (ledger !== balance) {
      mismatches.push({ userId: user.id, name: user.name, balance, ledger, diff: balance - ledger });
    }
  }
  return {
    ok: mismatches.length === 0,
    checkedAt: new Date().toISOString(),
    users: users.size,
    ledgerUsers,
    mismatchCount: mismatches.length,
    mismatches: mismatches.slice(0, 50),
  };
}

/**
 * Вступительные остатки: у профилей, созданных до включения леджера, операций нет.
 * Пишем одну строку на текущий баланс — идемпотентно, повторный вызов ничего не добавляет.
 */
export async function backfillLedger(options: { dryRun?: boolean } = {}): Promise<{
  created: number;
  coveredUsers: number;
  scanned: number;
  alreadyCovered: number;
  zeroBalance: number;
  dryRun: boolean;
}> {
  await flushNow();
  const totals = await backend.ledgerTotals();
  const dryRun = options.dryRun === true;
  let created = 0;
  let scanned = 0;
  let alreadyCovered = 0;
  let zeroBalance = 0;
  for (const user of users.values()) {
    scanned += 1;
    if (user.id in totals) {
      alreadyCovered += 1;
      continue;
    }
    const amount = Math.round(user.balance);
    if (amount === 0) {
      zeroBalance += 1;
      continue;
    }
    if (dryRun) {
      created += 1;
      continue;
    }
    const at = new Date().toISOString();
    const entry: LedgerEntry = {
      id: randomUUID(),
      at,
      kind: 'adjust',
      amount,
      balanceAfter: amount,
      note: 'вступительный остаток',
      ref: 'backfill',
    };
    if (!user.ledger) user.ledger = [];
    user.ledger.unshift(entry);
    if (user.ledger.length > 200) user.ledger.length = 200;
    dirty.users.add(user.id);
    pendingLedger.push({
      id: entry.id,
      userId: user.id,
      kind: entry.kind,
      amount: entry.amount,
      balanceAfter: entry.balanceAfter,
      ref: entry.ref,
      note: entry.note,
      at,
    });
    created += 1;
  }
  if (!dryRun) {
    flush();
    await flushNow();
  }
  return {
    created,
    coveredUsers: Object.keys(totals).length + (dryRun ? 0 : created),
    scanned,
    alreadyCovered,
    zeroBalance,
    dryRun,
  };
}
