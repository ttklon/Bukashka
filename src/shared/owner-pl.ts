/**
 * P&L владельца: не «сколько денег на экране», а сколько остаётся после
 * выплаченных скинов, sellback и бонусов.
 *
 * Считаем по пожизненным счётчикам игрока и доступному леджеру. Леджер в
 * профиле обрезан, поэтому дневной ряд — это движение денег по последним
 * записям, а не аудиторская выписка. Для решений этого достаточно: формулы
 * прозрачны, а расхождение с леджером всегда можно увидеть в сверке.
 */

import { PLAY_MODES, PLAY_MODE_LABELS, type LedgerKind, type PlayMode } from './types.ts';

export interface OwnerPnlLedgerRow {
  at: string;
  kind: LedgerKind | string;
  amount: number;
  note?: string;
}

export interface OwnerPnlAccount {
  id: string;
  name: string;
  balance: number;
  inventoryValue: number;
  depositedTotal: number;
  withdrawnDone: number;
  withdrawnPending: number;
  spent: number;
  won: number;
  /** Выигрыши апгрейда: обмен предметами, не денежная ставка. */
  upgradeWon?: number;
  /** Выигрыши контрактов и обменника скинов: обмен предметами, не денежная ставка. */
  contractWon?: number;
  changerWon?: number;
  soldValue: number;
  soldPayout: number;
  bonusValue: number;
  referralEarned: number;
  freeCaseValue: number;
  modes?: Partial<Record<PlayMode, { stake: number; payout: number }>>;
  ledger: OwnerPnlLedgerRow[];
}

export interface OwnerPnlOptions {
  targetRtp?: number;
  sellbackRate?: number;
  days?: number;
  now?: number;
  minimumTurnover?: number;
  /** Показать тестовые профили стенда (по умолчанию скрыты). */
  includeTest?: boolean;
}

export interface OwnerPnlSeriesPoint {
  date: string;
  deposits: number;
  turnover: number;
  bonus: number;
  sales: number;
}

export interface OwnerPnlPlayer {
  id: string;
  name: string;
  contribution: number;
  deposits: number;
  withdrawals: number;
  liability: number;
  spent: number;
  won: number;
}

export interface OwnerPnlMode {
  mode: PlayMode;
  /** Деньги (true) или предметы (false): обмены не входят в денежный GGR. */
  cash: boolean;
  stake: number;
  payout: number;
  net: number;
  rtp: number | null;
}

export interface OwnerPnlReport {
  targetRtp: number;
  sellbackRate: number;
  days: number;
  accounts: number;
  excludedAccounts: number;
  turnover: number;
  prizeValue: number;
  upgradePrizeValue: number;
  exchangePrizeValue?: number;
  exchangeBurnProfit?: number;
  deposits: number;
  withdrawnDone: number;
  withdrawnPending: number;
  bonusCost: number;
  freeCaseCost: number;
  referralCost: number;
  sellbackProfit: number;
  grossGgr: number;
  netRevenue: number;
  nominalRtp: number | null;
  realizedRtp: number | null;
  ownerMargin: number | null;
  bonusShare: number | null;
  liability: number;
  cash: number;
  equity: number;
  expectedMarginAllSold: number;
  expectedNetPer1000: number;
  status: { level: 'ok' | 'watch' | 'risk' | 'warming'; headline: string; notes: string[] };
  modes: OwnerPnlMode[];
  series: OwnerPnlSeriesPoint[];
  topContributors: OwnerPnlPlayer[];
  topWinners: OwnerPnlPlayer[];
  ledgerRows: number;
  ledgerCoverageDays: number;
  generatedAt: string;
}

const DAY = 86_400_000;

const safe = (value: unknown): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const pct = (value: number | null): string => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

/**
 * Тестовые профили dev-стенда (смоук, QA, гости, прогоны P16 и т. п.) не должны
 * портить картину владельца: их бонусы и выигрыши не имеют отношения к деньгам.
 * На боевом сервере таких имён нет, поэтому фильтр ничего не скрывает.
 */
