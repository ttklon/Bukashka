/**
 * Воронка пополнения: считаем только те шаги, которые подтвердил сервер.
 *
 * Клиент может сообщить об открытии страницы или выборе суммы, но создать счёт,
 * получить оплату или принять скины может только сервер. Поэтому «оплатили» и
 * «приняли» нельзя накрутить из браузера. Напоминаний и авто-писем здесь нет:
 * воронка отвечает на вопрос «где теряются люди», а не давит на игрока.
 */

import type { DepositIntent, DepositStage } from './types.ts';

export const DEPOSIT_FUNNEL_STAGES: { key: DepositStage; label: string; branch: 'entry' | 'money' | 'skins' }[] = [
  { key: 'page_view', label: 'Открыли пополнение', branch: 'entry' },
  { key: 'invoice_created', label: 'Создали счёт', branch: 'money' },
  { key: 'invoice_paid', label: 'Оплатили', branch: 'money' },
  { key: 'deposit_submitted', label: 'Отправили скины', branch: 'skins' },
  { key: 'deposit_accepted', label: 'Скины приняты', branch: 'skins' },
];

const STAGE_LABEL = new Map(DEPOSIT_FUNNEL_STAGES.map((stage) => [stage.key, stage.label]));
const STAGE_ORDER = new Map(DEPOSIT_FUNNEL_STAGES.map((stage, index) => [stage.key, index]));

export interface DepositFunnelStage {
  key: DepositStage;
  label: string;
  branch: 'entry' | 'money' | 'skins';
  /** События за период. */
  events: number;
  /** Уникальные игроки, дошедшие до шага. */
  users: number;
  /** Доля от всех, кто открыл пополнение. */
  fromEntry: number | null;
  /** Доля от предыдущего шага этой ветки. */
  fromPrevious: number | null;
}

export interface DepositFunnelSource {
  source: string;
  users: number;
  pageViews: number;
  paid: number;
  accepted: number;
  amount: number;
}

export interface DepositFunnelReport {
  days: number;
  from: string;
  to: string;
  totals: {
    events: number;
    users: number;
    entryUsers: number;
    fundedUsers: number;
    fundingRate: number | null;
    moneyUsers: number;
    skinUsers: number;
    amount: number;
    medianFundMinutes: number | null;
  };
  stages: DepositFunnelStage[];
  sources: DepositFunnelSource[];
  /** Политика продукта: воронка только измеряет, авто-напоминаний нет. */
  noAutoReminders: true;
}

const cleanSource = (value: unknown): string => {
  const text = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return text.slice(0, 32) || 'direct';
};

const uniqueUsers = (items: DepositIntent[]): Set<string> => new Set(items.map((item) => item.userId));

const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Math.round(value * 10) / 10;
};

const validAt = (at: string): number => {
  const time = new Date(at).getTime();
  return Number.isFinite(time) ? time : 0;
};

/**
 * Один и тот же счёт может прийти и из вебхука, и из опроса возврата.
 * Дедуплицируем денежные шаги по `ref`, а не по количеству событий.
 */
