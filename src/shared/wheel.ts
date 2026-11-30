/**
 * Колесо: восемь секторов с разной шириной. Ширина сектора — это и есть шанс:
 * никакой скрытой таблицы, игрок видит доли на самом диске и в легенде.
 *
 * Базовые множители подобраны так, что при марже 5 % математическое ожидание
 * ровно 95 копеек с рубля. Если владелец меняет `wheelEdge` в админке,
 * множители масштабируются, а вероятности остаются прежними.
 */
export const WHEEL = {
  minStake: 10,
  maxStake: 20_000,
  edge: 0.05,
} as const;

export interface WheelSegment {
  /** Множитель выплаты; 0 — сектор «мимо». */
  multiplier: number;
  /** Вес в сотых долях процента: 3600 = 36,00 %. Сумма — 10 000. */
  weight: number;
}

/** Базовый диск: ev = 0,95 при марже 5 %. Сумма весов ровно 10 000. */
export const WHEEL_SEGMENTS: WheelSegment[] = [
  { multiplier: 0, weight: 3600 },
  { multiplier: 0.5, weight: 2200 },
  { multiplier: 1, weight: 1600 },
  { multiplier: 1.5, weight: 1000 },
  { multiplier: 2, weight: 800 },
  { multiplier: 10, weight: 100 },
  { multiplier: 3, weight: 400 },
  { multiplier: 5, weight: 300 },
];

export const WHEEL_WEIGHT_TOTAL = 10_000;

const clampEdge = (edge: number) => Math.min(0.3, Math.max(0, Number.isFinite(edge) ? edge : WHEEL.edge));

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Базовый возврат: сумма (вес × множитель) / 10 000. */
export function wheelBaseRtp(segments: WheelSegment[] = WHEEL_SEGMENTS): number {
  const total = segments.reduce((sum, segment) => sum + segment.weight, 0);
  if (!(total > 0)) return 0;
  return segments.reduce((sum, segment) => sum + (segment.weight / total) * segment.multiplier, 0);
}

/**
 * Множители с учётом маржи. При 5 % это ровно базовый диск, при другой марже
 * все выплаты умножаются на один коэффициент — шансы не трогаем.
 */
export function wheelSegments(edge: number = WHEEL.edge): WheelSegment[] {
  const target = 1 - clampEdge(edge);
  const base = wheelBaseRtp();
  const scale = base > 0 ? target / base : 1;
  return WHEEL_SEGMENTS.map((segment) => ({
    weight: segment.weight,
    multiplier: segment.multiplier > 0 ? round2(segment.multiplier * scale) : 0,
  }));
}

/** Фактический RTP после округления множителей. */
export function wheelRtp(edge: number = WHEEL.edge): number {
  return wheelBaseRtp(wheelSegments(edge));
}

/** Доля сектора в процентах — для легенды и подписей. */
export function wheelChance(segment: WheelSegment): number {
  return Math.round((segment.weight / WHEEL_WEIGHT_TOTAL) * 10_000) / 100;
}

/** Угол начала сектора в градусах, от верхней точки по часовой стрелке. */
export function wheelAngle(index: number, segments: WheelSegment[] = WHEEL_SEGMENTS): number {
  let degrees = 0;
  for (let cursor = 0; cursor < index; cursor += 1) {
    degrees += ((segments[cursor]?.weight ?? 0) / WHEEL_WEIGHT_TOTAL) * 360;
  }
  return degrees;
}

export function wheelSweep(segment: WheelSegment): number {
  return (segment.weight / WHEEL_WEIGHT_TOTAL) * 360;
}

/**
 * Выбор сектора из первых 8 hex-символов HMAC. 10 000 равных корзин:
 * 0–3599 — первый сектор, 3600–5799 — второй и так далее. Детерминированно.
 */
export function wheelIndex(rollHex: string, segments: WheelSegment[] = WHEEL_SEGMENTS): number {
  const parsed = parseInt(String(rollHex).slice(0, 8), 16);
  const unit = Number.isFinite(parsed) ? parsed / 0x1_0000_0000 : 0;
  const tick = Math.min(WHEEL_WEIGHT_TOTAL - 1, Math.max(0, Math.floor(unit * WHEEL_WEIGHT_TOTAL)));
  let cumulative = 0;
  for (let index = 0; index < segments.length; index += 1) {
    cumulative += segments[index].weight;
    if (tick < cumulative) return index;
  }
  return Math.max(0, segments.length - 1);
}

export function normalizeWheelStake(value: unknown): number | null {
  const stake = Math.round(Number(value));
  if (!Number.isFinite(stake) || stake < WHEEL.minStake || stake > WHEEL.maxStake) return null;
  return stake;
}

export function wheelPayout(stake: number, multiplier: number): number {
  const amount = Math.max(0, Number(stake));
  const factor = Math.max(0, Number(multiplier));
  return Math.max(0, Math.round(amount * factor));
}
