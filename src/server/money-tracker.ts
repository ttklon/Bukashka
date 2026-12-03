/**
 * Денежные агрегаты по дням.
 *
 * Профиль хранит только последние 200 операций и 60 дропов — для активного игрока
 * это меньше недели. Поэтому P&L и автопилот не должны считать деньги по обрезанной
 * истории: сервер складывает каждую операцию в дневной агрегат и раз в 20 секунд
 * сохраняет его. Начать можно в любой момент, первый день считается неполным и
 * в отчётах заменяется расчётом по леджеру.
 */
import { getSetting, saveSetting } from './store.ts';
import { PLAY_MODES, type HistoryEntry, type LedgerEntry, type PlayMode } from '../shared/types.ts';

export interface MoneyModeDay {
  stake: number;
  payout: number;
}

export interface MoneyDay {
  stakes: number;
  payout: number;
  bonuses: number;
  deposits: number;
  sales: number;
  withdrawals: number;
  prizes: number;
  users: Record<string, true>;
  /** Оборот и выплаты по режимам: утром владелец видит, что тянет вниз. */
  modes?: Partial<Record<PlayMode, MoneyModeDay>>;
}

interface MoneyLive {
  /** ISO-дата, с которой включён точный учёт (этот день неполный). */
  since: string;
  days: Record<string, MoneyDay>;
}

const emptyModes = (): Record<PlayMode, MoneyModeDay> =>
  Object.fromEntries(PLAY_MODES.map((mode) => [mode, { stake: 0, payout: 0 }])) as Record<PlayMode, MoneyModeDay>;

const EMPTY_DAY = (): MoneyDay => ({
  stakes: 0,
  payout: 0,
  bonuses: 0,
  deposits: 0,
  sales: 0,
  withdrawals: 0,
  prizes: 0,
  users: {},
  modes: emptyModes(),
});

const dayKey = (iso: string | number | Date) => new Date(iso).toISOString().slice(0, 10);
const today = () => dayKey(Date.now());

let live: MoneyLive = (() => {
  const stored = getSetting<MoneyLive>('money_days');
  if (stored && stored.days && typeof stored.days === 'object' && stored.since) return stored;
  return { since: today(), days: {} };
})();

let timer: NodeJS.Timeout | null = null;

function schedule() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flushMoneyDays();
  }, 20_000);
  timer.unref();
}

export function flushMoneyDays() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  saveSetting('money_days', live);
}

function day(at: string): MoneyDay {
  const key = dayKey(at);
  const existing = live.days[key];
  if (existing) {
    if (!existing.modes) existing.modes = emptyModes();
    return existing;
  }
  const keys = Object.keys(live.days).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - 120))) delete live.days[old];
  const created = EMPTY_DAY();
  live.days[key] = created;
  return created;
}

export function trackLedgerMoney(userId: string, entry: LedgerEntry) {
  if (!entry || !entry.at) return;
  const bucket = day(entry.at);
  bucket.users[userId] = true;
  const amount = Number(entry.amount) || 0;
  if ((entry.kind === 'purchase' || entry.kind === 'battle' || entry.kind === 'game') && amount < 0) {
    bucket.stakes += -amount;
  }
  else if ((entry.kind === 'battle' || entry.kind === 'game') && amount > 0 && (entry.note ?? '').includes('возврат')) {
    bucket.stakes = Math.max(0, bucket.stakes - amount);
  } else if (entry.kind === 'deposit' && amount > 0) bucket.deposits += amount;
  else if (entry.kind === 'sale' && amount > 0) bucket.sales += amount;
  else if (entry.kind === 'bonus' && amount > 0 && entry.note !== 'стартовый баланс') {
    bucket.bonuses += amount;
    if ((entry.note ?? '').startsWith('гонка недели')) bucket.prizes += amount;
  }
  schedule();
}

export function trackHistoryMoney(userId: string, entry: HistoryEntry) {
  if (!entry || entry.value <= 0) return;
  if (!['open', 'upgrade', 'contract', 'battle', 'mines', 'plinko', 'dice', 'wheel', 'crash'].includes(entry.kind)) return;
  const bucket = day(entry.at);
  bucket.users[userId] = true;
  bucket.payout += entry.value;
  schedule();
}

