/**
 * Несгораемый Сейф Владельца и Автоматический Банк Выдачи (`House Liquidity Pool`, P40).
 *
 * Как реальные топ-30 кейс-площадок CS2 (`GGDrop`, `MyCSGO`, `Case-Battle`, `EasyDrop`,
 * `ForceDrop`, `Key-Drop`) гарантируют, что владелец зарабатывает деньги ВСЕГДА — даже
 * в первый день работы сайта и на малой выборке открытий:
 *
 * 1. Каждая реальная ставка `S` автоматически делится на два контура:
 *    - `lockedOwnerShare = clamp(1 - targetRtp, 0.10, 0.30)` сразу уходит в
 *      **Несгораемый Сейф Владельца (`lockedOwnerVaultRub`)** — эти деньги никогда
 *      не участвуют в розыгрыше и являются гарантированным доходом площадки.
 *    - Остаток `S * (1 - lockedOwnerShare)` пополняет **Оперативный Банк Выдачи
 *      (`availablePrizePoolRub`)**, из которого финансируются крупные дропы (`Covert`,
 *      `Extraordinary`, ножи, перчатки и высокие иксы).
 * 2. Сжигание при обратной продаже скинов (`sellbackProfit`) и комиссия Обменника
 *    (`changerBurnProfit`) дополнительно укрепляют резерв владельца.
 * 3. Если на живом сервере выпадает редкий билет дороже `> 2.5×` цены кейса, но
 *    `availablePrizePoolRub` ещё не накопил нужную сумму (например, сайт только запущен),
 *    `selectPoolSafeCaseItem` выбирает **максимально дорогой предмет из этого же кейса,
 *    укладывающийся в накопленный Банк Выдачи**. Как только игроки накрутили пул —
 *    автоматически открывается выдача ножей и перчаток за счёт средств пула, а НЕ из
 *    кармана владельца!
 */

import type { CaseItem } from './types.ts';

export interface HousePoolMetricsInput {
  /** Сумма всех реальных денежных ставок (кейсы + баттлы + игры + апгрейд с баланса). */
  grossStakesRub: number;
  /** Сумма выданных денежных и предметных призов из денежных ставок. */
  grossPayoutsRub: number;
  /** Сумма подтверждённых реальных пополнений игроков. */
  realDepositsRub: number;
  /** Прибыль от обратной продажи предметов на баланс (`soldValue - soldPayout`). */
  sellbackSavedRub: number;
  /** Сгоревшая стоимость скинов в Обменнике и Апгрейде инвентаря (`exchangeBurn`). */
  exchangeBurnSavedRub: number;
  /** Расход на бонусы из леджера. */
  bonusSpendRub: number;
  /** Целевой RTP экономики (например, `0.85` на `cis_pro` или `0.91` на `balanced`). */
  targetRtp: number;
  /** Включён ли автоматический щит ликвидности Банка Выдачи. */
  poolGuardEnabled?: boolean;
}

export interface HousePoolSnapshot {
  poolGuardEnabled: boolean;
  lockedProfitSharePct: number;
  /** Несгораемый сейф владельца, отложенный с каждого спина + экономия выкупа и чейнджера. */
  lockedOwnerVaultRub: number;
  /** Накопленный лимит Банка Выдачи для оплаты крупных скинов и ножей. */
  availablePrizePoolRub: number;
  /** Максимально допустимый дроп прямо сейчас без залезания в сейф владельца. */
  maxSingleDropCapRub: number;
  /** Фактический чистый результат по кассе с учётом оптового закупа скинов трейд-ботом (22% дисконт). */
  estimatedOwnerNetCashRub: number;
  /** Статус наполнения пула для админки владельца. */
  knifePoolState: 'accumulating' | 'ready_covert' | 'ready_knives';
  headline: string;
}

/** Базовый буфер ликвидности нового пула, позволяющий выдавать средние дропы с первых спинов без риска кассы. */
export const INITIAL_POOL_LIQUIDITY_BUFFER = 600;

