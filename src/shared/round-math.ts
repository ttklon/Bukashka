/**
 * Денежная математика раунда, билетной шкалы 1–100 000 и юнит-экономики владельца.
 *
 * Расчёт чистой прибыли раунда и жёстких коридоров RTP адаптирован из открытой
 * библиотеки `vfairgames/vfair-games` (Apache-2.0, `libs/game-math`): ставка,
 * валовая выплата и чистый результат (`payout − stake`) никогда не смешиваются,
 * поэтому частичный возврат ×0.5 больше не выглядит в интерфейсе как «выигрыш».
 */

export const TICKET_SPACE = 100_000;
export const MIN_GAME_EDGE = 0.02;
export const MAX_GAME_RTP = 1 - MIN_GAME_EDGE;
export const MAX_CONTRACT_RTP = 0.98;
export const MAX_SELLBACK_RATE = 0.98;

export type RoundOutcome = 'profit' | 'even' | 'partial' | 'loss';

export interface BalanceSettlement {
  stake: number;
  payout: number;
  /** Чистое изменение баланса игрока за раунд: `payout − stake`. */
  net: number;
  /** Чистая прибыль поверх ставки (0 при убытке или возврате). */
  profitOnWin: number;
  multiplier: number;
  outcome: RoundOutcome;
}

export interface ItemSettlement {
  spent: number;
  itemValue: number;
  sellValue: number;
  sellbackPercent: number;
  /** Разница по каталожной цене предмета (`itemValue − spent`). */
  netByItem: number;
  /** Разница при мгновенной продаже на баланс (`sellValue − spent`). */
  netByCash: number;
  outcome: RoundOutcome;
}

export interface TicketInterval {
  ticketFrom: number;
  ticketTo: number;
  tickets: number;
  chancePercent: number;
}

export interface OwnerUnitEconomics {
  /** Заявленный возврат по ценам предметов каталога, %. */
  catalogRtpPct: number;
  /** Валовая маржа каталога на 1 оборот (`100 − catalogRtpPct`), %. */
  catalogEdgePct: number;
  /** Доля выкупа предмета на баланс, %. */
  sellbackPct: number;
  /** Оценочная доля дропов, уходящих в выкуп на баланс (факт или ориентир 80%). */
  sellbackSharePct: number;
  /** Реальный денежный возврат с учётом спреда выкупа, %. */
  effectiveRtpPct: number;
  /** Реальная маржа владельца на 1 оборот с учётом выкупа, %. */
  effectiveEdgePct: number;
  /** Сколько капель оставляет владельцу 1 000 оборота с учётом выкупа (до бонусов). */
  effectiveNetPer1000: number;
  /** Во сколько раз прокручивается депозит за счёт реинвеста выкупленных скинов. */
  turnoverMultiplier: number;
  /** Доля бонусов от оборота за окно, %. */
  bonusSharePct: number;
  /** Чистая маржа владельца на 1 оборот после бонусов, %. */
  netEdgeAfterBonusesPct: number;
  /** Положительно ли математическое ожидание владельца на дистанции. */
  guaranteedPositive: boolean;
}

const cleanInt = (value: number): number => (Number.isFinite(value) ? Math.round(value) : 0);

/**
 * Честный разбор денежного раунда (мины, плинко, кости, краш, колесо).
 * `outcome === 'profit'` только когда выплата строго больше ставки!
 */
export function settleBalanceRound(stakeRaw: number, payoutRaw: number): BalanceSettlement {
  const stake = Math.max(0, cleanInt(stakeRaw));
  const payout = Math.max(0, cleanInt(payoutRaw));
  const net = payout - stake;
  const profitOnWin = Math.max(0, net);
  const multiplier = stake > 0 ? Math.round((payout / stake) * 10000) / 10000 : 0;
  const outcome: RoundOutcome =
    net > 0 ? 'profit' : net === 0 && stake > 0 ? 'even' : payout > 0 ? 'partial' : 'loss';
  return { stake, payout, net, profitOnWin, multiplier, outcome };
}

/**
 * Честный разбор предметного раунда (кейс, апгрейд, раскладка, баттл):
 * видно и стоимость полученных скинов, и сумму при мгновенной продаже на баланс.
 */
export function settleItemRound(
  spentRaw: number,
  itemValueRaw: number,
  sellbackRateRaw = 0.9,
): ItemSettlement {
  const spent = Math.max(0, cleanInt(spentRaw));
  const itemValue = Math.max(0, cleanInt(itemValueRaw));
  const rate = Number.isFinite(sellbackRateRaw) ? Math.min(1, Math.max(0.5, sellbackRateRaw)) : 0.9;
  const sellValue = Math.max(0, Math.round(itemValue * rate));
  const netByItem = itemValue - spent;
  const netByCash = sellValue - spent;
  const outcome: RoundOutcome =
    netByCash > 0 ? 'profit' : netByItem >= 0 ? 'even' : itemValue > 0 ? 'partial' : 'loss';
  return {
    spent,
    itemValue,
    sellValue,
    sellbackPercent: Math.round(rate * 100),
    netByItem,
    netByCash,
    outcome,
  };
}