const TEST_ACCOUNT = /(^|[\s_.-])(гость|смоук|smoke|qa|crash|rewardtester|тест|test|demo|демо|preview|проверка|debug|check|ttl|age|partner|dice|log|mines)([\s_.-]|$)/i;
const TEST_RUN = /p\d{2}/i;

export const isTestAccountName = (name: string): boolean => {
  const clean = name.trim();
  if (!clean) return true;
  // Живой профиль предпросмотра владельца (`bubs_preview`) намеренно оставляем в реальной статистике P&L!
  if (clean.toLowerCase() === 'bubs_preview') return false;
  return TEST_ACCOUNT.test(clean) || TEST_RUN.test(clean) || /^(mines|dice)/i.test(clean) || /(test|tester)$/i.test(clean);
};

export const isAutomatedSmokeAccountName = (name: string): boolean => {
  const clean = name.trim();
  if (!clean || clean.toLowerCase() === 'bubs_preview') return false;
  return /^(смоук|smoke|p\d{2}promo|p\d{2}_)/i.test(clean) || TEST_ACCOUNT.test(clean) || TEST_RUN.test(clean);
};

const dayKey = (at: string): string | null => {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
};

/**
 * Собирает отчёт. Намеренно не «сглаживает» отрицательную маржу: владелец
 * должен видеть проблему сразу, а не красивый график.
 */
