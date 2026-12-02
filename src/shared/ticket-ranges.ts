/**
 * Детерминированная шкала билетов [1 .. 100 000] (адаптация паттерна marcoonroad/spadille, MIT
 * и открытых таблиц Skin.Club) + синхронизация Auto-RTP по всем 10 игровым режимам
 * и когортный симулятор живого трафика казны владельца (P39).
 */

import type { EconomyConfig } from './economy-config.ts';
import type { AutoRtpSnapshot } from './auto-rtp-controller.ts';
import type { CaseItem, Rarity } from './types.ts';
import { estimateWholesaleSkinQuote } from './wholesale-pricer.ts';

export const VERIFIABLE_TICKET_SPACE = 100_000;

export interface VerifiableTicketRow {
  skinId: string;
  name: string;
  tier: Rarity;
  price: number;
  chance: number;
  startTicket: number;
  endTicket: number;
  rangeLabel: string;
}

function padTicket(n: number): string {
  return String(Math.max(1, Math.min(VERIFIABLE_TICKET_SPACE, Math.round(n)))).padStart(5, '0');
}

/**
 * Строит непрерывную целочисленную таблицу билетов 1..100 000 без дыр и пересечений.
 * Каждый предмет получает минимум 1 билет, а сумма билетов строго равна 100 000.
 */
export function buildCaseTicketTable(contents: CaseItem[]): VerifiableTicketRow[] {
  if (!contents.length) return [];
  const totalChance = contents.reduce((sum, item) => sum + Math.max(0, item.chance), 0) || 1;

  // Базовое распределение билетов с гарантией >= 1 билета на каждый предмет пула
  const counts = contents.map((item) =>
    Math.max(1, Math.round((Math.max(0, item.chance) / totalChance) * VERIFIABLE_TICKET_SPACE)),
  );
  let diff = VERIFIABLE_TICKET_SPACE - counts.reduce((a, b) => a + b, 0);

  // Корректируем округление на самом массовом предмете, чтобы сумма строго равнялась 100 000
  if (diff !== 0) {
    let maxIdx = 0;
    for (let i = 1; i < counts.length; i += 1) {
      if (counts[i]! > counts[maxIdx]!) maxIdx = i;
    }
    counts[maxIdx] = Math.max(1, counts[maxIdx]! + diff);
    diff = VERIFIABLE_TICKET_SPACE - counts.reduce((a, b) => a + b, 0);
    for (let i = 0; diff !== 0 && i < counts.length; i += 1) {
      if (diff < 0 && counts[i]! > 1) {
        const take = Math.min(counts[i]! - 1, -diff);
        counts[i]! -= take;
        diff += take;
      } else if (diff > 0) {
        counts[i]! += diff;
        diff = 0;
      }
    }
  }

  let cursor = 1;
  return contents.map((entry, idx) => {
    const span = counts[idx]!;
    const startTicket = cursor;
    const endTicket = idx === contents.length - 1 ? VERIFIABLE_TICKET_SPACE : cursor + span - 1;
    cursor = endTicket + 1;
    const rangeLabel =
      startTicket === endTicket ? `#${padTicket(startTicket)}` : `#${padTicket(startTicket)}–#${padTicket(endTicket)}`;
    return {
      skinId: entry.skin.id,
      name: entry.skin.name,
      tier: entry.tier,
      price: entry.price,
      chance: entry.chance,
      startTicket,
      endTicket,
      rangeLabel,
    };
  });
}

export function rollToTicket(roll: number): number {
  const clamped = Math.max(0, Math.min(0.999999999, Number.isFinite(roll) ? roll : 0));
  return Math.max(1, Math.min(VERIFIABLE_TICKET_SPACE, Math.floor(clamped * VERIFIABLE_TICKET_SPACE) + 1));
}

export function resolveTicketRow(rows: VerifiableTicketRow[], ticket: number): VerifiableTicketRow | null {
  if (!rows.length) return null;
  const clamped = Math.max(1, Math.min(VERIFIABLE_TICKET_SPACE, Math.floor(ticket)));
  for (const row of rows) {
    if (clamped >= row.startTicket && clamped <= row.endTicket) return row;
  }
  return rows[rows.length - 1] ?? null;
}

/**
 * Распространяет поправку Auto-RTP сразу на ВСЕ 10 игровых режимов площадки:
 * при перегреве выплат синхронно сжимается targetRtp кейсов/баттлов и повышается
 * комиссия Upgrade, Mines, Plinko, Dice, Wheel, Crash и Changer.
 */