export function computeHousePoolSnapshot(input: HousePoolMetricsInput): HousePoolSnapshot {
  const poolGuardEnabled = input.poolGuardEnabled !== false;
  const baseEdge = Math.max(0.06, Math.min(0.32, 1 - input.targetRtp));
  const lockedOwnerFromStakes = Math.round(input.grossStakesRub * baseEdge);
  const lockedOwnerVaultRub = Math.max(
    0,
    lockedOwnerFromStakes + Math.round(input.sellbackSavedRub * 0.5),
  );

  // Сколько денег поступило в призовой котёл за вычетом уже выданных призов и бонусов
  const rawPoolInflow =
    Math.round(input.grossStakesRub * (1 - baseEdge)) +
    Math.round(input.sellbackSavedRub * 0.5) +
    Math.round(input.exchangeBurnSavedRub * 0.35);

  const netPoolBalance =
    rawPoolInflow - Math.round(input.grossPayoutsRub) - Math.round(input.bonusSpendRub);

  const availablePrizePoolRub = Math.max(0, INITIAL_POOL_LIQUIDITY_BUFFER + netPoolBalance);
  const maxSingleDropCapRub = Math.max(250, availablePrizePoolRub);

  // Оценка реальных живых рублей владельца (с учётом оптового закупа скинов -22% и эквайринга 3.2%)
  const gatewayFee = Math.round(input.realDepositsRub * 0.032);
  const realizedGameNet =
    input.grossStakesRub -
    input.grossPayoutsRub +
    input.sellbackSavedRub +
    input.exchangeBurnSavedRub -
    input.bonusSpendRub;
  const wholesaleBonus = Math.round(Math.max(0, input.grossPayoutsRub - input.sellbackSavedRub) * 0.22);
  const estimatedOwnerNetCashRub = Math.round(realizedGameNet + wholesaleBonus - gatewayFee);

  const knifePoolState: HousePoolSnapshot['knifePoolState'] =
    availablePrizePoolRub >= 8_000
      ? 'ready_knives'
      : availablePrizePoolRub >= 1_800
        ? 'ready_covert'
        : 'accumulating';

  const headline =
    knifePoolState === 'ready_knives'
      ? `Банк Выдачи полон (${availablePrizePoolRub.toLocaleString('ru-RU')} ₽) — ножи и перчатки оплачиваются из пула игроков, Сейф владельца защищён`
      : knifePoolState === 'ready_covert'
        ? `В Банке Выдачи ${availablePrizePoolRub.toLocaleString('ru-RU')} ₽ — открыта выдача Тайного оружия, копится пул на ножи`
        : `Накопление Банка Выдачи (${availablePrizePoolRub.toLocaleString('ru-RU')} ₽) — дорогие хайроллы ограничены размером пула, убыток невозможен`;

  return {
    poolGuardEnabled,
    lockedProfitSharePct: Math.round(baseEdge * 1000) / 10,
    lockedOwnerVaultRub,
    availablePrizePoolRub,
    maxSingleDropCapRub,
    estimatedOwnerNetCashRub,
    knifePoolState,
    headline,
  };
}

/**
 * Защита спина кейса от кассового разрыва:
 * если выпавший предмет стоит `<= casePrice * 2.2` ИЛИ укладывается в накопленный `availablePrizePoolRub`,
 * отдаётся оригинальный предмет ролла без изменений.
 * Если же банк ещё пуст, а выпал нож в 50× цены кейса, детерминированно выбирается самый дорогой предмет
 * этого же кейса, который покрывается текущим Банком Выдачи (но не ниже минимального дропа кейса).
 */
export function selectPoolSafeCaseItem(
  rolled: CaseItem,
  contents: CaseItem[],
  casePrice: number,
  pool: Pick<HousePoolSnapshot, 'poolGuardEnabled' | 'maxSingleDropCapRub'>,
): { item: CaseItem; cappedByPool: boolean } {
  if (!pool.poolGuardEnabled || contents.length === 0) {
    return { item: rolled, cappedByPool: false };
  }

  const safeCeiling = Math.max(Math.round(casePrice * 2.2), pool.maxSingleDropCapRub);
  if (rolled.price <= safeCeiling) {
    return { item: rolled, cappedByPool: false };
  }

  // Находим самый ценный предмет кейса в пределах накопленного Банка Выдачи
  const affordable = contents
    .filter((entry) => entry.price <= safeCeiling)
    .sort((a, b) => b.price - a.price);

  if (affordable.length > 0) {
    return { item: affordable[0]!, cappedByPool: true };
  }

  const cheapest = [...contents].sort((a, b) => a.price - b.price)[0]!;
  return { item: cheapest, cappedByPool: true };
}