export function buildOwnerPnl(accounts: OwnerPnlAccount[], options: OwnerPnlOptions = {}): OwnerPnlReport {
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now();
  const days = Math.min(90, Math.max(1, Math.round(safe(options.days) || 14)));
  const targetRtp = Math.min(1.05, Math.max(0.5, safe(options.targetRtp) || 0.94));
  const sellbackRate = Math.min(1, Math.max(0.5, safe(options.sellbackRate) || 0.9));
  const minimumTurnover = Math.max(0, safe(options.minimumTurnover) || 1_000);
  const included = options.includeTest
    ? accounts
    : accounts.filter((account) => !isTestAccountName(String(account.name ?? '')));
  const excludedAccounts = options.includeTest ? 0 : accounts.length - included.length;

  let turnover = 0;
  let prizeValue = 0;
  let upgradePrizeValue = 0;
  let exchangeExtraPrizeValue = 0;
  let deposits = 0;
  let withdrawnDone = 0;
  let withdrawnPending = 0;
  let bonusCost = 0;
  let freeCaseCost = 0;
  let referralCost = 0;
  let soldValue = 0;
  let soldPayout = 0;
  let balance = 0;
  let inventory = 0;
  let ledgerRows = 0;
  let oldestLedger = Number.POSITIVE_INFINITY;
  const modeBook: Record<PlayMode, { stake: number; payout: number }> = {
    cases: { stake: 0, payout: 0 },
    games: { stake: 0, payout: 0 },
    battles: { stake: 0, payout: 0 },
    upgrade: { stake: 0, payout: 0 },
    contract: { stake: 0, payout: 0 },
  };

  const players: OwnerPnlPlayer[] = [];
  const byDay = new Map<string, OwnerPnlSeriesPoint>();
  const since = now - (days - 1) * DAY;
  const sinceKey = new Date(since).toISOString().slice(0, 10);

  for (const account of included) {
    const spent = Math.max(0, safe(account.spent));
    const won = Math.max(0, safe(account.won));
    const upgradeWon = Math.min(won, Math.max(0, safe(account.upgradeWon)));
    const contractWon = Math.max(0, safe(account.contractWon));
    const changerWon = Math.max(0, safe(account.changerWon));
    const extraExchangeWon = Math.min(Math.max(0, won - upgradeWon), contractWon + changerWon);
    const sold = Math.max(0, safe(account.soldValue));
    const paidForSold = Math.min(sold, Math.max(0, safe(account.soldPayout)));
    const bonus = Math.max(0, safe(account.bonusValue));
    const free = Math.max(0, safe(account.freeCaseValue));
    const referral = Math.max(0, safe(account.referralEarned));
    const cashIn = Math.max(0, safe(account.depositedTotal));
    const cashOut = Math.max(0, safe(account.withdrawnDone));
    const pending = Math.max(0, safe(account.withdrawnPending));
    const wallet = safe(account.balance);
    const stock = Math.max(0, safe(account.inventoryValue));

    for (const mode of PLAY_MODES) {
      const row = account.modes?.[mode];
      if (!row) continue;
      modeBook[mode].stake += Math.max(0, safe(row.stake));
      modeBook[mode].payout += Math.max(0, safe(row.payout));
    }

    turnover += spent;
    prizeValue += won;
    upgradePrizeValue += upgradeWon;
    exchangeExtraPrizeValue += extraExchangeWon;
    deposits += cashIn;
    withdrawnDone += cashOut;
    withdrawnPending += pending;
    bonusCost += bonus;
    freeCaseCost += free;
    referralCost += referral;
    soldValue += sold;
    soldPayout += paidForSold;
    balance += wallet;
    inventory += stock;

    const liability = wallet + stock + pending;
    players.push({
      id: account.id,
      name: account.name,
      contribution: Math.round(cashIn - cashOut - liability),
      deposits: cashIn,
      withdrawals: cashOut,
      liability,
      spent,
      won,
    });

    for (const row of account.ledger ?? []) {
      ledgerRows += 1;
      const at = new Date(row.at).getTime();
      if (Number.isFinite(at)) oldestLedger = Math.min(oldestLedger, at);
      const key = dayKey(row.at);
      if (!key || key < sinceKey) continue;
      const point = byDay.get(key) ?? { date: key, deposits: 0, turnover: 0, bonus: 0, sales: 0 };
      const amount = safe(row.amount);
      if (row.kind === 'deposit' && amount > 0) point.deposits += amount;
      if (amount < 0 && (row.kind === 'purchase' || row.kind === 'game' || row.kind === 'battle' || row.kind === 'upgrade')) {
        point.turnover += Math.abs(amount);
      }
      if (row.kind === 'bonus' && amount > 0 && row.note !== 'стартовый баланс' && row.note !== 'пополнение предпросмотра') point.bonus += amount;
      if (row.kind === 'sale' && amount > 0) point.sales += amount;
      byDay.set(key, point);
    }
  }

  // Апгрейд, контракт и обменник — обмен предметами: их выдача не должна раздувать
  // денежные выплаты, иначе RTP и маржа выглядят хуже, чем есть.
  const exchangePrizeValue = upgradePrizeValue + exchangeExtraPrizeValue;
  const paidPrizeValue = Math.max(0, prizeValue - exchangePrizeValue);
  const grossGgr = turnover - paidPrizeValue;
  const sellbackProfit = Math.max(0, soldValue - soldPayout);
  const exchangeBurnProfit = Math.round(
    (modeBook.upgrade.stake - modeBook.upgrade.payout) + (modeBook.contract.stake - modeBook.contract.payout),
  );
  const netRevenue = grossGgr + sellbackProfit - bonusCost - freeCaseCost - referralCost;
  const nominalRtp = turnover > 0 ? paidPrizeValue / turnover : null;
  const realizedRtp = turnover > 0 ? (paidPrizeValue - sellbackProfit) / turnover : null;
  const ownerMargin = turnover > 0 ? netRevenue / turnover : null;
  const bonusShare = turnover > 0 ? (bonusCost + freeCaseCost) / turnover : null;
  const liability = balance + inventory + withdrawnPending;
  const cash = deposits - withdrawnDone;
  const equity = cash - liability;
  const expectedMarginAllSold = 1 - targetRtp + targetRtp * (1 - sellbackRate);
  const expectedNetPer1000 = Math.round(1000 * expectedMarginAllSold);
  const ledgerCoverageDays = Number.isFinite(oldestLedger) ? Math.max(0, Math.round((now - oldestLedger) / DAY)) : 0;
  const modes: OwnerPnlMode[] = PLAY_MODES.map((mode) => {
    const row = modeBook[mode];
    return {
      mode,
      cash: mode === 'cases' || mode === 'games' || mode === 'battles',
      stake: row.stake,
      payout: row.payout,
      net: row.stake - row.payout,
      rtp: row.stake > 0 ? row.payout / row.stake : null,
    };
  });

  const notes: string[] = [];
  let level: OwnerPnlReport['status']['level'] = 'ok';
  let headline = 'Маржа в норме';
  if (turnover < minimumTurnover) {
    level = 'warming';
    headline = 'Рано делать вывод';
    notes.push(`Оборот ${Math.round(turnover)} из ${Math.round(minimumTurnover)} капель: выборка слишком мала.`);
  } else if (netRevenue < 0) {
    level = 'risk';
    headline = 'Маржа отрицательная';
    notes.push('Выплаты и бонусы выше оборота. Проверьте RTP кейсов, крупные дропы и стоимость акций.');
  } else if (bonusShare !== null && bonusShare > 0.15) {
    level = 'watch';
    headline = 'Бонусы съедают маржу';
    notes.push(`Бонусы и кейс дня — ${pct(bonusShare)} оборота; ориентир — не выше 15%.`);
  } else if (nominalRtp !== null && nominalRtp > targetRtp + 0.05) {
    level = 'watch';
    headline = 'Фактический RTP выше цели';
    notes.push(`Факт ${pct(nominalRtp)} против цели ${pct(targetRtp)}: это может быть дисперсия, но цены стоит проверить.`);
  }
  const modeNames = PLAY_MODE_LABELS;
  const cashModes = modes.filter((row) => row.cash && row.stake >= 5_000);
  const leaking = [...cashModes].sort((a, b) => a.net - b.net)[0];
  const leading = [...cashModes].sort((a, b) => b.net - a.net)[0];
  if (leaking && leaking.net < 0) {
    if (level === 'ok') {
      level = 'watch';
      headline = 'Один режим тянет вниз';
    }
    notes.push(
      `«${modeNames[leaking.mode]}»: остаток ${Math.round(leaking.net)} при обороте ${Math.round(leaking.stake)} — проверьте цену и выплаты режима.`,
    );
  }
  if (leading && leading.net > 0) {
    notes.push(`«${modeNames[leading.mode]}» приносит больше всех: ${Math.round(leading.net)} с ${Math.round(leading.stake)} оборота.`);
  }
  if (level === 'ok') notes.push(`Цель ${pct(targetRtp)}: на 1 000 оборота ожидаем ${Math.round(1000 * (1 - targetRtp))} капель до бонусов.`);
  if (sellbackProfit > 0) notes.push(`Sellback принёс ${Math.round(sellbackProfit)} капель: продажа по ${pct(sellbackRate)} дешевле стоимости скина.`);
  if (equity < 0) notes.push('Обязательства выше кассы: проверьте бонусы и незавершённые выводы, это не обязательно убыток.');
  if (ledgerRows === 0) notes.push('Леджер пуст: дневной график появится после первых операций.');

  const series = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  const sorted = players.sort((a, b) => b.contribution - a.contribution);
  const topContributors = sorted.filter((player) => player.contribution > 0).slice(0, 8);
  const topWinners = sorted
    .filter((player) => player.contribution < 0)
    .sort((a, b) => a.contribution - b.contribution)
    .slice(0, 8);

  return {
    targetRtp,
    sellbackRate,
    days,
    accounts: included.length,
    excludedAccounts,
    turnover,
    prizeValue,
    upgradePrizeValue,
    exchangePrizeValue,
    exchangeBurnProfit,
    deposits,
    withdrawnDone,
    withdrawnPending,
    bonusCost,
    freeCaseCost,
    referralCost,
    sellbackProfit,
    grossGgr,
    netRevenue,
    nominalRtp,
    realizedRtp,
    ownerMargin,
    bonusShare,
    liability,
    cash,
    equity,
    expectedMarginAllSold,
    expectedNetPer1000,
    status: { level, headline, notes: notes.slice(0, 5) },
    modes,
    series,
    topContributors,
    topWinners,
    ledgerRows,
    ledgerCoverageDays,
    generatedAt: new Date(now).toISOString(),
  };
}