export function applyMultiModeAutoRtp(base: EconomyConfig, snap: AutoRtpSnapshot): EconomyConfig {
  const trim = Math.max(0, base.targetRtp - snap.effectiveRtp);
  if (trim < 0.0005) return base;

  const bumpEdge = (edge: number, factor: number, cap = 0.15) =>
    Math.min(cap, Math.round((edge + trim * factor) * 10000) / 10000);

  return {
    ...base,
    targetRtp: snap.effectiveRtp,
    upgradeEdge: bumpEdge(base.upgradeEdge, 0.75, 0.14),
    minesEdge: bumpEdge(base.minesEdge, 0.75, 0.14),
    plinkoEdge: bumpEdge(base.plinkoEdge, 0.75, 0.14),
    diceEdge: bumpEdge(base.diceEdge, 0.75, 0.14),
    crashEdge: bumpEdge(base.crashEdge, 0.75, 0.14),
    wheelEdge: bumpEdge(base.wheelEdge, 0.75, 0.14),
    changerEdge: bumpEdge(base.changerEdge, 0.5, 0.18),
  };
}

export interface CohortModeStat {
  mode: string;
  turnoverRub: number;
  houseEdgePct: number;
  ownerGainRub: number;
}

export interface CohortSimulationResult {
  players: number;
  grossDepositsRub: number;
  promoBonusIssuedRub: number;
  totalTurnoverRub: number;
  wagerVelocity: number;
  modes: CohortModeStat[];
  sellbackRetainedRub: number;
  catalogWithdrawRequestedRub: number;
  shieldHeldRub: number;
  wholesaleBotPaidRub: number;
  wholesaleArbitrageSavedRub: number;
  paymentGatewayFeeRub: number;
  netOwnerCashProfitRub: number;
  netOwnerRoiPct: number;
}

function createPrng(seed = 20261130): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4_294_967_296;
  };
}

/**
 * Когортный симулятор 100 реальных игроков по всем режимам (Кейсы, Баттлы, Апгрейд,
 * Обменник скинов, Быстрые игры, промокоды +15% к депозиту, выкуп и вывод через трейд-бота).
 * Наглядно показывает владельцу движение каждого рубля от депозита до чистой кассы.
 */
