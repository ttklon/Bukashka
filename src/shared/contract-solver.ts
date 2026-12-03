/**
 * Точный дискретный солвер контрактов CS2 с жёсткой фиксацией маржи владельца (`P42`)
 * и калькулятор окупаемости промо-кампаний блогеров (`Influencer Campaign ROI`).
 *
 * Почему старый линейный ролл `nearestTarget(stake * uniform)` на реальном каталоге опасен:
 * - На дискретной сетке цен округление к ближайшему предмету сдвигает реальное МО вплоть до >100% RTP.
 * - Узкий коридор `0.60×..1.20×` скучен для игрока (на `Key-Drop`, `Case-Battle`, `MyCSGO` вилка `0.25×..4.0×`).
 *
 * Как работает `solveContractDistribution`:
 * 1. Отбирает из каталога до 12 реальных скинов CS2 в коридоре `[0.25×, 4.0×]` от суммы вложенных предметов
 *    (с верхним потолком безопасности `maxPayoutCapRub` от Банка Выдачи).
 * 2. Методом бисекции (64 шага) находит показатель степени `k` распределения `w_i = price_i^(-k)`,
 *    при котором точное дискретное матожидание `Σ(p_i * price_i)` равно `stakeValue * targetRtp` (например, `85%`).
 * 3. Переводит вероятности в `100 000` целых билетов Provably Fair (`1..100 000`) методом наибольшего остатка
 *    с приоритетом дешёвых слотов (`price <= targetEv`), чтобы целочисленное округление НИКОГДА не завышало RTP.
 */

import type { Item, Wear } from './types.ts';
import { wearFromFloat } from './provable.ts';

/**
 * Формула Valve Source 2 (October 2025 Normalized Trade-Up Float Formula)
 * по открытой MIT-реализации `ondraulehla/cs2-tradeup-calculator` (`src/services/float-calculator.ts`):
 * 1. Нормализуем float каждого входного скина к его диапазону `[minFloat, maxFloat]` → `[0, 1]`.
 * 2. Усредняем нормализованные значения по всем 3–10 предметам крафта.
 * 3. Проецируем на выходной диапазон `[outMinFloat, outMaxFloat]`:
 *    `outputFloat = (outMax - outMin) * avgNormalized + outMin`.
 */
export interface Cs2TradeUpFloatInput {
  float: number;
  minFloat?: number;
  maxFloat?: number;
}

export interface Cs2TradeUpFloatPrediction {
  avgNormalizedFloat: number;
  outputFloat: number;
  outputWear: Wear;
  outputWearCode: 'FN' | 'MW' | 'FT' | 'WW' | 'BS';
}

const WEAR_SHORT_MAP: Record<Wear, 'FN' | 'MW' | 'FT' | 'WW' | 'BS'> = {
  'Factory New': 'FN',
  'Minimal Wear': 'MW',
  'Field-Tested': 'FT',
  'Well-Worn': 'WW',
  'Battle-Scarred': 'BS',
};

export function normalizeCs2InputFloat(floatValue: number, minFloat = 0.0, maxFloat = 1.0): number {
  const lo = Math.max(0, Math.min(1, Number.isFinite(minFloat) ? minFloat : 0));
  const hi = Math.max(lo, Math.min(1, Number.isFinite(maxFloat) ? maxFloat : 1));
  if (hi <= lo) return 0;
  const clamped = Math.max(lo, Math.min(hi, Number.isFinite(floatValue) ? floatValue : 0.25));
  return (clamped - lo) / (hi - lo);
}

export function predictCs2TradeUpFloat(
  inputs: readonly Cs2TradeUpFloatInput[],
  outputMinFloat = 0.0,
  outputMaxFloat = 1.0,
): Cs2TradeUpFloatPrediction {
  const outMin = Math.max(0.0001, Math.min(0.99, outputMinFloat));
  const outMax = Math.max(outMin, Math.min(0.9999, outputMaxFloat));
  if (!inputs.length) {
    const mid = Math.round(((outMin + outMax) * 0.35) * 10000) / 10000;
    const w = wearFromFloat(mid);
    return {
      avgNormalizedFloat: 0.35,
      outputFloat: mid,
      outputWear: w,
      outputWearCode: WEAR_SHORT_MAP[w],
    };
  }
  let sumNorm = 0;
  for (const inp of inputs) {
    sumNorm += normalizeCs2InputFloat(inp.float, inp.minFloat ?? 0, inp.maxFloat ?? 1);
  }
  const avgNorm = Math.max(0, Math.min(1, sumNorm / inputs.length));
  const rawOut = outMin + (outMax - outMin) * avgNorm;
  const outputFloat = Math.round(Math.max(0.0001, Math.min(0.9999, rawOut)) * 10000) / 10000;
  const outputWear = wearFromFloat(outputFloat);
  return {
    avgNormalizedFloat: Math.round(avgNorm * 10000) / 10000,
    outputFloat,
    outputWear,
    outputWearCode: WEAR_SHORT_MAP[outputWear],
  };
}

