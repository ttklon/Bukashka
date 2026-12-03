/**
 * Автоматический диспетчер P2P-выводов скинов CS2 с 6-контурной защитой кассы владельца (`P45`).
 *
 * Архитектурно опирается на открытые реализации P2P-маршрутизации и флот-менеджмента CS2:
 * - `Santerxyz/SSIM` (`SPDX: Apache-2.0`) — диспетчеризация очереди трейд-офферов с фильтрацией лимитов и холдов;
 * - `csfloat/extension` (`SPDX: MIT`) — P2P-исполнение ордеров напрямую через продавцов с низким спредом.
 *
 * Логика:
 * 1. Низкорисковые выводы реальных депозиторов (`price <= maxAutoPriceRub`, `riskScore <= maxRiskScore`,
 *    замок платёжеспособности `<= 80%` живых депозитов пройден, есть ликвидный `Instant P2P` маршрут с экономией `>= 15%`)
 *    автоматически переводятся в `sent` за секунды без ручной рутины оператора, сразу фиксируя арбитражную прибыль владельца!
 * 2. Бездепозитные хантеры или попытки превысить потолок платёжеспособности уходят в `shield_hold`.
 * 3. Дорогие ножи/перчатки выше `maxAutoPriceRub` остаются в `manual_queue` на подтверждение владельцем в 1 клик.
 */

export interface AutoWithdrawConfig {
  enabled: boolean;
  maxAutoPriceRub: number;
  maxRiskScore: number;
  minWholesaleDiscountPct: number;
  maxPlayerCashoutRatio: number;
}

export const DEFAULT_AUTO_WITHDRAW_CONFIG: AutoWithdrawConfig = {
  enabled: true,
  maxAutoPriceRub: 1_500,
  maxRiskScore: 24,
  minWholesaleDiscountPct: 14,
  maxPlayerCashoutRatio: 2.2,
};

export function normalizeAutoWithdrawConfig(raw: unknown): AutoWithdrawConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<AutoWithdrawConfig>;
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_AUTO_WITHDRAW_CONFIG.enabled,
    maxAutoPriceRub: Math.min(
      15_000,
      Math.max(100, Math.round(Number(src.maxAutoPriceRub) || DEFAULT_AUTO_WITHDRAW_CONFIG.maxAutoPriceRub)),
    ),
    maxRiskScore: Math.min(
      60,
      Math.max(5, Math.round(Number(src.maxRiskScore) || DEFAULT_AUTO_WITHDRAW_CONFIG.maxRiskScore)),
    ),
    minWholesaleDiscountPct: Math.min(
      35,
      Math.max(5, Math.round(Number(src.minWholesaleDiscountPct) || DEFAULT_AUTO_WITHDRAW_CONFIG.minWholesaleDiscountPct)),
    ),
    maxPlayerCashoutRatio: Math.min(
      5,
      Math.max(0.8, Number(src.maxPlayerCashoutRatio) || DEFAULT_AUTO_WITHDRAW_CONFIG.maxPlayerCashoutRatio),
    ),
  };
}

export interface AutoWithdrawEvaluation {
  decision: 'auto_send' | 'manual_queue' | 'shield_hold';
  reason: string;
  provider: string;
  wholesaleRub: number;
  ownerArbitrageProfitRub: number;
  savedPct: number;
  estimatedSeconds: number;
}