export function simulateMultiModeCohort(options: {
  players?: number;
  avgDepositRub?: number;
  promoDepositBonusPct?: number;
  economy: EconomyConfig;
  seed?: number;
}): CohortSimulationResult {
  const players = Math.max(10, Math.min(1_000, Math.round(options.players ?? 100)));
  const cfg = options.economy;
  const rnd = createPrng(options.seed ?? 20261130);

  const scale = options.avgDepositRub ? Math.max(0.1, options.avgDepositRub / 3980) : 1;
  const promoRate = typeof options.promoDepositBonusPct === 'number'
    ? Math.max(0, Math.min(0.5, options.promoDepositBonusPct / 100))
    : 0.15;
  const depositTiers = [300, 500, 1000, 1000, 1500, 2500, 3000, 5000, 10000, 15000].map((v) =>
    Math.max(100, Math.round(v * scale)),
  );
  let grossDepositsRub = 0;
  let promoBonusIssuedRub = 0;

  let caseTurnover = 0;
  let battleTurnover = 0;
  let upgradeTurnover = 0;
  let changerTurnover = 0;
  let fastGamesTurnover = 0;

  let sellbackRetainedRub = 0;
  let catalogWithdrawRequestedRub = 0;
  let shieldHeldRub = 0;
  let wholesaleBotPaidRub = 0;

  const caseEdge = Math.max(0.02, 1 - cfg.targetRtp);
  const upgEdge = Math.max(0.02, cfg.upgradeEdge);
  const chgEdge = Math.max(0.04, cfg.changerEdge);
  const fastEdge = Math.max(0.02, (cfg.minesEdge + cfg.crashEdge + cfg.plinkoEdge) / 3);

  for (let p = 0; p < players; p += 1) {
    const dep = depositTiers[Math.floor(rnd() * depositTiers.length)]!;
    grossDepositsRub += dep;
    // ~55% игроков активируют депозитный промокод
    const hasPromo = rnd() < 0.55;
    const bonus = hasPromo ? Math.round(dep * promoRate) : 0;
    promoBonusIssuedRub += bonus;

    let bank = dep + bonus;
    let inventoryVal = 0;

    // Цикл игровой сессии игрока (3–5 волн перекрутки)
    for (let wave = 0; wave < 4 && bank >= 45; wave += 1) {
      const caseSpend = Math.round(bank * 0.58);
      const battleSpend = Math.round(bank * 0.24);
      const fastSpend = Math.max(0, bank - caseSpend - battleSpend);
      bank = 0;

      caseTurnover += caseSpend;
      battleTurnover += battleSpend;
      fastGamesTurnover += fastSpend;

      // Выпавшие скины из кейсов и баттлов с учётом волатильности
      const luck = 0.55 + rnd() * 0.92; // среднее ~1.01 вокруг RTP
      const droppedSkins = Math.round((caseSpend + battleSpend) * cfg.targetRtp * luck);
      const fastPayout = Math.round(fastSpend * (1 - fastEdge) * (0.6 + rnd() * 0.8));
      bank += fastPayout;
      inventoryVal += droppedSkins;

      // 35% инвентаря идёт в Upgrade, 25% в Changer, 28% продаётся обратно на баланс
      const toUpgrade = Math.round(inventoryVal * 0.35);
      const toChanger = Math.round(inventoryVal * 0.25);
      const toSell = Math.round(inventoryVal * 0.28);
      const kept = Math.max(0, inventoryVal - toUpgrade - toChanger - toSell);

      upgradeTurnover += toUpgrade;
      changerTurnover += toChanger;

      const upgOut = rnd() < 0.42 ? Math.round((toUpgrade * (1 - upgEdge)) / 0.42) : 0;
      const chgOut = Math.round(toChanger * (1 - chgEdge));
      const sellPayout = Math.round(toSell * cfg.sellbackRate);
      sellbackRetainedRub += Math.max(0, toSell - sellPayout);

      bank += sellPayout;
      inventoryVal = kept + upgOut + chgOut;
    }

    const finalSkinOut = inventoryVal;
    if (finalSkinOut >= 100) {
      catalogWithdrawRequestedRub += finalSkinOut;
      // Казначейский щит держит выводы > 3x от депозита на ручной проверке
      const cap = dep * 3;
      const autoApproved = Math.min(finalSkinOut, cap);
      const held = Math.max(0, finalSkinOut - autoApproved);
      shieldHeldRub += held;

      const rarity: Rarity =
        autoApproved >= 3500 ? 'Extraordinary' : autoApproved >= 1200 ? 'Covert' : 'Classified';
      const quote = estimateWholesaleSkinQuote({
        name: 'Cohort Withdraw Skin',
        price: autoApproved,
        rarity,
      });
      wholesaleBotPaidRub += quote.wholesaleCostRub;
    }
  }

  const totalTurnoverRub =
    caseTurnover + battleTurnover + upgradeTurnover + changerTurnover + fastGamesTurnover;
  const paymentGatewayFeeRub = Math.round(grossDepositsRub * 0.032);
  const wholesaleArbitrageSavedRub = Math.max(
    0,
    catalogWithdrawRequestedRub - shieldHeldRub - wholesaleBotPaidRub,
  );
  const netOwnerCashProfitRub =
    grossDepositsRub - paymentGatewayFeeRub - wholesaleBotPaidRub;

  return {
    players,
    grossDepositsRub,
    promoBonusIssuedRub,
    totalTurnoverRub,
    wagerVelocity: grossDepositsRub > 0 ? Math.round((totalTurnoverRub / grossDepositsRub) * 100) / 100 : 0,
    modes: [
      {
        mode: 'Кейсы CS2',
        turnoverRub: caseTurnover,
        houseEdgePct: Math.round(caseEdge * 1000) / 10,
        ownerGainRub: Math.round(caseTurnover * caseEdge),
      },
      {
        mode: 'Кейс-Баттлы + Боты',
        turnoverRub: battleTurnover,
        houseEdgePct: Math.round(caseEdge * 1000) / 10,
        ownerGainRub: Math.round(battleTurnover * caseEdge),
      },
      {
        mode: 'Апгрейд скинов',
        turnoverRub: upgradeTurnover,
        houseEdgePct: Math.round(upgEdge * 1000) / 10,
        ownerGainRub: Math.round(upgradeTurnover * upgEdge),
      },
      {
        mode: 'Обменник (0% риска)',
        turnoverRub: changerTurnover,
        houseEdgePct: Math.round(chgEdge * 1000) / 10,
        ownerGainRub: Math.round(changerTurnover * chgEdge),
      },
      {
        mode: 'Быстрые игры (Краш/Мины/Плинко)',
        turnoverRub: fastGamesTurnover,
        houseEdgePct: Math.round(fastEdge * 1000) / 10,
        ownerGainRub: Math.round(fastGamesTurnover * fastEdge),
      },
    ],
    sellbackRetainedRub,
    catalogWithdrawRequestedRub,
    shieldHeldRub,
    wholesaleBotPaidRub,
    wholesaleArbitrageSavedRub,
    paymentGatewayFeeRub,
    netOwnerCashProfitRub,
    netOwnerRoiPct:
      grossDepositsRub > 0 ? Math.round((netOwnerCashProfitRub / grossDepositsRub) * 1000) / 10 : 0,
  };
}