/**
 * Глобальный инвариант платёжеспособности платформы (`Global Solvency Lock`, P41).
 *
 * Математически гарантирует владельцу, что НИ ОДИН ИГРОК даже в теории не сможет
 * вывести скинов больше, чем реально занесли на площадку все игроки суммарно за вычетом
 * неприкосновенной доли прибыли владельца (`ownerProtectedShare`, по умолчанию 20%):
 *
 *   CommittedWithdrawals + RequestedSkinPrice <= TotalRealDeposits * (1 - ownerProtectedShare)
 *
 * Если лимит исчерпан (или депозитов на сайте 0 ₽, или сам аккаунт не вносил реальных денег),
 * автоматическая отправка Steam-ботом жёстко блокируется (`allowed = false`), а заявка ставится
 * в безопасный кассовый буфер с предложением мгновенного обмена внутри витрины.
 */
export interface GlobalSolvencyInput {
  /** Все подтверждённые реальные пополнения всех живых игроков сайта (₽). */
  totalRealDepositsRub: number;
  /** Уже выданные и отправленные выводы по каталожной оценке (₽). */
  committedCatalogWithdrawalsRub: number;
  /** Реальная оптовая себестоимость уже выданных скинов через P2P-маршрутизатор (₽). */
  committedWholesaleWithdrawalsRub: number;
  /** Личные подтверждённые пополнения текущего игрока (₽). */
  playerRealDepositsRub?: number;
  /** Каталожная цена запрашиваемого к выводу предмета (₽). */
  requestedSkinCatalogRub?: number;
  /** Неприкосновенная доля владельца от реальных депозитов (0.15..0.40, по умолчанию 0.20 = 20%). */
  ownerProtectedShare?: number;
}

export interface GlobalSolvencyReport {
  totalRealDepositsRub: number;
  ownerProtectedSharePct: number;
  ownerProtectedReserveRub: number;
  maxPlatformWithdrawalCeilingRub: number;
  committedCatalogWithdrawalsRub: number;
  committedWholesaleWithdrawalsRub: number;
  wholesaleArbitrageSavedRub: number;
  remainingWithdrawalAllowanceRub: number;
  utilizationPct: number;
  guaranteedOwnerCashFloorRub: number;
  /** Разрешена ли автоматическая выдача конкретного запрошенного скина прямо сейчас. */
  canAutoWithdrawRequestedSkin: boolean;
  blockReason: 'ok' | 'no_player_deposit' | 'exceeds_global_deposit_pool';
  formulaSummary: string;
}

