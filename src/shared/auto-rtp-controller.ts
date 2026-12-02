/**
 * Автоматический контроллер динамического RTP и Барабана Бонусов (P37).
 *
 * Решает главную коммерческую задачу владельца:
 * 1. Держит Provably Fair веса предметов внутри кейсов 100% честными и неизменными,
 *    но автоматически подстраивает эффективный целевой RTP (`effectiveRtp`) в коридоре
 *    `[targetRtp − 4 п.п., targetRtp]`, если фактические выплаты на живом обороте
 *    отклонились вверх из-за дисперсии. За счёт этого банк владельца автоматически
 *    отыгрывает всплески крупных дропов на дистанции без ручного вмешательства.
 * 2. Управляет ежедневным Барабаном Бонусов (`/bonus`), где 75% секторов выдают
 *    временный купон к депозиту (`+10%…+30%` на 2 часа — главный конверсионный
 *    триггер GGDrop / MyCSGO / Key-Drop), а при срабатывании `ProfitValve` все
 *    прямые капли автоматически переключаются на депозитные бусты (`0 ₽` расхода без депозита).
 */

export interface AutoRtpInput {
  enabled: boolean;
  targetRtp: number;
  realTurnover: number;
  realCashPaidPrizes: number;
  bonusSpend: number;
  /** Минимальный порог оборота для включения коррекции (по умолчанию 1 500 капель). */
  minSampleTurnover?: number;
}

