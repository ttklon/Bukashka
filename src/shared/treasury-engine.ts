/**
 * Автоматическая Казна, Пресеты Доходности и Щит Выплат Владельца (Owner Treasury Engine).
 *
 * Объединяет три реальных контура заработка коммерческих площадок CS2
 * (Key-Drop, Skin.Club, Clash.GG, CSGORoll, G4Skins):
 *
 * 1. Игровая маржа режимов (`1 − targetRtp` на кейсах и баттлах, комиссия апгрейда,
 *    контрактов, обменника скинов и быстрых игр).
 * 2. Цикл выкупа и повторных прокрутов (`sellbackRate` 88–90 % при перепродаже ~80 % дропов
 *    умножает оборот депозита в 2,8–3,4 раза и удерживает на балансе 13,5–22 % оборота).
 * 3. Оптовый спред закупа скинов при выводе (`marketWholesaleDiscount` ~22 %: предмет с
 *    каталожной оценкой Steam 1 000 ₽ закупается ботом на оптовом маркете CSFloat / Market
 *    в среднем за ~780 ₽).
 *
 * Плюс автоматический Щит Выплат (`evaluateWithdrawalShield`):
 * ни один бездепозитный бонус-хантер и ни один аномальный хайролл выше кассового
 * лимита экспозиции не уходит автоматически через Steam-бота без одобрения владельца.
 */

import type { EconomyConfig } from './economy-config.ts';
import type { HoldReason } from './types.ts';

export type YieldPresetId = 'streamer' | 'balanced' | 'high_yield' | 'cis_pro';

export interface YieldPreset {
  id: YieldPresetId;
  title: string;
  subtitle: string;
  patch: Partial<EconomyConfig>;
}

export const YIELD_PRESETS: Record<YieldPresetId, YieldPreset> = {
  streamer: {
    id: 'streamer',
    title: 'Трафик и Стримеры',
    subtitle: 'Щедрый дроп 94% RTP для медийных интеграций и высокого LTV',
    patch: {
      casePriceMode: 'target-rtp',
      targetRtp: 0.94,
      sellbackRate: 0.9,
      upgradeEdge: 0.05,
      changerEdge: 0.08,
      minesEdge: 0.05,
      plinkoEdge: 0.05,
      diceEdge: 0.05,
      crashEdge: 0.05,
      wheelEdge: 0.05,
      contractBandLow: 0.6,
      contractBandHigh: 1.2,
      bonusBudgetCapPct: 0.04,
      flashSaleEnabled: true,
    },
  },
  balanced: {
    id: 'balanced',
    title: 'Золотой Стандарт CS2',
    subtitle: 'Эталон Key-Drop / Clash.GG: 91% RTP кейсов + плотная денежная маржа ~35%',
    patch: {
      casePriceMode: 'target-rtp',
      targetRtp: 0.91,
      sellbackRate: 0.89,
      upgradeEdge: 0.06,
      changerEdge: 0.09,
      minesEdge: 0.06,
      plinkoEdge: 0.06,
      diceEdge: 0.06,
      crashEdge: 0.06,
      wheelEdge: 0.06,
      contractBandLow: 0.58,
      contractBandHigh: 1.18,
      bonusBudgetCapPct: 0.035,
      flashSaleEnabled: true,
    },
  },
  high_yield: {
    id: 'high_yield',
    title: 'Максимум Прибыли',
    subtitle: 'Высокомаржинальный режим 88% RTP для пиковой окупаемости платного трафика',
    patch: {
      casePriceMode: 'target-rtp',
      targetRtp: 0.88,
      sellbackRate: 0.88,
      upgradeEdge: 0.07,
      changerEdge: 0.1,
      minesEdge: 0.07,
      plinkoEdge: 0.07,
      diceEdge: 0.07,
      crashEdge: 0.07,
      wheelEdge: 0.07,
      contractBandLow: 0.55,
      contractBandHigh: 1.15,
      bonusBudgetCapPct: 0.03,
      flashSaleEnabled: true,
    },
  },
  cis_pro: {
    id: 'cis_pro',
    title: 'Коммерческий Топ 85%',
    subtitle: 'Формула Skin.Club / GGDrop / MyCSGO: 85% RTP + купоны к депозиту (~64% чистой маржи)',
    patch: {
      casePriceMode: 'target-rtp',
      targetRtp: 0.85,
      sellbackRate: 0.88,
      upgradeEdge: 0.08,
      changerEdge: 0.1,
      minesEdge: 0.07,
      plinkoEdge: 0.07,
      diceEdge: 0.07,
      crashEdge: 0.07,
      wheelEdge: 0.07,
      contractBandLow: 0.55,
      contractBandHigh: 1.15,
      bonusBudgetCapPct: 0.03,
      flashSaleEnabled: true,
    },
  },
};