export const CONTRACT_TICKET_SPACE = 100_000;
export const CONTRACT_CORRIDOR_MIN_MULT = 0.25;
export const CONTRACT_CORRIDOR_MAX_MULT = 4.0;

export interface ContractOutcomeSlot {
  item: Item;
  chance: number;
  chancePct: number;
  tickets: number;
  ticketFrom: number;
  ticketTo: number;
  multiplier: number;
}

export interface ContractDistribution {
  stakeValue: number;
  targetRtp: number;
  realizedRtp: number;
  expectedValueRub: number;
  ownerMarginRub: number;
  ownerMarginPct: number;
  minOutcomeRub: number;
  maxOutcomeRub: number;
  slots: ContractOutcomeSlot[];
}

function sampleEvenly<T>(items: T[], maxCount: number): T[] {
  if (items.length <= maxCount) return items;
  if (maxCount <= 1) return [items[0]!];
  const picked: T[] = [];
  const used = new Set<number>();
  for (let i = 0; i < maxCount; i += 1) {
    const idx = Math.min(items.length - 1, Math.round((i * (items.length - 1)) / (maxCount - 1)));
    if (!used.has(idx)) {
      used.add(idx);
      picked.push(items[idx]!);
    }
  }
  return picked;
}

export function solveContractDistribution(input: {
  stakeValue: number;
  catalog: Item[];
  targetRtp?: number;
  maxPayoutCapRub?: number;
  maxSlots?: number;
}): ContractDistribution {
  const stakeValue = Math.max(1, Math.round(Number(input.stakeValue) || 1));
  const targetRtp = Math.min(0.95, Math.max(0.72, Number(input.targetRtp) || 0.85));
  const targetEv = stakeValue * targetRtp;
  const maxSlots = Math.max(4, Math.min(16, input.maxSlots ?? 10));

  const sortedCatalog = [...input.catalog]
    .filter((item) => item && Number.isFinite(item.price) && item.price > 0)
    .sort((a, b) => a.price - b.price);

  if (sortedCatalog.length === 0) {
    return {
      stakeValue,
      targetRtp,
      realizedRtp: 0,
      expectedValueRub: 0,
      ownerMarginRub: stakeValue,
      ownerMarginPct: 100,
      minOutcomeRub: 0,
      maxOutcomeRub: 0,
      slots: [],
    };
  }

  const minBand = Math.max(1, Math.floor(stakeValue * CONTRACT_CORRIDOR_MIN_MULT));
  const rawMaxBand = Math.ceil(stakeValue * CONTRACT_CORRIDOR_MAX_MULT);
  const safeMaxBand =
    typeof input.maxPayoutCapRub === 'number' && input.maxPayoutCapRub > 0
      ? Math.max(Math.ceil(targetEv * 1.25), Math.min(rawMaxBand, Math.round(input.maxPayoutCapRub)))
      : rawMaxBand;

  let inBand = sortedCatalog.filter((it) => it.price >= minBand && it.price <= safeMaxBand);

  // Гарантируем наличие хотя бы одного предмета строго дешевле targetEv (иначе EV <= targetEv недостижим)
  const cheaperPool = sortedCatalog.filter((it) => it.price <= Math.max(1, Math.floor(targetEv * 0.85)));
  if (!inBand.some((it) => it.price < targetEv) && cheaperPool.length > 0) {
    inBand = [cheaperPool[cheaperPool.length - 1]!, ...inBand];
  } else if (inBand.length === 0) {
    inBand = [sortedCatalog[0]!];
  }

  // Гарантируем наличие хотя бы одного предмета дороже ставки (для азарта апсайда в пределах safeMaxBand)
  const upsidePool = sortedCatalog.filter((it) => it.price > targetEv && it.price <= safeMaxBand);
  if (!inBand.some((it) => it.price > targetEv) && upsidePool.length > 0) {
    inBand = [...inBand, upsidePool[Math.min(upsidePool.length - 1, Math.floor(upsidePool.length / 2))]!];
  }

  // Убираем дубли по id и равномерно берём до maxSlots предметов по всему ценовому коридору
  const uniqueById = new Map<string, Item>();
  for (const item of inBand) {
    if (!uniqueById.has(item.id)) uniqueById.set(item.id, item);
  }
  const candidates = sampleEvenly(
    [...uniqueById.values()].sort((a, b) => a.price - b.price),
    maxSlots,
  );

  const n = candidates.length;
  const minPrice = candidates[0]!.price;
  const maxPrice = candidates[n - 1]!.price;

  // Вычисляем непрерывные веса w_i = (price_i / targetEv)^(-k)
  let probs: number[];
  if (n === 1 || minPrice === maxPrice) {
    probs = candidates.map((_, idx) => (idx === 0 ? 1 : 0));
  } else if (targetEv <= minPrice) {
    // Весь коридор выше targetEv (крайний случай минимального скина в каталоге) — максимум веса на самый дешёвый
    probs = candidates.map((_, idx) => (idx === 0 ? 1 : 0));
  } else if (targetEv >= maxPrice) {
    // Ставка настолько велика, что даже потолок ниже targetEv — максимум веса на верхний доступный предмет
    probs = candidates.map((_, idx) => (idx === n - 1 ? 1 : 0));
  } else {
    const evalEv = (k: number): number => {
      let wSum = 0;
      let evSum = 0;
      for (const c of candidates) {
        const ratio = c.price / targetEv;
        const w = Math.exp(-k * Math.log(ratio));
        wSum += w;
        evSum += w * c.price;
      }
      return wSum > 0 ? evSum / wSum : minPrice;
    };

    // При k -> -20 вес уходит в дорогие предметы (EV -> maxPrice > targetEv),
    // при k -> +20 вес уходит в дешёвые предметы (EV -> minPrice < targetEv).
    let lo = -20;
    let hi = 20;
    for (let step = 0; step < 64; step += 1) {
      const mid = (lo + hi) * 0.5;
      if (evalEv(mid) > targetEv) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    const bestK = hi;
    const rawWeights = candidates.map((c) => Math.exp(-bestK * Math.log(c.price / targetEv)));
    const totalW = rawWeights.reduce((acc, w) => acc + w, 0);
    probs = rawWeights.map((w) => (totalW > 0 ? w / totalW : 1 / n));
  }

  // Переводим в 100 000 целых тикетов: минимум 1 билет на каждый показанный предмет
  const tickets = new Array<number>(n).fill(1);
  const distributable = Math.max(0, CONTRACT_TICKET_SPACE - n);
  const exactShares = probs.map((p) => p * distributable);
  let allocated = 0;
  const remainders = exactShares.map((val, idx) => {
    const whole = Math.floor(val);
    tickets[idx]! += whole;
    allocated += whole;
    return { idx, rem: val - whole, price: candidates[idx]!.price };
  });

  let leftover = distributable - allocated;
  // Сначала отдаём остатки предметам <= targetEv по убыванию дробной части, чтобы округление НЕ раздувало RTP выше цели
  remainders.sort((a, b) => {
    const aSafe = a.price <= targetEv ? 1 : 0;
    const bSafe = b.price <= targetEv ? 1 : 0;
    if (aSafe !== bSafe) return bSafe - aSafe;
    return b.rem - a.rem || a.price - b.price;
  });

  for (let i = 0; i < remainders.length && leftover > 0; i += 1) {
    tickets[remainders[i]!.idx]! += 1;
    leftover -= 1;
  }
  if (leftover > 0) {
    tickets[0]! += leftover;
  }

  let cursor = 1;
  let evAccum = 0;
  const slots: ContractOutcomeSlot[] = candidates.map((item, idx) => {
    const count = tickets[idx]!;
    const ticketFrom = cursor;
    const ticketTo = cursor + count - 1;
    cursor = ticketTo + 1;
    const chance = count / CONTRACT_TICKET_SPACE;
    evAccum += chance * item.price;
    return {
      item,
      chance,
      chancePct: Math.round(chance * 100_000) / 1000,
      tickets: count,
      ticketFrom,
      ticketTo,
      multiplier: Math.round((item.price / stakeValue) * 100) / 100,
    };
  });

  const expectedValueRub = Math.round(evAccum * 100) / 100;
  const realizedRtp = Math.round((evAccum / stakeValue) * 10_000) / 10_000;
  const ownerMarginRub = Math.round((stakeValue - evAccum) * 100) / 100;
  const ownerMarginPct = Math.round(((stakeValue - evAccum) / stakeValue) * 1000) / 10;

  return {
    stakeValue,
    targetRtp,
    realizedRtp,
    expectedValueRub,
    ownerMarginRub,
    ownerMarginPct,
    minOutcomeRub: minPrice,
    maxOutcomeRub: maxPrice,
    slots,
  };
}

/** Выбор выигрышного слота контракта по Provably Fair `rollUnit ∈ [0, 1)`. */
export function pickContractSlotByUnit(
  distribution: ContractDistribution,
  rollUnit: number,
): { slot: ContractOutcomeSlot; ticket: number } | null {
  if (distribution.slots.length === 0) return null;
  const safeUnit = Number.isFinite(rollUnit) ? Math.min(0.999999999, Math.max(0, rollUnit)) : 0;
  const ticket = Math.min(CONTRACT_TICKET_SPACE, Math.floor(safeUnit * CONTRACT_TICKET_SPACE) + 1);
  for (const slot of distribution.slots) {
    if (ticket >= slot.ticketFrom && ticket <= slot.ticketTo) {
      return { slot, ticket };
    }
  }
  const fallback = distribution.slots[0]!;
  return { slot: fallback, ticket };
}

/**
 * Калькулятор окупаемости интеграции блогера / стримера для владельца (`P42-08`).
 * Позволяет до запуска рекламы проверить, сколько чистых рублей заработает владелец
 * после фиксированного гонорара (`cpaFixedFeeRub`), промокода к депозиту (`promoBonusPct`),
 * партнёрского процента (`revSharePct`) и оптового закупа выводимых скинов (`wholesaleDiscount`).
 */
export interface InfluencerRoiInput {
  expectedDepositors: number;
  avgFirstDepositRub: number;
  repeatDepositFactor?: number;
  cpaFixedFeeRub: number;
  promoBonusPct: number;
  revSharePct: number;
  targetRtp: number;
  wholesaleDiscountPct?: number;
}

export interface InfluencerRoiResult {
  grossDepositsRub: number;
  acquiringFeeRub: number;
  promoBonusVirtualRub: number;
  revSharePayoutRub: number;
  cpaFixedFeeRub: number;
  expectedSkinsWithdrawnWholesaleRub: number;
  netOwnerProfitRub: number;
  roiPct: number;
  breakevenDepositors: number;
  verdict: 'profitable' | 'marginal' | 'loss';
}

export function simulateInfluencerCampaignRoi(input: InfluencerRoiInput): InfluencerRoiResult {
  const depositors = Math.max(0, Math.round(input.expectedDepositors));
  const avgDep = Math.max(100, Math.round(input.avgFirstDepositRub));
  const repeatMult = Math.max(1, Math.min(3, input.repeatDepositFactor ?? 1.35));
  const cpaFixedFeeRub = Math.max(0, Math.round(input.cpaFixedFeeRub));
  const promoPct = Math.max(0, Math.min(40, input.promoBonusPct)) / 100;
  const revShare = Math.max(0, Math.min(35, input.revSharePct)) / 100;
  const rtp = Math.max(0.75, Math.min(0.96, input.targetRtp));
  const wholesaleDiscount = Math.max(0.1, Math.min(0.35, (input.wholesaleDiscountPct ?? 24) / 100));

  const grossDepositsRub = Math.round(depositors * avgDep * repeatMult);
  const acquiringFeeRub = Math.round(grossDepositsRub * 0.032);
  const promoBonusVirtualRub = Math.round(depositors * avgDep * promoPct);

  // Игроки прокручивают депозит + бонус в среднем 1.75 раза (за счёт sellback и апгрейдов);
  // на вывод в Steam уходит ~38% от выжившей стоимости инвентаря, а закупается с P2P-дисконтом.
  const startingPlayPower = grossDepositsRub + promoBonusVirtualRub;
  const survivingCatalogValue = startingPlayPower * Math.pow(rtp, 1.75) * 0.62;
  const expectedSkinsWithdrawnWholesaleRub = Math.round(survivingCatalogValue * (1 - wholesaleDiscount));
  const revSharePayoutRub = Math.round(depositors * avgDep * revShare);

  const netOwnerProfitRub =
    grossDepositsRub -
    acquiringFeeRub -
    expectedSkinsWithdrawnWholesaleRub -
    revSharePayoutRub -
    cpaFixedFeeRub;

  const totalMarketingSpend = Math.max(1, cpaFixedFeeRub + revSharePayoutRub);
  const roiPct = Math.round((netOwnerProfitRub / totalMarketingSpend) * 1000) / 10;

  // Прибыль с 1 платящего игрока до вычета фиксированного гонорара блогера
  const contributionPerDepositor =
    depositors > 0
      ? (grossDepositsRub - acquiringFeeRub - expectedSkinsWithdrawnWholesaleRub - revSharePayoutRub) / depositors
      : avgDep * 0.45;
  const breakevenDepositors =
    contributionPerDepositor > 0 ? Math.ceil(cpaFixedFeeRub / contributionPerDepositor) : 999_999;

  const verdict: InfluencerRoiResult['verdict'] =
    netOwnerProfitRub >= cpaFixedFeeRub * 0.35 && netOwnerProfitRub > 0
      ? 'profitable'
      : netOwnerProfitRub > 0
        ? 'marginal'
        : 'loss';

  return {
    grossDepositsRub,
    acquiringFeeRub,
    promoBonusVirtualRub,
    revSharePayoutRub,
    cpaFixedFeeRub,
    expectedSkinsWithdrawnWholesaleRub,
    netOwnerProfitRub,
    roiPct,
    breakevenDepositors,
    verdict,
  };
}
