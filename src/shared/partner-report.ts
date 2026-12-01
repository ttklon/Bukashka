/**
 * Сводка партнёрской программы для владельца: не «сколько кликов», а сколько
 * стоит привлечённый депозит, кто приносит деньги и где зависимость от одного
 * канала. Считается по тем же данным, что видит партнёр в `/partners`.
 */

export interface PartnerReportRow {
  id: string;
  code: string;
  name: string;
  clicks: number;
  signups: number;
  credited: number;
  deposits: number;
  /** Все комиссии профиля, включая второй уровень. */
  paid: number;
  /** Комиссии за последние 30 дней, капель. */
  paid30d: number;
  /** Отдельно второй уровень — чтобы не путать с прямой ставкой. */
  l2: number;
  /** Комиссии, ещё не вышедшие из 7-дневного удержания. */
  pending: number;
  lastAt: string | null;
  tier: string;
  percent: number;
}

/** Что отдаёт сервер до расчёта: деньги по каналу могут быть ещё не собраны. */
export interface PartnerReportSourceInput {
  source: string;
  clicks: number;
  signups: number;
  credited: number;
  deposits?: number;
  paid?: number;
  paid30d?: number;
}

export interface PartnerReportSource {
  source: string;
  clicks: number;
  signups: number;
  credited: number;
  deposits: number;
  paid: number;
  paid30d: number;
  /** Подтверждённые депозиты ÷ клики, %. */
  conversion: number;
  /** Комиссии ÷ клики, капель. */
  epc: number;
  /** Комиссии ÷ подтверждённые депозиты, капель. */
  cac: number;
}

export interface PartnerPayoutItem {
  id: string;
  partnerId: string;
  partnerName: string;
  inviteeId: string;
  inviteeCode: string;
  inviteeName: string;
  amount: number;
  percent: number;
  level: 1 | 2;
  status: 'pending' | 'paid' | 'clawed';
  createdAt: string;
  availableAt: string;
  paidAt?: string | null;
  clawedAt?: string | null;
  source: string;
}

/** Аномалия канала: не «кликов нет», а конкретный перекос в деньгах. */
export interface PartnerChannelAnomaly {
  source: string;
  level: 'red' | 'amber' | 'info';
  title: string;
  detail: string;
}

/** Реферал, который сервер не оплатил автоматически и отдал владельцу. */
export interface PartnerReviewItem {
  userId: string;
  partnerId: string;
  partnerName: string;
  inviteeName: string;
  code: string;
  source: string;
  deposited: number;
  at: string | null;
  reason: 'same_ip' | string;
}

export interface PartnerReportInput {
  rows: PartnerReportRow[];
  sources: PartnerReportSourceInput[];
  review?: PartnerReviewItem[];
  rejected?: number;
  payouts?: PartnerPayoutItem[];
}