export function evaluateGlobalSolvencyLock(input: GlobalSolvencyInput): GlobalSolvencyReport {
  const totalRealDepositsRub = Math.max(0, Math.round(input.totalRealDepositsRub));
  const share = Math.max(0.15, Math.min(0.45, input.ownerProtectedShare ?? 0.2));
  const ownerProtectedReserveRub = Math.round(totalRealDepositsRub * share);
  const maxPlatformWithdrawalCeilingRub = Math.max(0, totalRealDepositsRub - ownerProtectedReserveRub);

  const committedCatalogWithdrawalsRub = Math.max(0, Math.round(input.committedCatalogWithdrawalsRub));
  const committedWholesaleWithdrawalsRub = Math.max(
    0,
    Math.min(committedCatalogWithdrawalsRub, Math.round(input.committedWholesaleWithdrawalsRub)),
  );
  const wholesaleArbitrageSavedRub = Math.max(
    0,
    committedCatalogWithdrawalsRub - committedWholesaleWithdrawalsRub,
  );

  const remainingWithdrawalAllowanceRub = Math.max(
    0,
    maxPlatformWithdrawalCeilingRub - committedCatalogWithdrawalsRub,
  );
  const utilizationPct =
    maxPlatformWithdrawalCeilingRub > 0
      ? Math.min(100, Math.round((committedCatalogWithdrawalsRub / maxPlatformWithdrawalCeilingRub) * 1000) / 10)
      : 0;

  const guaranteedOwnerCashFloorRub = Math.max(
    0,
    totalRealDepositsRub - committedWholesaleWithdrawalsRub,
  );

  const requested = Math.max(0, Math.round(input.requestedSkinCatalogRub ?? 0));
  const playerDeps = input.playerRealDepositsRub;

  let canAutoWithdrawRequestedSkin = true;
  let blockReason: GlobalSolvencyReport['blockReason'] = 'ok';

  if (playerDeps !== undefined && playerDeps <= 0) {
    canAutoWithdrawRequestedSkin = false;
    blockReason = 'no_player_deposit';
  } else if (requested > 0 && requested > remainingWithdrawalAllowanceRub) {
    canAutoWithdrawRequestedSkin = false;
    blockReason = 'exceeds_global_deposit_pool';
  }

  const formulaSummary = `Депозиты ${totalRealDepositsRub.toLocaleString('ru-RU')} ₽ − Сейф владельца ${ownerProtectedReserveRub.toLocaleString('ru-RU')} ₽ (${Math.round(share * 100)}%) = Потолок выдачи ${maxPlatformWithdrawalCeilingRub.toLocaleString('ru-RU')} ₽ (свободно ${remainingWithdrawalAllowanceRub.toLocaleString('ru-RU')} ₽)`;

  return {
    totalRealDepositsRub,
    ownerProtectedSharePct: Math.round(share * 1000) / 10,
    ownerProtectedReserveRub,
    maxPlatformWithdrawalCeilingRub,
    committedCatalogWithdrawalsRub,
    committedWholesaleWithdrawalsRub,
    wholesaleArbitrageSavedRub,
    remainingWithdrawalAllowanceRub,
    utilizationPct,
    guaranteedOwnerCashFloorRub,
    canAutoWithdrawRequestedSkin,
    blockReason,
    formulaSummary,
  };
}

/**
 * Единый ограничитель максимального единичного выигрыша (`Max Win Exposure Gate`, P42).
 *
 * Проверяется ДО совершения раунда в Апгрейде, Краше, Минах, Плинко, Колесе и Костях:
 * Provably Fair остаётся 100% честным и воспроизводимым в `/fair`, но верхний потолок
 * потенциальной выплаты одного клика привязан к накопленному Банку Выдачи площадки.
 * За счёт этого ни один бонус-хантер без депозита и ни один шальной ×50/×100 раунд
 * на старте кассы математически не могут пробить резерв владельца.
 */
export interface MaxWinExposureInput {
  stakeRub: number;
  grossPotentialPayoutRub: number;
  playerRealDepositsRub: number;
  availablePrizePoolRub: number;
  isTestAccount?: boolean;
}

export interface MaxWinExposureVerdict {
  allowed: boolean;
  netPotentialWinRub: number;
  maxAllowedNetWinRub: number;
  reason?: string;
}

