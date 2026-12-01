/**
 * Отчёт по подаркам: сколько площадка реально отдала бонусами, рейкбеком,
 * квестами и кейсами дня за период. Это не «маркетинговый отчёт по кликам»,
 * а движение денег из леджера плюс стоимость бесплатных предметов.
 *
 * Категории намеренно простые: владелец должен за минуту увидеть, какая
 * механика съедает маржу, а не разбираться в двадцати тегах.
 */

export type GiftCategory =
  | 'welcome'
  | 'deposit'
  | 'daily'
  | 'rakeback'
  | 'quest'
  | 'level'
  | 'race'
  | 'promo'
  | 'guarantee'
  | 'return'
  | 'other';

export const GIFT_CATEGORY_LABELS: Record<GiftCategory, string> = {
  welcome: 'Приветственный бонус',
  deposit: 'Бонус к пополнению',
  daily: 'Капля дня',
  rakeback: 'Рейкбек',
  quest: 'Квесты',
  level: 'Награды за уровень',
  race: 'Гонка недели',
  promo: 'Промокоды',
  guarantee: 'Гарантия первого кейса',
  return: 'Возврат игроков',
  other: 'Прочее',
};

export interface GiftLedgerRow {
  userId: string;
  userName: string;
  at: string;
  amount: number;
  note: string;
  kind: string;
}

export interface FreeCaseGiftRow {
  userId: string;
  userName: string;
  at: string;
  value: number;
}

export interface GiftCategoryRow {
  id: GiftCategory;
  label: string;
  amount: number;
  count: number;
  share: number;
}

export interface GiftDayRow {
  date: string;
  ledger: number;
  freeCases: number;
  total: number;
}

export interface GiftUserRow {
  userId: string;
  name: string;
  amount: number;
  count: number;
}

export interface GiftReport {
  days: number;
  from: string;
  to: string;
  ledgerTotal: number;
  ledgerCount: number;
  freeCaseValue: number;
  freeCaseCount: number;
  totalCost: number;
  uniqueUsers: number;
  categories: GiftCategoryRow[];
  series: GiftDayRow[];
  top: GiftUserRow[];
  turnover: number;
  shareOfTurnover: number;
  averagePerUser: number;
}

export interface GiftReportInput {
  ledger: GiftLedgerRow[];
  freeCases?: FreeCaseGiftRow[];
  days?: number;
  now?: number;
  /** Оборот за тот же период; 0 — не считать долю. */
  turnover?: number;
}

const DAY_MS = 86_400_000;
const round2 = (value: number) => Math.round(value * 100) / 100;

export function giftCategory(note: string): GiftCategory | null {
  const text = String(note ?? '').toLowerCase();
  if (!text || text.includes('стартовый баланс') || text.includes('предпросмотра')) return null;
  if (text.includes('приветственн')) return 'welcome';
  if (text.includes('бонус к первому пополнению') || text.includes('бонус к пополнению')) return 'deposit';
  if (text.includes('капля дня')) return 'daily';
  if (text.includes('рейкбек')) return 'rakeback';
  if (text.includes('квест')) return 'quest';
  if (text.includes('награда за уровень') || text.includes('новый уровень')) return 'level';
  if (text.includes('гонка недели')) return 'race';
  if (text.includes('промокод')) return 'promo';
  if (text.includes('гарантия первого кейса')) return 'guarantee';
  if (text.includes('возвращение')) return 'return';
  return 'other';
}

const dayKey = (value: number | string) => new Date(value).toISOString().slice(0, 10);
const validTime = (value: string) => {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
};

function periodDays(value: unknown): number {
  const numeric = Math.round(Number(value));
  if (!Number.isFinite(numeric)) return 30;
  return Math.min(180, Math.max(1, numeric));
}

