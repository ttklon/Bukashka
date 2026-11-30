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
  lastAt: string | null;
  tier: string;
  percent: number;
}

export interface PartnerReportSource {
  source: string;
  clicks: number;
  signups: number;
  credited: number;
}

export interface PartnerReportInput {
  rows: PartnerReportRow[];
  sources: PartnerReportSource[];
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
  alerts: string[];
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
    }))
    .sort((a, b) => b.paid - a.paid || b.credited - a.credited || b.deposits - a.deposits || a.name.localeCompare(b.name));

  const clicks = rows.reduce((sum, row) => sum + row.clicks, 0);
  const signups = rows.reduce((sum, row) => sum + row.signups, 0);
  const credited = rows.reduce((sum, row) => sum + row.credited, 0);
  const deposits = rows.reduce((sum, row) => sum + row.deposits, 0);
  const paid = rows.reduce((sum, row) => sum + row.paid, 0);
  const paid30d = rows.reduce((sum, row) => sum + row.paid30d, 0);
  const l2 = rows.reduce((sum, row) => sum + row.l2, 0);
  const active = rows.filter((row) => row.credited > 0).length;
  const dormant = rows.filter((row) => row.credited === 0).length;
  const topShare = share(rows[0]?.paid ?? 0, paid);
  const top3Share = share(rows.slice(0, 3).reduce((sum, row) => sum + row.paid, 0), paid);

  const alerts: string[] = [];
  const clickedNoCredit = rows.filter((row) => row.clicks > 0 && row.credited === 0).length;
  if (rows.length > 0 && active === 0 && clickedNoCredit > 0) {
    alerts.push(`${clickedNoCredit} партнёров кликали, но ни один приглашённый не подтвердил депозит — проверьте лендинг и оффер.`);
  } else if (clickedNoCredit > 0) {
    alerts.push(`${clickedNoCredit} партнёров без подтверждённого депозита: клики есть, денег нет. Начните с разбора их каналов.`);
  }
  if (paid > 0 && topShare >= 60) {
    alerts.push(`Топ-партнёр даёт ${topShare}% комиссий. Это удобно, но зависимость от одного канала — риск.`);
  }
  if (active > 0 && paid30d === 0) {
    alerts.push('За 30 дней нет новых комиссий: приглашённые не пополняют или программа остыла.');
  }
  if (clicks >= 20 && credited > 0 && share(credited, clicks) < 2) {
    alerts.push(`Конверсия клик → депозит ${share(credited, clicks)}%. Для платного канала это ниже рабочего порога.`);
  }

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
      conversion: share(credited, clicks),
      epc: clicks > 0 ? round2(paid / clicks) : 0,
      cac: credited > 0 ? Math.round(paid / credited) : 0,
      commissionLoad: share(paid, deposits),
      topShare,
      top3Share,
    },
    rows,
    sources: [...input.sources].sort(
      (a, b) => b.clicks - a.clicks || b.credited - a.credited || a.source.localeCompare(b.source),
    ),
    alerts: alerts.slice(0, 3),
  };
}