export function evaluateAutoWithdrawDispatch(input: {
  config: AutoWithdrawConfig;
  isTestAccount: boolean;
  depositedTotalRub: number;
  alreadyWithdrawnCatalogRub: number;
  requestCatalogRub: number;
  riskScore: number;
  shieldAllowed: boolean;
  shieldReason?: string;
  solvencyAllowed: boolean;
  bestVenue: {
    providerTitle: string;
    wholesaleAskRub: number;
    savedPct: number;
    instantDelivery: boolean;
  };
}): AutoWithdrawEvaluation {
  const catalogRub = Math.max(1, Math.round(input.requestCatalogRub));
  const wholesaleRub = Math.max(1, Math.round(input.bestVenue.wholesaleAskRub));
  const ownerArbitrageProfitRub = Math.max(0, catalogRub - wholesaleRub);
  const savedPct = Math.round(input.bestVenue.savedPct * 10) / 10;

  // Контур 1: Казначейский щит и Глобальный замок платёжеспособности 80%
  if (!input.shieldAllowed || !input.solvencyAllowed) {
    return {
      decision: 'shield_hold',
      reason: input.shieldReason || 'Сработал замок платёжеспособности 80% пула',
      provider: input.bestVenue.providerTitle,
      wholesaleRub,
      ownerArbitrageProfitRub,
      savedPct,
      estimatedSeconds: 0,
    };
  }

  // Контур 2: Смоук/тестовые аккаунты и выключенный тумблер авто-выдачи не отправляют авто-ордера
  if (!input.config.enabled || input.isTestAccount) {
    return {
      decision: 'manual_queue',
      reason: !input.config.enabled ? 'Авто-выдача выключена владельцем' : 'Сервисный тестовый профиль',
      provider: input.bestVenue.providerTitle,
      wholesaleRub,
      ownerArbitrageProfitRub,
      savedPct,
      estimatedSeconds: 0,
    };
  }

  // Контур 3: Только игроки с живыми подтверждёнными пополнениями
  if (input.depositedTotalRub <= 0) {
    return {
      decision: 'shield_hold',
      reason: 'Аккаунт без подтверждённого пополнения',
      provider: input.bestVenue.providerTitle,
      wholesaleRub,
      ownerArbitrageProfitRub,
      savedPct,
      estimatedSeconds: 0,
    };
  }

  // Контур 4: Персональный коэффициент выплат игрока (защита от вывода крупного заноса с минимального депозита без проверки)
  const cumulativeCatalogOut = input.alreadyWithdrawnCatalogRub + catalogRub;
  if (cumulativeCatalogOut > input.depositedTotalRub * input.config.maxPlayerCashoutRatio) {
    return {
      decision: 'manual_queue',
      reason: `Вывод превышает ×${input.config.maxPlayerCashoutRatio} от депозитов игрока — проверка владельцем`,
      provider: input.bestVenue.providerTitle,
      wholesaleRub,
      ownerArbitrageProfitRub,
      savedPct,
      estimatedSeconds: 0,
    };
  }

  // Контур 5: Лимит чека и антифрод-риска для автомата
  if (catalogRub > input.config.maxAutoPriceRub) {
    return {
      decision: 'manual_queue',
      reason: `Предмет дороже авто-лимита ${input.config.maxAutoPriceRub} ₽`,
      provider: input.bestVenue.providerTitle,
      wholesaleRub,
      ownerArbitrageProfitRub,
      savedPct,
      estimatedSeconds: 0,
    };
  }
  if (input.riskScore > input.config.maxRiskScore) {
    return {
      decision: 'manual_queue',
      reason: `Риск-скор ${input.riskScore} выше порога ${input.config.maxRiskScore}`,
      provider: input.bestVenue.providerTitle,
      wholesaleRub,
      ownerArbitrageProfitRub,
      savedPct,
      estimatedSeconds: 0,
    };
  }

  // Контур 6: Наличие выгодного P2P-предложения со спредом владельца
  if (!input.bestVenue.instantDelivery || savedPct < input.config.minWholesaleDiscountPct) {
    return {
      decision: 'manual_queue',
      reason: `Ожидание более выгодного P2P-аска (текущий дисконт ${savedPct}%)`,
      provider: input.bestVenue.providerTitle,
      wholesaleRub,
      ownerArbitrageProfitRub,
      savedPct,
      estimatedSeconds: 0,
    };
  }

  return {
    decision: 'auto_send',
    reason: `Авто-отправка P2P (${input.bestVenue.providerTitle}): закуп ${wholesaleRub} ₽, экономия владельца +${ownerArbitrageProfitRub} ₽ (${savedPct}%)`,
    provider: input.bestVenue.providerTitle,
    wholesaleRub,
    ownerArbitrageProfitRub,
    savedPct,
    estimatedSeconds: 45,
  };
}

