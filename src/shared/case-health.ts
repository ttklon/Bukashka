/**
 * Здоровье RTP конкретного кейса. Владелец должен видеть не «красивую цифру в
 * настройках», а фактический возврат при текущей цене: режим target-rtp
 * пересчитывает цену, ручные переопределения и каталожные цены — нет.
 *
 * Формулы совпадают с `casePriceOf`: Fit price ставит ручную цену, которая
 * даёт ровно целевой RTP, а не «примерно похоже».
 */

export type CaseHealthStatus = 'ok' | 'low' | 'high' | 'invalid';

export interface CaseHealthInput {
  id: string;
  name: string;
  /** Цена, которую реально платит игрок. */
  price: number;
  /** Ожидаемая стоимость содержимого. */
  ev: number;
  /** Базовая цена каталога — для сравнения и подписи. */
  basePrice?: number;
  /** Ручная цена из экономики, если задана. */
  override?: number | null;
  custom?: boolean;
}

export interface CaseHealthRow extends CaseHealthInput {
  rtp: number;
  rtpPercent: number;
  marginPercent: number;
  deltaPp: number;
  status: CaseHealthStatus;
  label: string;
}

export interface CaseHealthSummary {
  total: number;
  ok: number;
  high: number;
  low: number;
  invalid: number;
  /** Средний RTP по кейсам, а не по обороту: это срез каталога. */
  averageRtp: number;
  averageMargin: number;
  targetRtp: number;
}

/** Допуск 2 п.п.: меньше — шум округления цены до целой капли. */
export const CASE_RTP_TOLERANCE = 0.02;

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Цена под целевой RTP — та же арифметика, что в `casePriceOf`. */
export function fitCasePrice(ev: number, targetRtp: number): number {
  const safeEv = Math.max(0, num(ev));
  const target = Math.min(0.98, Math.max(0.8, num(targetRtp) || 0.94));
  if (safeEv <= 0) return 0;
  return Math.max(25, Math.round(safeEv / target));
}

export function evaluateCase(
  input: CaseHealthInput,
  targetRtp: number,
  tolerance = CASE_RTP_TOLERANCE,
): CaseHealthRow {
  const target = Math.min(0.98, Math.max(0.8, num(targetRtp) || 0.94));
  const price = num(input.price);
  const ev = Math.max(0, num(input.ev));
  const rtp = price > 0 ? ev / price : 0;
  const deltaPp = Math.round((rtp - target) * 1000) / 10;
  const absDelta = Math.abs(rtp - target);
  const status: CaseHealthStatus =
    price <= 0 || ev <= 0 ? 'invalid' : absDelta <= tolerance ? 'ok' : rtp > target ? 'high' : 'low';
  const label =
    status === 'invalid'
      ? 'нет цены или EV'
      : status === 'ok'
        ? 'в норме'
        : status === 'high'
          ? 'RTP выше цели — маржа ниже'
          : 'RTP ниже цели — дорого для игрока';
  return {
    ...input,
    price,
    ev,
    rtp,
    rtpPercent: Math.round(rtp * 1000) / 10,
    marginPercent: Math.round((1 - rtp) * 1000) / 10,
    deltaPp,
    status,
    label,
  };
}

export function summariseCases(rows: CaseHealthRow[], targetRtp: number): CaseHealthSummary {
  const counts = { ok: 0, high: 0, low: 0, invalid: 0 };
  let rtpSum = 0;
  let marginSum = 0;
  let valid = 0;
  for (const row of rows) {
    counts[row.status] += 1;
    if (row.status === 'invalid') continue;
    rtpSum += row.rtp;
    marginSum += 1 - row.rtp;
    valid += 1;
  }
  return {
    total: rows.length,
    ...counts,
    averageRtp: valid ? Math.round((rtpSum / valid) * 1000) / 10 : 0,
    averageMargin: valid ? Math.round((marginSum / valid) * 1000) / 10 : 0,
    targetRtp: Math.round(targetRtp * 1000) / 10,
  };
}