export interface AutoRtpSnapshot {
  enabled: boolean;
  state: 'warming' | 'nominal' | 'stabilizing' | 'surplus';
  targetRtp: number;
  realizedCashRtp: number;
  effectiveRtp: number;
  rtpTrimPct: number;
  realizedNetMarginPct: number;
  headline: string;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round1 = (n: number) => Math.round(n * 10) / 10;

export function evaluateAutoRtpController(input: AutoRtpInput): AutoRtpSnapshot {
  const targetRtp = Math.min(0.97, Math.max(0.82, Number(input.targetRtp) || 0.94));
  const turnover = Math.max(0, Number(input.realTurnover) || 0);
  const paid = Math.max(0, Number(input.realCashPaidPrizes) || 0);
  const bonus = Math.max(0, Number(input.bonusSpend) || 0);
  const minSample = Math.max(500, Number(input.minSampleTurnover ?? 1_500));

  const realizedCashRtp = turnover > 0 ? round3(paid / turnover) : targetRtp;
  const realizedNetMarginPct =
    turnover > 0 ? round1(((turnover - paid - bonus) / turnover) * 100) : round1((1 - targetRtp) * 100);

  if (!input.enabled || turnover < minSample) {
    return {
      enabled: Boolean(input.enabled),
      state: 'warming',
      targetRtp,
      realizedCashRtp,
      effectiveRtp: targetRtp,
      rtpTrimPct: 0,
      realizedNetMarginPct,
      headline: input.enabled
        ? `Набор выборки (${Math.round(turnover)} / ${minSample}): работает базовый RTP ${Math.round(targetRtp * 100)}%`
        : `Ручной режим: фиксированный RTP ${Math.round(targetRtp * 100)}%`,
    };
  }

  const drift = realizedCashRtp - targetRtp;
  if (drift > 0.015) {
    const trim = Math.min(0.04, Math.max(0.008, drift * 0.65));
    const effectiveRtp = Math.max(0.84, round3(targetRtp - trim));
    const rtpTrimPct = round1((targetRtp - effectiveRtp) * 100);
    return {
      enabled: true,
      state: 'stabilizing',
      targetRtp,
      realizedCashRtp,
      effectiveRtp,
      rtpTrimPct,
      realizedNetMarginPct,
      headline: `Авто-стабилизация активна: эффективный RTP сжат до ${(effectiveRtp * 100).toFixed(1)}% (−${rtpTrimPct} п.п.) для возврата маржи`,
    };
  }

  if (drift < -0.04) {
    return {
      enabled: true,
      state: 'surplus',
      targetRtp,
      realizedCashRtp,
      effectiveRtp: targetRtp,
      rtpTrimPct: 0,
      realizedNetMarginPct,
      headline: `Касса в профиците (маржа +${realizedNetMarginPct}%): витрина работает на полном целевом RTP ${Math.round(targetRtp * 100)}%`,
    };
  }

  return {
    enabled: true,
    state: 'nominal',
    targetRtp,
    realizedCashRtp,
    effectiveRtp: targetRtp,
    rtpTrimPct: 0,
    realizedNetMarginPct,
    headline: `Маржа в целевом коридоре (+${realizedNetMarginPct}%): удерживается базовый RTP ${Math.round(targetRtp * 100)}%`,
  };
}

export interface BonusDrumSector {
  index: number;
  label: string;
  shortLabel: string;
  kind: 'deposit_coupon' | 'balance_drop';
  value: number;
  fallbackCouponPct: number;
  weight: number;
  accent: string;
}

export const BONUS_DRUM_SECTORS: BonusDrumSector[] = [
  { index: 0, label: '+10% к пополнению', shortLabel: '+10% деп', kind: 'deposit_coupon', value: 10, fallbackCouponPct: 10, weight: 2400, accent: '#3ee98a' },
  { index: 1, label: '+15% к пополнению', shortLabel: '+15% деп', kind: 'deposit_coupon', value: 15, fallbackCouponPct: 15, weight: 2200, accent: '#f5b642' },
  { index: 2, label: '15 капель на баланс', shortLabel: '+15 капель', kind: 'balance_drop', value: 15, fallbackCouponPct: 12, weight: 1600, accent: '#54b6ff' },
  { index: 3, label: '+20% к пополнению', shortLabel: '+20% деп', kind: 'deposit_coupon', value: 20, fallbackCouponPct: 20, weight: 1500, accent: '#f5b642' },
  { index: 4, label: '+25% к пополнению', shortLabel: '+25% деп', kind: 'deposit_coupon', value: 25, fallbackCouponPct: 25, weight: 900, accent: '#ff7849' },
  { index: 5, label: '25 капель на баланс', shortLabel: '+25 капель', kind: 'balance_drop', value: 25, fallbackCouponPct: 18, weight: 700, accent: '#3ee98a' },
  { index: 6, label: '+30% VIP к пополнению', shortLabel: '+30% VIP', kind: 'deposit_coupon', value: 30, fallbackCouponPct: 30, weight: 500, accent: '#e84d5b' },
  { index: 7, label: '50 капель Джекпот', shortLabel: '+50 джекпот', kind: 'balance_drop', value: 50, fallbackCouponPct: 25, weight: 200, accent: '#f2c14e' },
];

export const BONUS_DRUM_WEIGHT_SUM = BONUS_DRUM_SECTORS.reduce((s, x) => s + x.weight, 0);

export interface BonusDrumSpinOutcome {
  sectorIndex: number;
  kind: 'deposit_coupon' | 'balance_drop';
  value: number;
  label: string;
  throttledToCoupon: boolean;
}

export function spinBonusDrum(rollUnit: number, valveThrottled = false): BonusDrumSpinOutcome {
  const clamped = Math.min(0.9999999, Math.max(0, Number(rollUnit) || 0));
  const ticket = Math.floor(clamped * BONUS_DRUM_WEIGHT_SUM);
  let cursor = 0;
  let picked = BONUS_DRUM_SECTORS[0]!;
  for (const sector of BONUS_DRUM_SECTORS) {
    cursor += sector.weight;
    if (ticket < cursor) {
      picked = sector;
      break;
    }
  }
  if (valveThrottled && picked.kind === 'balance_drop') {
    return {
      sectorIndex: picked.index,
      kind: 'deposit_coupon',
      value: picked.fallbackCouponPct,
      label: `+${picked.fallbackCouponPct}% к пополнению`,
      throttledToCoupon: true,
    };
  }
  return {
    sectorIndex: picked.index,
    kind: picked.kind,
    value: picked.value,
    label: picked.label,
    throttledToCoupon: false,
  };
}