/**
 * P46-10: Динамическая подстройка `maxAutoPriceRub` от ликвидности пула.
 *
 * В часы пиковой ликвидности (большой запас платёжеспособности, много
 * активных выводов) авто-выдача расширяется — больше предметов уходит в
 * `auto_send` без ручного подтверждения. В тихие часы лимит сужается,
 * чтобы не drained кассу при малом потоке пополнений.
 *
 * Ликвидность = solvencyMarginPct (запас платёжеспособности %) ×
 * ln(1 + pendingWithdrawals) (глубина очереди, логарифм сглаживает пики).
 */
export interface PoolLiquidityInput {
  /** Запас платёжеспособности в % (150% = 1.5). */
  solvencyMarginPct: number;
  /** Активные (pending/hold) заявки на вывод. */
  pendingWithdrawals: number;
  /** Реальные депозиты за период ₽. */
  realDepositsRub: number;
  /** Чистый кассовый пул ₽. */
  netCashPoolRub: number;
}

export interface DynamicPriceCeiling {
  /** Динамический потолок цены ₽ для авто-отправки. */
  dynamicMaxAutoPriceRub: number;
  /** Базовый потолок из конфига. */
  baseMaxAutoPriceRub: number;
  /** Коэффициент расширения (1.0 = базовый, >1 = расширен, <1 = сужен). */
  multiplier: number;
  /** Источник решения. */
  reason: string;
}

export function dynamicAutoPriceCeiling(
  config: AutoWithdrawConfig,
  pool: PoolLiquidityInput,
): DynamicPriceCeiling {
  const base = config.maxAutoPriceRub;
  // Ликвидность: запас платёжеспособности × логарифм глубины очереди
  const solvency = Math.max(0, pool.solvencyMarginPct);
  const queueDepth = Math.log(1 + Math.max(0, pool.pendingWithdrawals));
  const liquidity = solvency * (1 + queueDepth * 0.15);

  // Денежный коридор: не расширяем выше 40% чистого кассового пула
  const cashCeiling = pool.netCashPoolRub > 0 ? pool.netCashPoolRub * 0.4 : base;

  let multiplier: number;
  let reason: string;
  if (liquidity >= 1.5) {
    multiplier = 1.5;
    reason = `Высокая ликвидность (solvency ${Math.round(solvency * 100)}%, очередь ${pool.pendingWithdrawals}) → ×1.5`;
  } else if (liquidity >= 1.2) {
    multiplier = 1.2;
    reason = `Нормальная ликвидность (solvency ${Math.round(solvency * 100)}%) → ×1.2`;
  } else if (liquidity >= 0.9) {
    multiplier = 1.0;
    reason = `Базовая ликвидность (solvency ${Math.round(solvency * 100)}%) → ×1.0`;
  } else if (liquidity >= 0.6) {
    multiplier = 0.7;
    reason = `Пониженная ликвидность (solvency ${Math.round(solvency * 100)}%) → ×0.7`;
  } else {
    multiplier = 0.5;
    reason = `Низкая ликвидность (solvency ${Math.round(solvency * 100)}%) → ×0.5`;
  }

  const dynamic = Math.min(
    Math.round(base * multiplier),
    Math.round(cashCeiling),
    15_000, // абсолютный потолок
  );
  const finalCeiling = Math.max(100, dynamic);

  return {
    dynamicMaxAutoPriceRub: finalCeiling,
    baseMaxAutoPriceRub: base,
    multiplier: Math.round((finalCeiling / base) * 100) / 100,
    reason,
  };
}

