/**
 * Партнёрская программа: процент растёт от числа приглашённых, которые
 * подтвердили первый депозит. Считаем именно «кредитованных», а не клики и не
 * регистрации — иначе партнёр получал бы повышенный процент за пустые профили.
 *
 * Базовый процент задаёт владелец (`referralPercent`, по умолчанию 5 %).
 * Уровни — множители базы: 1× / 1,4× / 2×. При базе 5 % это обещанные 5/7/10 %.
 */

export interface PartnerTier {
  id: 'starter' | 'partner' | 'ambassador';
  name: string;
  /** Сколько приглашённых должны подтвердить первый депозит. */
  minCredited: number;
  /** Множитель базового процента. */
  share: number;
  color: string;
  hint: string;
}

export const PARTNER_TIERS: PartnerTier[] = [
  {
    id: 'starter',
    name: 'Старт',
    minCredited: 0,
    share: 1,
    color: '#8e8b83',
    hint: 'Базовая ставка — с первого подтверждённого депозита',
  },
  {
    id: 'partner',
    name: 'Партнёр',
    minCredited: 5,
    share: 1.4,
    color: '#86df5a',
    hint: 'Больше депозитов в сети — выше процент',
  },
  {
    id: 'ambassador',
    name: 'Амбассадор',
    minCredited: 20,
    share: 2,
    color: '#f2c14e',
    hint: 'Максимальная ставка для вашей сети',
  },
];

/**
 * Первый депозит — самый рискованный: его можно оспорить, вернуть или провести
 * с самореферала. Держим комиссию 7 дней и только потом выводим на баланс.
 */
export const REFERRAL_HOLD_DAYS = 7;
export const REFERRAL_HOLD_MS = REFERRAL_HOLD_DAYS * 86_400_000;

export function referralHoldUntil(createdAt = Date.now()): string {
  return new Date(createdAt + REFERRAL_HOLD_MS).toISOString();
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function partnerTierFor(credited: number): PartnerTier {
  const count = Math.max(0, Math.round(Number(credited) || 0));
  let current = PARTNER_TIERS[0];
  for (const tier of PARTNER_TIERS) {
    if (count >= tier.minCredited) current = tier;
  }
  return current;
}

/** Эффективный процент партнёра с учётом базы владельца. */
export function partnerPercent(basePercent: number, credited: number): number {
  const base = Math.min(20, Math.max(0, Number(basePercent) || 0));
  return Math.min(20, round2(base * partnerTierFor(credited).share));
}

export interface PartnerView {
  tier: PartnerTier;
  next: PartnerTier | null;
  credited: number;
  toNext: number;
  /** Прогресс внутри текущего уровня, 0–1. */
  progress: number;
  basePercent: number;
  percent: number;
  nextPercent: number;
}

export function partnerView(basePercent: number, credited: number): PartnerView {
  const count = Math.max(0, Math.round(Number(credited) || 0));
  const tier = partnerTierFor(count);
  const index = PARTNER_TIERS.findIndex((entry) => entry.id === tier.id);
  const next = PARTNER_TIERS[index + 1] ?? null;
  const base = Math.min(20, Math.max(0, Number(basePercent) || 0));
  if (!next) {
    return {
      tier,
      next: null,
      credited: count,
      toNext: 0,
      progress: 1,
      basePercent: base,
      percent: partnerPercent(base, count),
      nextPercent: partnerPercent(base, count),
    };
  }
  const span = next.minCredited - tier.minCredited;
  const done = Math.max(0, count - tier.minCredited);
  return {
    tier,
    next,
    credited: count,
    toNext: Math.max(0, next.minCredited - count),
    progress: span > 0 ? Math.min(1, done / span) : 0,
    basePercent: base,
    percent: partnerPercent(base, count),
    nextPercent: partnerPercent(base, count + (next.minCredited - count)),
  };
}

/** UTM-метка превращается в безопасный ключ: без пробелов, ссылок и эмодзи. */
export function normalizeReferralSource(value: unknown, fallback = 'direct'): string {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  const clean = raw
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return clean || fallback;
}

/** Ссылка партнёра с UTM-меткой. `direct` не засоряет адрес лишним параметром. */
export function referralLink(origin: string, code: string, source?: string): string {
  const base = origin.replace(/\/+$/, '');
  const cleanCode = encodeURIComponent(String(code ?? '').trim());
  const cleanSource = normalizeReferralSource(source, 'direct');
  const utm = cleanSource === 'direct' ? '' : `&utm_source=${encodeURIComponent(cleanSource)}`;
  return `${base}/?ref=${cleanCode}${utm}`;
}

/** IP приходит в разных видах: `::ffff:127.0.0.1` и `127.0.0.1` — один адрес. */
export function normalizeIp(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^::ffff:/, '');
}

export type ReferralGuardReason = 'self_click' | 'same_ip';

/**
 * Первая линия защиты партнёрки. Не пытаемся «поймать всё»: отсекаем самый
 * дешёвый самореферал (своя же сессия) и ставим на проверку совпадение IP.
 * Совпадение IP — не приговор: NAT, общий Wi-Fi и семья дают ложные срабатывания,
 * поэтому комиссия не начисляется сразу, а ждёт решения владельца.
 */
export function referralGuard(input: {
  sessionUserId?: string | null;
  referrerId?: string | null;
  inviteeIp?: string | null;
  referrerRegIp?: string | null;
  referrerLastIp?: string | null;
}): { action: 'allow' | 'ignore' | 'hold'; reason: ReferralGuardReason | null } {
  if (input.sessionUserId && input.referrerId && input.sessionUserId === input.referrerId) {
    return { action: 'ignore', reason: 'self_click' };
  }
  const invitee = normalizeIp(input.inviteeIp);
  if (invitee) {
    const known = new Set([normalizeIp(input.referrerRegIp), normalizeIp(input.referrerLastIp)].filter(Boolean));
    if (known.has(invitee)) return { action: 'hold', reason: 'same_ip' };
  }
  return { action: 'allow', reason: null };
}