/** Полный отчёт. Входные строки — уже только положительные бонусные операции. */
export function buildGiftReport(input: GiftReportInput): GiftReport {
  const days = periodDays(input.days);
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  const todayStart = Date.UTC(
    new Date(now).getUTCFullYear(),
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate(),
  );
  const start = todayStart - (days - 1) * DAY_MS;
  const end = todayStart + DAY_MS;

  const ledgerRows = (input.ledger ?? []).filter((row) => {
    if (row.kind !== 'bonus' || !(row.amount > 0)) return false;
    const time = validTime(row.at);
    return time !== null && time >= start && time < end;
  });
  const freeRows = (input.freeCases ?? []).filter((row) => {
    if (!(row.value > 0)) return false;
    const time = validTime(row.at);
    return time !== null && time >= start && time < end;
  });

  const categoryMap = new Map<GiftCategory, { amount: number; count: number }>();
  const userMap = new Map<string, { name: string; amount: number; count: number }>();
  const seriesMap = new Map<string, { ledger: number; freeCases: number }>();
  let ledgerTotal = 0;

  for (const row of ledgerRows) {
    const category = giftCategory(row.note);
    if (!category) continue;
    const amount = Math.max(0, Number(row.amount) || 0);
    ledgerTotal += amount;
    const bucket = categoryMap.get(category) ?? { amount: 0, count: 0 };
    bucket.amount += amount;
    bucket.count += 1;
    categoryMap.set(category, bucket);

    const user = userMap.get(row.userId) ?? { name: row.userName, amount: 0, count: 0 };
    user.name = row.userName || user.name;
    user.amount += amount;
    user.count += 1;
    userMap.set(row.userId, user);

    const key = dayKey(row.at);
    const day = seriesMap.get(key) ?? { ledger: 0, freeCases: 0 };
    day.ledger += amount;
    seriesMap.set(key, day);
  }

  let freeCaseValue = 0;
  for (const row of freeRows) {
    const value = Math.max(0, Number(row.value) || 0);
    freeCaseValue += value;
    const user = userMap.get(row.userId) ?? { name: row.userName, amount: 0, count: 0 };
    user.name = row.userName || user.name;
    user.amount += value;
    user.count += 1;
    userMap.set(row.userId, user);

    const key = dayKey(row.at);
    const day = seriesMap.get(key) ?? { ledger: 0, freeCases: 0 };
    day.freeCases += value;
    seriesMap.set(key, day);
  }

  const categories = [...categoryMap.entries()]
    .map(([id, row]) => ({
      id,
      label: GIFT_CATEGORY_LABELS[id],
      amount: round2(row.amount),
      count: row.count,
      share: ledgerTotal > 0 ? round2((row.amount / ledgerTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));

  const series: GiftDayRow[] = [];
  for (let index = 0; index < days; index += 1) {
    const key = dayKey(start + index * DAY_MS);
    const row = seriesMap.get(key) ?? { ledger: 0, freeCases: 0 };
    series.push({
      date: key,
      ledger: round2(row.ledger),
      freeCases: round2(row.freeCases),
      total: round2(row.ledger + row.freeCases),
    });
  }

  const top = [...userMap.entries()]
    .map(([userId, row]) => ({ userId, name: row.name, amount: round2(row.amount), count: row.count }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
    .slice(0, 10);

  const totalCost = ledgerTotal + freeCaseValue;
  const turnover = Math.max(0, Number(input.turnover) || 0);
  return {
    days,
    from: new Date(start).toISOString(),
    to: new Date(todayStart).toISOString(),
    ledgerTotal: round2(ledgerTotal),
    ledgerCount: ledgerRows.length,
    freeCaseValue: round2(freeCaseValue),
    freeCaseCount: freeRows.length,
    totalCost: round2(totalCost),
    uniqueUsers: userMap.size,
    categories,
    series,
    top,
    turnover: round2(turnover),
    shareOfTurnover: turnover > 0 ? round2((totalCost / turnover) * 100) : 0,
    averagePerUser: userMap.size > 0 ? round2(totalCost / userMap.size) : 0,
  };
}

/** CSV для бухгалтерии: категории, затем дни. Без персональных данных получателей. */
export function giftReportCsv(report: GiftReport): string {
  const lines = [
    `Период;${report.from.slice(0, 10)} — ${report.to.slice(0, 10)};дней;${report.days}`,
    `Всего подарено;${report.totalCost};бонусы;${report.ledgerTotal};кейс дня;${report.freeCaseValue}`,
    `Оборот;${report.turnover};доля подарков;${report.shareOfTurnover}%`,
    '',
    'категория;сумма;операций;доля',
    ...report.categories.map((row) => `${row.label.replace(/;/g, ',')};${row.amount};${row.count};${row.share}%`),
    '',
    'день;бонусы;кейс дня;всего',
    ...report.series.map((row) => `${row.date};${row.ledger};${row.freeCases};${row.total}`),
  ];
  // BOM и CRLF: Excel не ломает кириллицу и открывает файл двойным кликом.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * Алерт по доле подарков. Порог 20% — не догма, а сигнал: при RTP 94% и
 * подарках пятой части оборота маржа уже почти исчезает. Владелец видит
 * конкретную стоимость и период, а не абстрактное «много бонусов».
 */
export interface GiftShareAlert {
  id: string;
  level: 'amber' | 'red';
  title: string;
  detail: string;
}

// Новые дефолты подарков ниже, поэтому и порог внимания ниже: 15 % — уже сигнал.
export const GIFT_SHARE_WARN = 15;
export const GIFT_SHARE_CRITICAL = 35;

export function giftShareAlert(report: GiftReport): GiftShareAlert | null {
  const share = Number(report.shareOfTurnover) || 0;
  const cost = Math.max(0, Number(report.totalCost) || 0);
  // Мелкие суммы не поднимают тревогу: на старте доля скачет из-за одного бонуса.
  if (cost < 5_000) return null;
  if (report.turnover <= 0 && cost > 0) {
    return {
      id: 'gift_share_no_turnover',
      level: 'red',
      title: 'Подарки есть, оборота нет',
      detail: `За ${report.days} дн. начислено ${Math.round(cost)} капель подарков при нулевом обороте. Проверьте, не раздаются ли бонусы без игры.`,
    };
  }
  if (share <= GIFT_SHARE_WARN) return null;
  return {
    id: 'gift_share',
    level: share > GIFT_SHARE_CRITICAL ? 'red' : 'amber',
    title: `Подарки ${share.toFixed(1)}% оборота за ${report.days} дн.`,
    detail: `Начислено ${Math.round(cost)} капель при обороте ${Math.round(report.turnover)}. Сначала урежьте промокоды и возврат, потом приветственный бонус; RTP не трогайте до разбора.`,
  };
}
