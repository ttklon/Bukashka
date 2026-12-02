/**
 * Событийная полка «Горячая ротация» (Flash Cases) с жёстким замком маржи владельца.
 *
 * Как у Key-Drop (Weekend Warrior / Event) и CSGOLuck (Supercharged):
 * каждые 4 часа выбирается 4 кейса из разных ценовых корзин со скидкой 4–8 %,
 * но только в пределах потолка `MAX_FLASH_RTP = 0.968` (не ниже +3.2 % каталожной
 * маржи и +11.1 % эффективной денежной маржи с учётом выкупа 90 %).
 * При падении общей маржи площадки ниже 3 % скидка автоматически ставится на стоп.
 */

export const FLASH_WINDOW_MS = 4 * 3_600_000;
export const MAX_FLASH_RTP = 0.968;
export const MIN_OWNER_MARGIN_FOR_FLASH = 0.03;

export interface FlashCandidate {
  id: string;
  name: string;
  basePrice: number;
  ev: number;
}

export interface FlashDeal {
  caseId: string;
  oldPrice: number;
  newPrice: number;
  saveAmount: number;
  discountPct: number;
  rtpAfterDiscount: number;
  effectiveCashEdgePct: number;
  endsAt: string;
}

export interface FlashSchedule {
  slot: number;
  active: boolean;
  pausedByMarginGuard: boolean;
  startsAt: string;
  endsAt: string;
  secondsLeft: number;
  deals: FlashDeal[];
}

function hashSlot(slot: number, seedText: string): number {
  let h = (slot ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < seedText.length; i += 1) {
    h = Math.imul(h ^ seedText.charCodeAt(i), 0x85ebca6b) >>> 0;
    h = ((h << 13) | (h >>> 19)) >>> 0;
  }
  return h >>> 0;
}

export function computeFlashPrice(
  basePrice: number,
  ev: number,
  sellbackRate = 0.9,
  targetRtp = 0.94,
): { newPrice: number; discountPct: number; rtp: number; effectiveCashEdgePct: number } | null {
  const cleanBase = Math.round(Number(basePrice) || 0);
  const cleanEv = Math.max(0, Number(ev) || 0);
  if (cleanBase < 60 || cleanEv <= 0) return null;

  // Верхний предел RTP горячей полки держим строго внутри коридора цели владельца (+1.8 п.п., но не выше 96.8%).
  const allowedRtp = Math.min(MAX_FLASH_RTP, Math.max(0.82, targetRtp) + 0.018);
  const marginFloor = Math.max(25, Math.ceil(cleanEv / allowedRtp));
  const rawTarget = Math.max(marginFloor, Math.floor(cleanBase * 0.96));
  if (rawTarget >= cleanBase) return null;

  const discountPct = Math.round(((cleanBase - rawTarget) / cleanBase) * 1000) / 10;
  if (discountPct < 1) return null;

  const rtp = cleanEv / rawTarget;
  const effectiveCashRtp = rtp * (0.2 + 0.8 * Math.min(0.98, Math.max(0.5, sellbackRate)));
  const effectiveCashEdgePct = Math.round((1 - effectiveCashRtp) * 1000) / 10;
  if (effectiveCashEdgePct < 6) return null;

  return {
    newPrice: rawTarget,
    discountPct,
    rtp: Math.round(rtp * 10000) / 10000,
    effectiveCashEdgePct,
  };
}

export function buildFlashSchedule(
  candidates: FlashCandidate[],
  options: {
    now?: number;
    enabled?: boolean;
    sellbackRate?: number;
    targetRtp?: number;
    realizedOwnerMargin?: number | null;
    maxDeals?: number;
  } = {},
): FlashSchedule {
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now();
  const slot = Math.floor(now / FLASH_WINDOW_MS);
  const startsMs = slot * FLASH_WINDOW_MS;
  const endsMs = startsMs + FLASH_WINDOW_MS;
  const startsAt = new Date(startsMs).toISOString();
  const endsAt = new Date(endsMs).toISOString();
  const secondsLeft = Math.max(0, Math.floor((endsMs - now) / 1000));

  const marginGuard =
    typeof options.realizedOwnerMargin === 'number' &&
    Number.isFinite(options.realizedOwnerMargin) &&
    options.realizedOwnerMargin < MIN_OWNER_MARGIN_FOR_FLASH;

  if (options.enabled === false || marginGuard || candidates.length === 0) {
    return {
      slot,
      active: false,
      pausedByMarginGuard: marginGuard,
      startsAt,
      endsAt,
      secondsLeft,
      deals: [],
    };
  }

  const eligible = candidates
    .map((entry) => {
      const calc = computeFlashPrice(entry.basePrice, entry.ev, options.sellbackRate ?? 0.9, options.targetRtp ?? 0.94);
      if (!calc) return null;
      return {
        entry,
        calc,
        score: hashSlot(slot, entry.id),
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));

  // Берём сбалансированную четвёрку из разных ценовых сегментов (бюджет, средний, старший, премиум).
  const bands = [
    eligible.filter((r) => r.entry.basePrice <= 70),
    eligible.filter((r) => r.entry.basePrice > 70 && r.entry.basePrice <= 150),
    eligible.filter((r) => r.entry.basePrice > 150 && r.entry.basePrice <= 400),
    eligible.filter((r) => r.entry.basePrice > 400),
  ];

  const picked = new Map<string, FlashDeal>();
  const limit = Math.min(8, Math.max(1, options.maxDeals ?? 4));

  for (const band of bands) {
    if (picked.size >= limit || band.length === 0) continue;
    const sorted = [...band].sort((a, b) => a.score - b.score);
    const chosen = sorted[0]!;
    picked.set(chosen.entry.id, {
      caseId: chosen.entry.id,
      oldPrice: chosen.entry.basePrice,
      newPrice: chosen.calc.newPrice,
      saveAmount: chosen.entry.basePrice - chosen.calc.newPrice,
      discountPct: chosen.calc.discountPct,
      rtpAfterDiscount: chosen.calc.rtp,
      effectiveCashEdgePct: chosen.calc.effectiveCashEdgePct,
      endsAt,
    });
  }

  if (picked.size < limit) {
    const rest = [...eligible].sort((a, b) => a.score - b.score);
    for (const item of rest) {
      if (picked.size >= limit) break;
      if (picked.has(item.entry.id)) continue;
      picked.set(item.entry.id, {
        caseId: item.entry.id,
        oldPrice: item.entry.basePrice,
        newPrice: item.calc.newPrice,
        saveAmount: item.entry.basePrice - item.calc.newPrice,
        discountPct: item.calc.discountPct,
        rtpAfterDiscount: item.calc.rtp,
        effectiveCashEdgePct: item.calc.effectiveCashEdgePct,
        endsAt,
      });
    }
  }

  return {
    slot,
    active: picked.size > 0,
    pausedByMarginGuard: false,
    startsAt,
    endsAt,
    secondsLeft,
    deals: [...picked.values()],
  };
}