function dedupe(items: DepositIntent[]): DepositIntent[] {
  const seen = new Set<string>();
  const result: DepositIntent[] = [];
  for (const item of items) {
    if (!item.ref) {
      result.push(item);
      continue;
    }
    const key = `${item.stage}:${item.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

export function buildDepositFunnel(
  intents: DepositIntent[],
  options: { days?: number; now?: number } = {},
): DepositFunnelReport {
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now();
  const days = Math.min(90, Math.max(1, Math.round(Number(options.days) || 30)));
  const fromMs = now - days * 86_400_000;
  const rows = dedupe(
    (Array.isArray(intents) ? intents : []).filter((item) => {
      if (!item || typeof item.userId !== 'string' || typeof item.stage !== 'string') return false;
      if (!STAGE_LABEL.has(item.stage)) return false;
      const at = validAt(item.at);
      return at > 0 && at >= fromMs && at <= now;
    }),
  );

  const byStage = new Map<DepositStage, DepositIntent[]>();
  for (const stage of DEPOSIT_FUNNEL_STAGES) byStage.set(stage.key, []);
  for (const row of rows) byStage.get(row.stage)!.push(row);

  const entryUsers = uniqueUsers(byStage.get('page_view') ?? []).size;
  const paidUsers = uniqueUsers(byStage.get('invoice_paid') ?? []);
  const acceptedUsers = uniqueUsers(byStage.get('deposit_accepted') ?? []);
  const funded = new Set([...paidUsers, ...acceptedUsers]);

  const stages: DepositFunnelStage[] = [];
  let previous: DepositFunnelStage | null = null;
  for (const stage of DEPOSIT_FUNNEL_STAGES) {
    const items = byStage.get(stage.key) ?? [];
    const users = uniqueUsers(items).size;
    const fromEntry = entryUsers > 0 ? Math.round((users / entryUsers) * 1000) / 10 : null;
    const fromPrevious =
      stage.branch === 'entry'
        ? null
        : previous && previous.branch === stage.branch && previous.users > 0
          ? Math.round((users / previous.users) * 1000) / 10
          : null;
    const view: DepositFunnelStage = {
      key: stage.key,
      label: stage.label,
      branch: stage.branch,
      events: items.length,
      users,
      fromEntry,
      fromPrevious,
    };
    stages.push(view);
    if (stage.branch !== 'entry') previous = view;
    else previous = null;
  }

  const amountSeen = new Set<string>();
  let amount = 0;
  for (const row of byStage.get('invoice_paid') ?? []) {
    const key = row.ref || row.id;
    if (amountSeen.has(key)) continue;
    amountSeen.add(key);
    amount += Math.max(0, Math.round(Number(row.amount) || 0));
  }

  const firstPage = new Map<string, number>();
  for (const row of byStage.get('page_view') ?? []) {
    const at = validAt(row.at);
    if (!at) continue;
    const current = firstPage.get(row.userId);
    if (!current || at < current) firstPage.set(row.userId, at);
  }
  const firstFunded = new Map<string, number>();
  for (const row of [...(byStage.get('invoice_paid') ?? []), ...(byStage.get('deposit_accepted') ?? [])]) {
    const at = validAt(row.at);
    if (!at) continue;
    const current = firstFunded.get(row.userId);
    if (!current || at < current) firstFunded.set(row.userId, at);
  }
  const minutes: number[] = [];
  for (const [userId, pageAt] of firstPage) {
    const fundedAt = firstFunded.get(userId);
    if (!fundedAt || fundedAt < pageAt) continue;
    minutes.push((fundedAt - pageAt) / 60_000);
  }

  const bySource = new Map<string, DepositFunnelSource>();
  const usersBySource = new Map<string, Set<string>>();
  const sourceOf = (row: DepositIntent) => cleanSource(row.source);
  for (const row of rows) {
    const source = sourceOf(row);
    const entry = bySource.get(source) ?? {
      source,
      users: 0,
      pageViews: 0,
      paid: 0,
      accepted: 0,
      amount: 0,
    };
    if (row.stage === 'page_view') entry.pageViews += 1;
    if (row.stage === 'invoice_paid') {
      entry.paid += 1;
      entry.amount += Math.max(0, Math.round(Number(row.amount) || 0));
    }
    if (row.stage === 'deposit_accepted') entry.accepted += 1;
    bySource.set(source, entry);
    const users = usersBySource.get(source) ?? new Set<string>();
    users.add(row.userId);
    usersBySource.set(source, users);
  }
  for (const source of bySource.values()) source.users = usersBySource.get(source.source)?.size ?? 0;

  return {
    days,
    from: new Date(fromMs).toISOString(),
    to: new Date(now).toISOString(),
    totals: {
      events: rows.length,
      users: uniqueUsers(rows).size,
      entryUsers,
      fundedUsers: funded.size,
      fundingRate: entryUsers > 0 ? Math.round((funded.size / entryUsers) * 1000) / 10 : null,
      moneyUsers: paidUsers.size,
      skinUsers: acceptedUsers.size,
      amount,
      medianFundMinutes: median(minutes),
    },
    stages,
    sources: [...bySource.values()]
      .sort((a, b) => b.pageViews - a.pageViews || b.paid - a.paid || b.users - a.users)
      .slice(0, 12),
    noAutoReminders: true,
  };
}

export function depositStageLabel(stage: DepositStage): string {
  return STAGE_LABEL.get(stage) ?? stage;
}

export function depositStageIndex(stage: DepositStage): number {
  return STAGE_ORDER.get(stage) ?? -1;
}