/** Оборот/выплаты режима за сегодня: вызывается из единого `trackMode`. */
export function trackModeMoney(mode: PlayMode, stake = 0, payout = 0) {
  if (!PLAY_MODES.includes(mode)) return;
  const bucket = day(new Date().toISOString());
  if (!bucket.modes) bucket.modes = emptyModes();
  const row = bucket.modes[mode] ?? (bucket.modes[mode] = { stake: 0, payout: 0 });
  row.stake = Math.max(0, Math.round(row.stake + (Number(stake) || 0)));
  row.payout = Math.max(0, Math.round(row.payout + (Number(payout) || 0)));
  schedule();
}

/** День, начиная с которого данные полные (день запуска учёта отбрасываем). */
export function moneyTrackingSince(): Date {
  const date = new Date(`${live.since}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

export function trackedDay(key: string): MoneyDay | null {
  if (key <= live.since) return null;
  return live.days[key] ?? null;
}

/** Оборот и выплаты по режимам за окно: для недельного среза прибыли. */
export function trackedModesRange(fromMs: number, toMs: number): Partial<Record<PlayMode, MoneyModeDay>> {
  const startKey = dayKey(fromMs);
  const endKey = dayKey(toMs);
  const out: Partial<Record<PlayMode, MoneyModeDay>> = {};
  for (const [key, bucket] of Object.entries(live.days)) {
    if (key <= live.since || key < startKey || key > endKey) continue;
    for (const mode of PLAY_MODES) {
      const row = bucket.modes?.[mode];
      if (!row) continue;
      const target = out[mode] ?? (out[mode] = { stake: 0, payout: 0 });
      target.stake += row.stake;
      target.payout += row.payout;
    }
  }
  return out;
}

/** Последние полные дни до сегодняшнего, по возрастанию даты. */
export function recentTrackedDays(count: number): Array<{ key: string; day: MoneyDay }> {
  const limit = Math.max(1, Math.min(31, Math.round(count) || 3));
  const todayKey = today();
  return Object.entries(live.days)
    .filter(([key]) => key > live.since && key < todayKey)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-limit)
    .map(([key, value]) => {
      if (!value.modes) value.modes = emptyModes();
      return { key, day: value };
    });
}

export function trackedRange(fromMs: number, toMs: number) {
  const from = new Date(fromMs);
  const startKey = dayKey(fromMs);
  const endKey = dayKey(toMs);
  let stakes = 0;
  let payout = 0;
  let bonuses = 0;
  let deposits = 0;
  let sales = 0;
  let withdrawals = 0;
  let prizes = 0;
  const active = new Set<string>();
  for (const [key, bucket] of Object.entries(live.days)) {
    if (key <= live.since || key < startKey || key > endKey) continue;
    stakes += bucket.stakes;
    payout += bucket.payout;
    bonuses += bucket.bonuses;
    deposits += bucket.deposits;
    sales += bucket.sales;
    withdrawals += bucket.withdrawals;
    prizes += bucket.prizes;
    for (const userId of Object.keys(bucket.users)) active.add(userId);
  }
  return {
    stakes,
    payout,
    bonuses,
    deposits,
    sales,
    withdrawals,
    prizes,
    ggr: stakes - payout,
    net: stakes - payout - bonuses,
    active: active.size,
  };
}

/**
 * Пересобирает дневную книгу `money_days` строго по реальным игрокам (после очистки смоук-ботов),
 * чтобы недельные режимы `ProfitGuard`, `Autopilot` и `ProfitValve` совпадали с живым `OwnerPnl`.
 */
export function rebuildMoneyDaysFromUsers(
  realUsers: ReadonlyArray<{
    id: string;
    ledger?: LedgerEntry[];
    history?: HistoryEntry[];
  }>,
) {
  live.days = {};
  for (const user of realUsers) {
    for (const entry of user.ledger ?? []) {
      trackLedgerMoney(user.id, entry);
    }
    for (const entry of user.history ?? []) {
      trackHistoryMoney(user.id, entry);
    }
  }
  flushMoneyDays();
}
