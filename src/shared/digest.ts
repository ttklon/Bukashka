/** Утренний дайджест владельцу: только агрегаты, без имён и приватных данных. */

export interface OwnerDigestInput {
  /** Локальная дата площадки в формате 30.11. */
  day: string;
  /** Время отправки, например 09:00 UTC. */
  time: string;
  stakes: number;
  payout: number;
  bonuses: number;
  deposits: number;
  newUsers: number;
  active: number;
  partnerPayout: number;
  /** Партнёрская неделя: регистрации, подтверждённые депозиты и выплаты. */
  partnerWeekInvited?: number;
  partnerWeekCredited?: number;
  partnerWeekPaid?: number;
  partnerWeekSource?: string;
  freeCaseClaims?: number;
  freeCaseValue?: number;
  /** Подарки за 7 дней: стоимость и доля оборота. */
  giftCost7d?: number;
  giftShare7d?: number;
  /** Режимы за последний полный день: ставки, выплаты и остаток. */
  modes?: OwnerDigestMode[];
  /** Подпись дня для блока режимов, по умолчанию «вчера». */
  modesDay?: string;
  pendingWithdrawals: number;
  oldestWithdrawalHours: number;
  pendingDeposits: number;
  kycPending: number;
  openTickets: number;
  /** Факт по выдачам: медиана и хвост; пустая строка не печатается. */
  withdrawEtaStatus?: string;
  /** Строки здоровья: OG, леджер, серия. Пустые не печатаются. */
  ogStatus?: string;
  ledgerStatus?: string;
  streakStatus?: string;
  funnelStatus?: string;
  alerts?: string[];
  adminUrl?: string;
}

export interface OwnerDigestMode {
  label: string;
  stake: number;
  payout: number;
  net: number;
  rtp: number | null;
}

const n = (value: number) => new Intl.NumberFormat('ru-RU').format(Math.round(Number(value) || 0));

const hours = (value: number) => {
  const safe = Math.max(0, Number(value) || 0);
  return safe >= 10 ? String(Math.round(safe)) : safe.toFixed(1).replace('.', ',');
};

/**
 * Telegram не любит Markdown без экранирования, поэтому текст сухой и plain.
 * Никаких обещаний и «успехов»: только цифры, очередь и одна-три причины проснуться.
 */
export function buildOwnerDigest(input: OwnerDigestInput): string {
  const ggr = (Number(input.stakes) || 0) - (Number(input.payout) || 0);
  const net = ggr - (Number(input.bonuses) || 0);
  const stakes = Number(input.stakes) || 0;
  const margin = stakes > 0 ? `${((net / stakes) * 100).toFixed(1)}%` : '—';
  const lines = [
    'BUBS DROP · OWNER DIGEST',
    `${input.day} · ${input.time}`,
    '',
    `GGR ${n(ggr)} · NET ${n(net)} · маржа ${margin}`,
    `ставки ${n(input.stakes)} · выдача ${n(input.payout)}`,
    `бонусы ${n(input.bonuses)} · партнёрам ${n(input.partnerPayout)}`,
    `депозиты ${n(input.deposits)} · новые ${n(input.newUsers)} · активные ${n(input.active)}`,
  ];
  if ((input.partnerWeekInvited ?? 0) > 0 || (input.partnerWeekCredited ?? 0) > 0 || (input.partnerWeekPaid ?? 0) > 0) {
    const source = String(input.partnerWeekSource ?? '').trim();
    lines.push(
      `партнёрка 7 дн: +${n(input.partnerWeekInvited ?? 0)} · ${n(input.partnerWeekCredited ?? 0)} с депозитом · выплаты ${n(input.partnerWeekPaid ?? 0)}${source ? ` · канал ${source}` : ''}`,
    );
  }
  if ((input.freeCaseClaims ?? 0) > 0) {
    lines.push(`кейс дня ${n(input.freeCaseClaims ?? 0)} · выдано ${n(input.freeCaseValue ?? 0)}`);
  }
  if ((input.giftCost7d ?? 0) > 0) {
    lines.push(`подарки 7 дн: ${n(input.giftCost7d ?? 0)} · ${(Number(input.giftShare7d) || 0).toFixed(1)}% оборота`);
  }
  const activeModes = (input.modes ?? [])
    .filter((mode) => mode && Number(mode.stake) > 0 && String(mode.label ?? '').trim())
    .sort((a, b) => Math.abs(Number(b.net) || 0) - Math.abs(Number(a.net) || 0))
    .slice(0, 4);
  if (activeModes.length > 0) {
    lines.push('', `режимы ${String(input.modesDay ?? 'вчера').trim() || 'вчера'}:`);
    for (const mode of activeModes) {
      const net = Number(mode.net) || 0;
      const rtp =
        mode.rtp === null || !Number.isFinite(Number(mode.rtp))
          ? '—'
          : `${(Number(mode.rtp) * 100).toFixed(1).replace('.', ',')}%`;
      lines.push(
        `${String(mode.label).trim()} ${n(mode.stake)} → ${n(mode.payout)} · остаток ${net >= 0 ? '+' : '−'}${n(Math.abs(net))} · RTP ${rtp}`,
      );
    }
  }
  if (input.ogStatus || input.ledgerStatus || input.streakStatus || input.funnelStatus) {
    lines.push('');
    for (const status of [input.ogStatus, input.ledgerStatus, input.streakStatus, input.funnelStatus]) {
      const line = String(status ?? '').trim();
      if (line) lines.push(line);
    }
  }
  lines.push(
    '',
    `очередь: вывод ${n(input.pendingWithdrawals)} (${hours(input.oldestWithdrawalHours)} ч) · скины ${n(input.pendingDeposits)} · KYC ${n(input.kycPending)} · тикеты ${n(input.openTickets)}`,
  );
  const payoutLine = String(input.withdrawEtaStatus ?? '').trim();
  if (payoutLine) lines.push(payoutLine);
  const alerts = (input.alerts ?? []).map((alert) => String(alert).trim()).filter(Boolean).slice(0, 3);
  if (alerts.length) {
    lines.push('');
    for (const alert of alerts) lines.push(`! ${alert}`);
  }
  const adminUrl = String(input.adminUrl ?? '').trim();
  if (/^https?:\/\//i.test(adminUrl)) {
    lines.push('', `админка: ${adminUrl}`);
  }
  return lines.join('\n');
}