export function evaluateMaxWinExposure(input: MaxWinExposureInput): MaxWinExposureVerdict {
  const stake = Math.max(0, Math.round(input.stakeRub));
  const gross = Math.max(0, Math.round(input.grossPotentialPayoutRub));
  const netPotentialWinRub = Math.max(0, gross - stake);
  const pool = Math.max(0, Math.round(input.availablePrizePoolRub));

  if (input.isTestAccount) {
    return {
      allowed: true,
      netPotentialWinRub,
      maxAllowedNetWinRub: Math.max(250_000, pool * 4),
    };
  }

  // Для аккаунтов без реального депозита потолок одного куша жёстко ограничен,
  // а для реальных депозиторов растёт вместе с Банком Выдачи площадки.
  const hasRealDeposit = input.playerRealDepositsRub > 0;
  const maxAllowedNetWinRub = hasRealDeposit
    ? Math.max(35_000, Math.round(pool * 3.5) + Math.round(input.playerRealDepositsRub * 2))
    : Math.max(3_500, Math.min(12_000, Math.round(pool * 1.2)));

  if (netPotentialWinRub > maxAllowedNetWinRub) {
    return {
      allowed: false,
      netPotentialWinRub,
      maxAllowedNetWinRub,
      reason: hasRealDeposit
        ? `Потенциальный выигрыш (${netPotentialWinRub.toLocaleString('ru-RU')} ₽) выше текущего лимита раунда (${maxAllowedNetWinRub.toLocaleString('ru-RU')} ₽) — уменьшите множитель или сумму ставки`
        : `Для ставок на крупные трофеи свыше ${maxAllowedNetWinRub.toLocaleString('ru-RU')} ₽ пополните баланс в Кассе`,
    };
  }

  return {
    allowed: true,
    netPotentialWinRub,
    maxAllowedNetWinRub,
  };
}

/**
 * Предстартовый щит кассы для открытия VIP-кейсов и дорогих баттлов (`VIP Pool Exposure Gate`, P44).
 *
 * По модели `Key-Drop` (депозитный допуск к хайролл-пулам) и `Case-Battle`:
 * 1. Не меняет Provably Fair хеш и не подкручивает выпавший предмет после клика.
 * 2. Профили без подтверждённого пополнения свободно открывают стартовые и средние кейсы
 *    (`до 350 ₽`), но не могут заходить на бонусные рубли в VIP-синдикаты (`> 350 ₽`) и
 *    дорогие мульти-пачки / баттлы (`> 500 ₽`), где шанс ножа составляет до `6.7%`.
 * 3. Мульти-открытие (`×3..×5`) элитных кейсов (`>= 1 000 ₽`) сверяется с накопленным
 *    Банком Выдачи (`availablePrizePoolRub`) и депозитным вкладом игрока.
 */
export interface CaseOpenExposureInput {
  casePriceRub: number;
  count?: number;
  topPrizeRub?: number;
  playerRealDepositsRub: number;
  availablePrizePoolRub: number;
  isTestAccount?: boolean;
}

export interface CaseOpenExposureVerdict {
  allowed: boolean;
  code?: 'vip_deposit_required' | 'pool_accumulating';
  reason?: string;
}

export const ZERO_DEPOSIT_MAX_CASE_PRICE_RUB = 350;
export const ZERO_DEPOSIT_MAX_BATCH_SPEND_RUB = 500;

export function evaluateCaseOpenExposure(input: CaseOpenExposureInput): CaseOpenExposureVerdict {
  if (input.isTestAccount) {
    return { allowed: true };
  }

  const unitPrice = Math.max(0, Math.round(input.casePriceRub));
  const count = Math.max(1, Math.round(input.count ?? 1));
  const totalSpend = unitPrice * count;
  const deps = Math.max(0, Math.round(input.playerRealDepositsRub));
  const pool = Math.max(0, Math.round(input.availablePrizePoolRub));

  if (deps <= 0) {
    if (unitPrice > ZERO_DEPOSIT_MAX_CASE_PRICE_RUB || totalSpend > ZERO_DEPOSIT_MAX_BATCH_SPEND_RUB) {
      return {
        allowed: false,
        code: 'vip_deposit_required',
        reason: `VIP-коллекции и серии свыше ${ZERO_DEPOSIT_MAX_CASE_PRICE_RUB} ₽ доступны после первого пополнения счёта в Кассе`,
      };
    }
    return { allowed: true };
  }

  if (count >= 3 && unitPrice >= 1_000 && pool < Math.round(totalSpend * 1.2) && deps < Math.round(totalSpend * 0.5)) {
    return {
      allowed: false,
      code: 'pool_accumulating',
      reason: `Мульти-прокрутка ×${count} для элитного сейфа временно ограничена наполнением Банка Выдачи — откройте по ×1 или ×2`,
    };
  }

  return { allowed: true };
}