export interface CashflowSimulationInput {
  monthlyDepositsRub: number;
  targetRtp: number;
  sellbackRate: number;
  /** Доля выпавших предметов, которую игроки продают на баланс или сжигают в апгрейде/чейнджере (0..0.95). */
  recycleShare?: number;
  /** Скидка оптового закупа скинов трейд-ботом относительно каталожной цены Steam (0..0.40). */
  marketWholesaleDiscount?: number;
  /** Потолок бонусного бюджета от оборота ставок. */
  bonusBudgetCapPct?: number;
  /** Эквайринг платёжных систем (карты/СБП/крипта). */
  paymentFeePct?: number;
}

export interface CashflowSimulationResult {
  monthlyDepositsRub: number;
  expectedSpinTurnoverRub: number;
  wagerMultiplier: number;
  nominalWithdrawCatalogRub: number;
  wholesaleSkinCostRub: number;
  wholesaleSavedRub: number;
  paymentGatewayFeeRub: number;
  bonusSpendCapRub: number;
  netOwnerCashProfitRub: number;
  netOwnerCashMarginPct: number;
  guaranteedPositive: boolean;
}

export function simulateOwnerCashflow(input: CashflowSimulationInput): CashflowSimulationResult {
  const deposits = Math.max(0, Math.round(Number(input.monthlyDepositsRub) || 0));
  const rtp = Math.min(0.98, Math.max(0.75, Number(input.targetRtp) || 0.94));
  const sellback = Math.min(0.98, Math.max(0.6, Number(input.sellbackRate) || 0.9));
  const recycleShare = Math.min(0.92, Math.max(0.3, Number(input.recycleShare ?? 0.8)));
  const wholesaleDiscount = Math.min(0.4, Math.max(0, Number(input.marketWholesaleDiscount ?? 0.22)));
  const bonusCap = Math.min(0.12, Math.max(0, Number(input.bonusBudgetCapPct ?? 0.04)));
  const paymentFeePct = Math.min(0.12, Math.max(0, Number(input.paymentFeePct ?? 0.035)));

  // На каждый 1 ₽ ставки обратно в баланс возвращается `rtp * recycleShare * sellback`.
  const returnToBalancePerSpin = Math.min(0.92, rtp * recycleShare * sellback);
  // С учётом бонусной добавки игроки прокручивают депозит `1 / (1 - returnToBalancePerSpin)` раз.
  const wagerMultiplier = Math.round((1 / Math.max(0.08, 1 - returnToBalancePerSpin)) * 100) / 100;
  const expectedSpinTurnoverRub = Math.round(deposits * wagerMultiplier);

  // Доля ставок, которая остаётся на руках у игроков в виде нераспроданных скинов к выводу:
  const keptSkinRatePerSpin = rtp * (1 - recycleShare);
  // Бонусы дают дополнительный игровой ресурс внутри лимита bonusCap от оборота:
  const bonusSpendCapRub = Math.round(expectedSpinTurnoverRub * Math.min(bonusCap, 0.025));
  const nominalWithdrawCatalogRub = Math.round(
    expectedSpinTurnoverRub * keptSkinRatePerSpin + bonusSpendCapRub * rtp * (1 - recycleShare),
  );

  // Реальная рублёвая себестоимость закупа этих скинов на оптовом маркете:
  const wholesaleSkinCostRub = Math.round(nominalWithdrawCatalogRub * (1 - wholesaleDiscount));
  const wholesaleSavedRub = Math.max(0, nominalWithdrawCatalogRub - wholesaleSkinCostRub);
  const paymentGatewayFeeRub = Math.round(deposits * paymentFeePct);

  const netOwnerCashProfitRub = deposits - wholesaleSkinCostRub - paymentGatewayFeeRub;
  const netOwnerCashMarginPct =
    deposits > 0 ? Math.round((netOwnerCashProfitRub / deposits) * 1000) / 10 : 0;

  return {
    monthlyDepositsRub: deposits,
    expectedSpinTurnoverRub,
    wagerMultiplier,
    nominalWithdrawCatalogRub,
    wholesaleSkinCostRub,
    wholesaleSavedRub,
    paymentGatewayFeeRub,
    bonusSpendCapRub,
    netOwnerCashProfitRub,
    netOwnerCashMarginPct,
    guaranteedPositive: deposits === 0 ? true : netOwnerCashProfitRub > 0,
  };
}