export interface PartnerReport {
  generatedAt: string;
  totals: {
    partners: number;
    active: number;
    dormant: number;
    clicks: number;
    signups: number;
    credited: number;
    deposits: number;
    paid: number;
    paid30d: number;
    l2: number;
    /** Рефералы, ожидающие ручного решения. */
    review: number;
    /** Рефералы, отклонённые владельцем. */
    rejected: number;
    /** Сумма комиссий в удержании, капель. */
    pending: number;
    /** Сколько выплат ждёт освобождения. */
    pendingCount: number;
    /** Подтверждённые депозиты ÷ клики, %. */
    conversion: number;
    /** Комиссии ÷ клики, капель. */
    epc: number;
    /** Комиссии ÷ подтверждённые депозиты, капель. */
    cac: number;
    /** Комиссии ÷ депозиты приглашённых, %. */
    commissionLoad: number;
    topShare: number;
    top3Share: number;
  };
  rows: PartnerReportRow[];
  sources: PartnerReportSource[];
  review: PartnerReviewItem[];
  payouts: PartnerPayoutItem[];
  alerts: string[];
  anomalies: PartnerChannelAnomaly[];
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;
const nonNegative = (value: number) => (Number.isFinite(value) ? Math.max(0, value) : 0);
const share = (part: number, total: number) => (total > 0 ? round1((part / total) * 100) : 0);

export function buildPartnerReport(input: PartnerReportInput, now = new Date()): PartnerReport {
  const rows = [...input.rows]
    .map((row) => ({
      ...row,
      clicks: Math.round(nonNegative(row.clicks)),
      signups: Math.round(nonNegative(row.signups)),
      credited: Math.round(nonNegative(row.credited)),
      deposits: Math.round(nonNegative(row.deposits)),
      paid: Math.round(nonNegative(row.paid)),
      paid30d: Math.round(nonNegative(row.paid30d)),
      l2: Math.round(nonNegative(row.l2)),
      pending: Math.round(nonNegative(row.pending ?? 0)),
    }))
    .sort((a, b) => b.paid - a.paid || b.credited - a.credited || b.deposits - a.deposits || a.name.localeCompare(b.name));

  const clicks = rows.reduce((sum, row) => sum + row.clicks, 0);
  const signups = rows.reduce((sum, row) => sum + row.signups, 0);
  const credited = rows.reduce((sum, row) => sum + row.credited, 0);
  const deposits = rows.reduce((sum, row) => sum + row.deposits, 0);
  const paid = rows.reduce((sum, row) => sum + row.paid, 0);
  const paid30d = rows.reduce((sum, row) => sum + row.paid30d, 0);
  const l2 = rows.reduce((sum, row) => sum + row.l2, 0);
  const pending = rows.reduce((sum, row) => sum + row.pending, 0);
  const payouts: PartnerPayoutItem[] = [...(input.payouts ?? [])]
    .map((payout) => ({
      ...payout,
      amount: Math.round(nonNegative(payout.amount)),
      source: payout.source || 'direct',
    }))
    .filter((payout) => payout.amount > 0)
    .sort((a, b) => {
      const aPending = a.status === 'pending' ? 0 : 1;
      const bPending = b.status === 'pending' ? 0 : 1;
      return aPending - bPending || a.availableAt.localeCompare(b.availableAt) || b.createdAt.localeCompare(a.createdAt);
    })
    .slice(0, 40);
  const pendingCount = payouts.filter((payout) => payout.status === 'pending').length;
  const active = rows.filter((row) => row.credited > 0).length;
  const dormant = rows.filter((row) => row.credited === 0).length;
  const topShare = share(rows[0]?.paid ?? 0, paid);
  const top3Share = share(rows.slice(0, 3).reduce((sum, row) => sum + row.paid, 0), paid);
  const review = (input.review ?? []).slice(0, 50);
  const rejected = Math.max(0, Math.round(nonNegative(input.rejected ?? 0)));

  const sources: PartnerReportSource[] = [...input.sources]
    .map((source) => {
      const sourceClicks = Math.round(nonNegative(source.clicks));
      const sourceCredited = Math.round(nonNegative(source.credited));
      const sourcePaid = Math.round(nonNegative(source.paid ?? 0));
      return {
        source: source.source,
        clicks: sourceClicks,
        signups: Math.round(nonNegative(source.signups)),
        credited: sourceCredited,
        deposits: Math.round(nonNegative(source.deposits ?? 0)),
        paid: sourcePaid,
        paid30d: Math.round(nonNegative(source.paid30d ?? 0)),
        conversion: share(sourceCredited, sourceClicks),
        epc: sourceClicks > 0 ? round2(sourcePaid / sourceClicks) : 0,
        cac: sourceCredited > 0 ? Math.round(sourcePaid / sourceCredited) : 0,
      };
    })
    .sort((a, b) => b.paid - a.paid || b.clicks - a.clicks || a.source.localeCompare(b.source));

  const alerts: string[] = [];
  const clickedNoCredit = rows.filter((row) => row.clicks > 0 && row.credited === 0).length;
  if (rows.length > 0 && active === 0 && clickedNoCredit > 0) {
    alerts.push(`${clickedNoCredit} партнёров кликали, но ни один приглашённый не подтвердил депозит — проверьте лендинг и оффер.`);
  } else if (clickedNoCredit > 0) {
    alerts.push(`${clickedNoCredit} партнёров без подтверждённого депозита: клики есть, денег нет. Начните с разбора их каналов.`);
  }
  if (review.length > 0) {
    alerts.push(`${review.length} реферал(ов) на проверке: совпал IP с партнёром. Комиссия не начислена, нужно решение владельца.`);
  }
  if (paid > 0 && topShare >= 60) {
    alerts.push(`Топ-партнёр даёт ${topShare}% комиссий. Это удобно, но зависимость от одного канала — риск.`);
  }
  if (active > 0 && paid30d === 0 && pendingCount === 0) {
    alerts.push('За 30 дней нет новых комиссий: приглашённые не пополняют или программа остыла.');
  }
  if (clicks >= 20 && credited > 0 && share(credited, clicks) < 2) {
    alerts.push(`Конверсия клик → депозит ${share(credited, clicks)}%. Для платного канала это ниже рабочего порога.`);
  }
  const deadSource = sources.find((source) => source.clicks >= 20 && source.credited === 0);
  if (deadSource) {
    alerts.push(`Канал ${deadSource.source}: ${deadSource.clicks} кликов без единого депозита. Отключите или смените оффер, пока трафик не съел бюджет.`);
  }
  if (pendingCount > 0) {
    alerts.push(`${pendingCount} комиссий на ${pending} капель в удержании: выплата через 7 дней после депозита.`);
  }

  // Аномалии каналов: сравниваем не с «нулём», а со средним по программе.
  const anomalies: PartnerChannelAnomaly[] = [];
  const totalCac = credited > 0 ? paid / credited : 0;
  for (const source of sources) {
    if (source.paid > 0 && source.deposits === 0) {
      anomalies.push({
        source: source.source,
        level: 'red',
        title: `Канал ${source.source}: выплаты без депозитов`,
        detail: `Выплачено ${source.paid} капель при нулевых подтверждённых депозитах. Проверьте атрибуцию и отвяжите канал до следующей выплаты.`,
      });
      continue;
    }
    if (source.clicks >= 30 && source.credited === 0) {
      anomalies.push({
        source: source.source,
        level: 'amber',
        title: `Канал ${source.source} сливает клики`,
        detail: `${source.clicks} переходов и ни одного депозита. Смените оффер или отключите источник.`,
      });
      continue;
    }
    if (source.credited >= 2 && totalCac > 0 && source.cac > totalCac * 1.8) {
      anomalies.push({
        source: source.source,
        level: 'amber',
        title: `Канал ${source.source}: дорогой депозит`,
        detail: `CAC ${source.cac} капель против среднего ${Math.round(totalCac)}. Похоже на слабый трафик или завышенную ставку.`,
      });
      continue;
    }
    if (source.clicks >= 30 && source.conversion >= 35) {
      anomalies.push({
        source: source.source,
        level: 'info',
        title: `Канал ${source.source}: подозрительно высокая конверсия`,
        detail: `${source.conversion}% переходов в депозит. Проверьте, не накручивают ли регистрации и не совпадают ли IP.`,
      });
      continue;
    }
    if (source.paid > 0 && source.paid30d === 0 && source.credited >= 3) {
      anomalies.push({
        source: source.source,
        level: 'info',
        title: `Канал ${source.source} остыл`,
        detail: `Раньше приносил ${source.paid} капель, за 30 дней — ноль. Стоит вернуть оффер или заменить канал.`,
      });
    }
  }
  if (sources.length >= 3 && paid > 0) {
    const leader = sources[0];
    if (leader.paid / paid >= 0.7) {
      anomalies.push({
        source: leader.source,
        level: 'amber',
        title: `Канал ${leader.source} — ${Math.round((leader.paid / paid) * 100)}% выплат`,
        detail: 'Один канал кормит программу. Держите резервный источник, иначе его просадка обнулит партнёрку.',
      });
    }
  }
  anomalies.sort((a, b) => {
    const weight = { red: 0, amber: 1, info: 2 };
    return weight[a.level] - weight[b.level] || a.source.localeCompare(b.source);
  });

  return {
    generatedAt: now.toISOString(),
    totals: {
      partners: rows.length,
      active,
      dormant,
      clicks,
      signups,
      credited,
      deposits,
      paid,
      paid30d,
      l2,
      review: review.length,
      rejected,
      pending,
      pendingCount,
      conversion: share(credited, clicks),
      epc: clicks > 0 ? round2(paid / clicks) : 0,
      cac: credited > 0 ? Math.round(paid / credited) : 0,
      commissionLoad: share(paid, deposits),
      topShare,
      top3Share,
    },
    rows,
    sources,
    review,
    payouts,
    alerts: alerts.slice(0, 5),
    anomalies: anomalies.slice(0, 4),
  };
}