const csvNumber = (value: number | null): string =>
  value === null || !Number.isFinite(value) ? '' : String(Math.round(value * 100) / 100).replace('.', ',');

const csvText = (value: string): string => `"${value.replace(/"/g, '""')}"`;

/**
 * Выгрузка для бухгалтерии: `;` и BOM ставит вызывающий endpoint, здесь — только
 * строки. Дневной ряд помечен как приблизительный, потому что леджер обрезан.
 */
export function pnlCsv(report: OwnerPnlReport): string {
  const rows: string[] = [
    'BUBS DROP — P&L владельца',
    `Окно;${report.days} дн.`,
    `Сформировано;${report.generatedAt}`,
    `Реальных аккаунтов;${report.accounts}`,
    `Скрыто тестовых;${report.excludedAccounts}`,
    '',
    'Показатель;Значение',
    `Оборот;${csvNumber(report.turnover)}`,
    `Выплаты игрокам;${csvNumber(report.turnover - report.grossGgr)}`,
    `GGR;${csvNumber(report.grossGgr)}`,
    `Sellback;${csvNumber(report.sellbackProfit)}`,
    `Бонусы;${csvNumber(-report.bonusCost)}`,
    `Кейс дня;${csvNumber(-report.freeCaseCost)}`,
    `Рефералы;${csvNumber(-report.referralCost)}`,
    `NET;${csvNumber(report.netRevenue)}`,
    `Маржа;${csvNumber(report.ownerMargin === null ? null : report.ownerMargin * 100)}`,
    `RTP факт;${csvNumber(report.nominalRtp === null ? null : report.nominalRtp * 100)}`,
    `RTP после sellback;${csvNumber(report.realizedRtp === null ? null : report.realizedRtp * 100)}`,
    `Обязательства;${csvNumber(report.liability)}`,
    `Касса;${csvNumber(report.cash)}`,
    `Капитал;${csvNumber(report.equity)}`,
    `Цель RTP;${csvNumber(report.targetRtp * 100)}`,
    `Sellback ставка;${csvNumber(report.sellbackRate * 100)}`,
    '',
    'Режим;Тип;Ставки;Выплаты;Остаток;RTP',
    ...report.modes.map(
      (row) =>
        `${row.mode};${row.cash ? 'деньги' : 'предметы'};${csvNumber(row.stake)};${csvNumber(row.payout)};${csvNumber(row.net)};${csvNumber(row.rtp === null ? null : row.rtp * 100)}`,
    ),
    '',
    'День;Депозиты;Оборот;Бонусы;Продажи (приблизительно)',
    ...report.series.map(
      (point) => `${point.date};${csvNumber(point.deposits)};${csvNumber(point.turnover)};${csvNumber(point.bonus)};${csvNumber(point.sales)}`,
    ),
    '',
    'Игрок;Вклад;Депозиты;Выводы;Обязательства;Оборот;Выигрыши',
    ...[...report.topContributors, ...report.topWinners].map(
      (player) =>
        `${csvText(player.name)};${csvNumber(player.contribution)};${csvNumber(player.deposits)};${csvNumber(player.withdrawals)};${csvNumber(player.liability)};${csvNumber(player.spent)};${csvNumber(player.won)}`,
    ),
  ];
  return rows.join('\r\n');
}