export interface WithdrawalShieldInput {
  requestValue: number;
  depositedTotal: number;
  wageredTotal: number;
  withdrawnDone: number;
  bonusReceived: number;
  netHouseCashPool: number;
  /** Множитель максимального авто-вывода без ручного ревью относительно депозита игрока (по умолчанию ×3). */
  maxAutoPayoutMultiple?: number;
  /** Доля свободного денежного пула казны на одну авто-заявку (по мотивам Kelly/Pool Cap, по умолчанию 15%). */
  poolExposureCapPct?: number;
}

export interface WithdrawalShieldDecision {
  autoHold: boolean;
  code: 'ok' | 'no_real_deposit' | 'wager_incomplete' | 'extraction_cap' | 'pool_exposure_cap';
  holdReason: HoldReason | null;
  note: string | null;
}

export function evaluateWithdrawalShield(input: WithdrawalShieldInput): WithdrawalShieldDecision {
  const reqVal = Math.max(0, Math.round(Number(input.requestValue) || 0));
  const dep = Math.max(0, Math.round(Number(input.depositedTotal) || 0));
  const wagered = Math.max(0, Math.round(Number(input.wageredTotal) || 0));
  const done = Math.max(0, Math.round(Number(input.withdrawnDone) || 0));
  const bonus = Math.max(0, Math.round(Number(input.bonusReceived) || 0));
  const pool = Math.round(Number(input.netHouseCashPool) || 0);
  const maxMult = Math.max(1.5, Number(input.maxAutoPayoutMultiple ?? 3));
  const poolCapPct = Math.min(0.5, Math.max(0.05, Number(input.poolExposureCapPct ?? 0.15)));

  if (dep <= 0) {
    return {
      autoHold: true,
      code: 'no_real_deposit',
      holdReason: 'fraud_check',
      note: 'Щит казны: профиль без реального депозита — авто-отправка скина заблокирована до проверки',
    };
  }

  const requiredWager = dep + Math.round(bonus * 1.5);
  if (wagered < requiredWager) {
    return {
      autoHold: true,
      code: 'wager_incomplete',
      holdReason: 'payment_check',
      note: `Щит казны: оборот ${wagered} ниже порога открутки ${requiredWager} (депозит + 1.5× бонусов)`,
    };
  }

  const ceilingByDeposit = Math.max(1_500, Math.round(dep * maxMult));
  if (done + reqVal > ceilingByDeposit) {
    return {
      autoHold: true,
      code: 'extraction_cap',
      holdReason: 'manual_review',
      note: `Щит казны: сумма выводов ${done + reqVal} превышает авто-лимит ×${maxMult} от депозитов (${ceilingByDeposit})`,
    };
  }

  const poolSingleCap = Math.max(5_000, Math.round(Math.max(0, pool) * poolCapPct));
  if (reqVal > poolSingleCap) {
    return {
      autoHold: true,
      code: 'pool_exposure_cap',
      holdReason: 'manual_review',
      note: `Щит казны: заявка ${reqVal} выше лимита одной выплаты ${poolSingleCap} (15% свободной кассы)`,
    };
  }

  return {
    autoHold: false,
    code: 'ok',
    holdReason: null,
    note: null,
  };
}