/**
 * Переводит вероятности предметов кейса в непрерывные билеты `1..100 000`
 * (стандарт публичной верификации DatDrop / Clash.GG / CSGOEmpire).
 *
 * Каждый предмет получает минимум 1 билет (0,001%), а остаток округления
 * всегда уходит предмету с самым широким пулом (самому дешёвому), чтобы не
 * раздувать шанс ножа и не уводить RTP вверх.
 */
export function projectTicketRanges(chances: readonly number[]): TicketInterval[] {
  if (chances.length === 0) return [];
  const totalChance = chances.reduce((sum, c) => sum + (Number.isFinite(c) && c > 0 ? c : 0), 0);
  const normalized =
    totalChance > 0
      ? chances.map((c) => (Number.isFinite(c) && c > 0 ? c / totalChance : 0))
      : chances.map(() => 1 / chances.length);

  const widths = normalized.map((share) => Math.max(1, Math.floor(share * TICKET_SPACE)));
  let remainder = TICKET_SPACE - widths.reduce((sum, w) => sum + w, 0);

  if (remainder > 0) {
    let widest = 0;
    for (let i = 1; i < widths.length; i += 1) {
      if (widths[i]! >= widths[widest]!) widest = i;
    }
    widths[widest]! += remainder;
  } else if (remainder < 0) {
    while (remainder < 0) {
      let widest = 0;
      for (let i = 1; i < widths.length; i += 1) {
        if (widths[i]! > widths[widest]!) widest = i;
      }
      if (widths[widest]! <= 1) break;
      const cut = Math.min(-remainder, widths[widest]! - 1);
      widths[widest]! -= cut;
      remainder += cut;
    }
  }

  const intervals: TicketInterval[] = [];
  let cursor = 1;
  for (const tickets of widths) {
    intervals.push({
      ticketFrom: cursor,
      ticketTo: cursor + tickets - 1,
      tickets,
      chancePercent: Math.round((tickets / TICKET_SPACE) * 100000) / 1000,
    });
    cursor += tickets;
  }
  return intervals;
}

/** Номер победного билета `1..100 000` из дробного ролла `[0, 1)`. */
export function rollToTicket(unit: number): number {
  const clamped = Number.isFinite(unit) ? Math.min(0.9999999, Math.max(0, unit)) : 0;
  return Math.min(TICKET_SPACE, Math.max(1, Math.floor(clamped * TICKET_SPACE) + 1));
}

/**
 * Считает полную экономику владельца: почему при 94% каталожного RTP площадка
 * зарабатывает ~12–14% с каждого оборота за счёт спреда мгновенного выкупа скинов.
 */
export function computeOwnerUnitEconomics(input: {
  targetRtp: number;
  sellbackRate: number;
  /** Фактическая доля проданных на баланс скинов (0..1); если выборки мало — 0,80. */
  observedSellbackShare?: number | null;
  /** Фактическая доля бонусов от оборота недели (0..1). */
  bonusShare?: number;
}): OwnerUnitEconomics {
  const rtp = Math.min(0.98, Math.max(0.5, Number(input.targetRtp) || 0.94));
  const sellback = Math.min(0.98, Math.max(0.5, Number(input.sellbackRate) || 0.9));
  const sellShare =
    input.observedSellbackShare !== null &&
    input.observedSellbackShare !== undefined &&
    Number.isFinite(input.observedSellbackShare)
      ? Math.min(0.98, Math.max(0.1, input.observedSellbackShare))
      : 0.8;
  const withdrawShare = 1 - sellShare;
  const effectiveRtp = rtp * (withdrawShare + sellShare * sellback);
  const effectiveEdge = 1 - effectiveRtp;
  const bonusShare = Math.max(0, Math.min(1, Number(input.bonusShare) || 0));
  const netEdge = effectiveEdge - bonusShare;
  const recycleRatio = Math.min(0.95, rtp * sellShare * sellback);
  const turnoverMultiplier = Math.round((1 / Math.max(0.05, 1 - recycleRatio)) * 10) / 10;

  return {
    catalogRtpPct: Math.round(rtp * 1000) / 10,
    catalogEdgePct: Math.round((1 - rtp) * 1000) / 10,
    sellbackPct: Math.round(sellback * 1000) / 10,
    sellbackSharePct: Math.round(sellShare * 1000) / 10,
    effectiveRtpPct: Math.round(effectiveRtp * 1000) / 10,
    effectiveEdgePct: Math.round(effectiveEdge * 1000) / 10,
    effectiveNetPer1000: Math.round(effectiveEdge * 1000),
    turnoverMultiplier,
    bonusSharePct: Math.round(bonusShare * 1000) / 10,
    netEdgeAfterBonusesPct: Math.round(netEdge * 1000) / 10,
    guaranteedPositive: rtp <= MAX_GAME_RTP && netEdge > 0,
  };
}
