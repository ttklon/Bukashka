/**
 * Настройки экономики, которые владелец меняет без пересборки и без правок кода.
 *
 * Принцип прежний: никаких скрытых коэффициентов. Всё, что здесь задаётся, влияет
 * на публичные цены и шансы, показывается в `/api/stats`, в карточке кейса и в
 * правилах. Меняется только то, о чём игрок может прочитать до ставки.
 *
 * Главный рычаг — `targetRtp`: цена кейса = стоимость содержимого / целевой возврат.
 * RTP 0,94 значит, что в среднем игроку возвращается 94 капли с каждой сотни,
 * а 6 остаются площадке до бонусов и рейкбека.
 */

import { FIRST_CASE_GUARANTEE_MAX, FIRST_CASE_GUARANTEE_PERCENT } from './first-case.ts';
import { MAX_CONTRACT_RTP, MAX_SELLBACK_RATE, MIN_GAME_EDGE } from './round-math.ts';

export type CasePriceMode = 'catalog' | 'target-rtp';

/**
 * Жёсткий потолок возврата: даже ручная цена не может сделать кейс убыточным.
 * 98 % — это минимум 2 % валовой маржи до бонусов; для промо есть отдельные
 * бонусы и кейс дня, а не отрицательный RTP на витрине.
 */
export const MAX_CASE_RTP = 0.98;

export interface EconomyConfig {
  version: 1;
  /** catalog — цены из data/catalog.json, target-rtp — пересчёт от EV кейса. */
  casePriceMode: CasePriceMode;
  /** Целевой возврат кейсов: 0,90 = площадка оставляет 10 % оборота. */
  targetRtp: number;
  /** Ручные цены конкретных кейсов; приоритетнее режима и каталога. */
  casePriceOverrides: Record<string, number>;
  /** Доля цены предмета при продаже на баланс (было жёстко 0,9). */
  sellbackRate: number;
  /** Комиссия апгрейда, которую вычитаем из честного шанса. */
  upgradeEdge: number;
  /** Маржа мин: RTP = 1 − edge. */
  minesEdge: number;
  /** Маржа плинко: таблица множителей масштабируется под неё. */
  plinkoEdge: number;
  /** Маржа костей: множитель = (1 − edge) ÷ шанс. */
  diceEdge: number;
  /** Маржа краша: P(краш ≥ m) ≈ (1 − edge) / m. */
  crashEdge: number;
  /** Маржа колеса: выплаты масштабируются, ширины секторов не меняются. */
  wheelEdge: number;
  /** Вилка раскладки: средний возврат = (low + high) / 2. */
  contractBandLow: number;
  contractBandHigh: number;
  /** Ежедневная капля. */
  dailyBonus: number;
  /** Приветственный бонус новому профилю; 0 — выключен. */
  welcomeBonus: number;
  /** Бонус к первому пополнению. */
  depositBonusPercent: number;
  depositBonusMax: number;
  /** Рейкбек с оборота за неделю, в процентах от ставок. */
  rakebackPercent: number;
  /** Награда за каждый новый уровень, капель. */
  levelReward: number;
  /** Множитель прибавок VIP-клуба: 0 — выключить, 1 — база, 2 — усилить. */
  vipBoost: number;
  /** Партнёрская программа: процент с первого депозита приглашённого. */
  referralPercent: number;
  /** Второй уровень: процент тому, кто пригласил пригласившего. */
  referralL2Percent: number;
  /** Комиссия прямого обменника скинов (Skin Changer), минимум 4 %. */
  changerEdge: number;
  /** Автоматический потолок доли подарков от оборота (по умолчанию 0,04 = 4 %). */
  bonusBudgetCapPct: number;
  /** Включить ротацию горячих кейсов со скидкой в пределах маржи владельца. */
  flashSaleEnabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const DEFAULT_ECONOMY: EconomyConfig = {
  version: 1,
  casePriceMode: 'target-rtp',
  targetRtp: 0.94,
  casePriceOverrides: {},
  sellbackRate: 0.9,
  upgradeEdge: 0.05,
  minesEdge: 0.05,
  plinkoEdge: 0.05,
  diceEdge: 0.05,
  crashEdge: 0.05,
  wheelEdge: 0.05,
  contractBandLow: 0.6,
  contractBandHigh: 1.2,
  dailyBonus: 20,
  welcomeBonus: 50,
  depositBonusPercent: 5,
  depositBonusMax: 1500,
  rakebackPercent: 0.3,
  levelReward: 25,
  vipBoost: 1,
  referralPercent: 3,
  referralL2Percent: 1,
  changerEdge: 0.08,
  bonusBudgetCapPct: 0.04,
  flashSaleEnabled: true,
  updatedAt: null,
  updatedBy: null,
};

const clamp = (value: number, min: number, max: number, fallback: number) => {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
};

const percent = (value: unknown, fallback: number, min = 0, max = 50) =>
  clamp(Number(value), min, max, fallback);

/**
 * Приводит произвольный JSON к валидной конфигурации. Никогда не бросает:
 * испорченный файл настроек не должен ронять сайт — берём безопасный дефолт
 * и сообщаем об этом вызывающему через `warnings`.
 */
export function normalizeEconomyConfig(
  raw: unknown,
  fallback: EconomyConfig = DEFAULT_ECONOMY,
): { config: EconomyConfig; warnings: string[] } {
  const warnings: string[] = [];
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const pick = (key: keyof EconomyConfig) => source[key];

  const mode = pick('casePriceMode');
  const casePriceMode: CasePriceMode = mode === 'catalog' || mode === 'target-rtp' ? mode : fallback.casePriceMode;
  if (mode !== undefined && mode !== casePriceMode) warnings.push('casePriceMode: ожидалось catalog или target-rtp');

  const targetRtp = clamp(Number(pick('targetRtp')), 0.8, MAX_CASE_RTP, fallback.targetRtp);
  if (pick('targetRtp') !== undefined && Number(pick('targetRtp')) !== targetRtp) {
    warnings.push('targetRtp: допустимо 0,80–0,98 — выше площадка работала бы в минус');
  }

  const overrides: Record<string, number> = {};
  const rawOverrides = pick('casePriceOverrides');
  if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
    for (const [id, value] of Object.entries(rawOverrides as Record<string, unknown>)) {
      const price = Math.round(Number(value));
      if (!id || !Number.isFinite(price) || price <= 0) continue;
      overrides[id] = Math.min(1_000_000, Math.max(5, price));
    }
  }

  const low = clamp(Number(pick('contractBandLow')), 0.5, 0.95, fallback.contractBandLow);
  const maxHigh = Math.round((2 * MAX_CONTRACT_RTP - low) * 1000) / 1000;
  const rawHigh = clamp(Number(pick('contractBandHigh')), 1, 1.4, fallback.contractBandHigh);
  const high = Math.min(maxHigh, Math.max(low + 0.05, rawHigh));
  if (rawHigh > maxHigh + 0.0001) {
    warnings.push(`вилка раскладки ограничена потолком среднего RTP ${Math.round(MAX_CONTRACT_RTP * 100)} %`);
  }

  const sellbackRaw = Number(pick('sellbackRate'));
  if (Number.isFinite(sellbackRaw) && sellbackRaw > MAX_SELLBACK_RATE) {
    warnings.push(`sellbackRate ограничен ${Math.round(MAX_SELLBACK_RATE * 100)} %, чтобы сохранить спред выкупа`);
  }

  const edgeKeys = ['upgradeEdge', 'minesEdge', 'plinkoEdge', 'diceEdge', 'crashEdge', 'wheelEdge'] as const;
  for (const key of edgeKeys) {
    const val = Number(pick(key));
    if (pick(key) !== undefined && Number.isFinite(val) && val < MIN_GAME_EDGE) {
      warnings.push(`${key}: минимум ${Math.round(MIN_GAME_EDGE * 100)} % маржи владельца`);
    }
  }

  const config: EconomyConfig = {
    version: 1,
    casePriceMode,
    targetRtp,
    casePriceOverrides: overrides,
    sellbackRate: clamp(sellbackRaw, 0.5, MAX_SELLBACK_RATE, fallback.sellbackRate),
    upgradeEdge: clamp(Number(pick('upgradeEdge')), MIN_GAME_EDGE, 0.3, fallback.upgradeEdge),
    minesEdge: clamp(Number(pick('minesEdge')), MIN_GAME_EDGE, 0.3, fallback.minesEdge),
    plinkoEdge: clamp(Number(pick('plinkoEdge')), MIN_GAME_EDGE, 0.3, fallback.plinkoEdge),
    diceEdge: clamp(Number(pick('diceEdge')), MIN_GAME_EDGE, 0.3, fallback.diceEdge),
    crashEdge: clamp(Number(pick('crashEdge')), MIN_GAME_EDGE, 0.3, fallback.crashEdge),
    wheelEdge: clamp(Number(pick('wheelEdge')), MIN_GAME_EDGE, 0.3, fallback.wheelEdge),
    contractBandLow: low,
    contractBandHigh: high,
    dailyBonus: Math.round(clamp(Number(pick('dailyBonus')), 0, 5000, fallback.dailyBonus)),
    welcomeBonus: Math.round(clamp(Number(pick('welcomeBonus')), 0, 20000, fallback.welcomeBonus)),
    depositBonusPercent: percent(pick('depositBonusPercent'), fallback.depositBonusPercent),
    depositBonusMax: Math.round(clamp(Number(pick('depositBonusMax')), 0, 200000, fallback.depositBonusMax)),
    rakebackPercent: percent(pick('rakebackPercent'), fallback.rakebackPercent, 0, 5),
    levelReward: Math.round(clamp(Number(pick('levelReward')), 0, 2000, fallback.levelReward)),
    vipBoost: clamp(Number(pick('vipBoost')), 0, 2, fallback.vipBoost),
    referralPercent: percent(pick('referralPercent'), fallback.referralPercent, 0, 20),
    referralL2Percent: percent(pick('referralL2Percent'), fallback.referralL2Percent, 0, 10),
    changerEdge: clamp(Number(pick('changerEdge')), 0.04, 0.25, fallback.changerEdge),
    bonusBudgetCapPct: clamp(Number(pick('bonusBudgetCapPct')), 0.01, 0.15, fallback.bonusBudgetCapPct),
    flashSaleEnabled: typeof pick('flashSaleEnabled') === 'boolean' ? Boolean(pick('flashSaleEnabled')) : fallback.flashSaleEnabled,
    updatedAt: typeof pick('updatedAt') === 'string' ? String(pick('updatedAt')) : fallback.updatedAt,
    updatedBy: typeof pick('updatedBy') === 'string' ? String(pick('updatedBy')) : fallback.updatedBy,
  };

  if (config.contractBandHigh < config.contractBandLow + 0.05) {
    warnings.push('вилка раскладки перевёрнута — верх поднят до нижней границы + 5 %');
  }
  return { config, warnings };
}

/**
 * Цена кейса по правилам владельца. В target-rtp округляем до капли, а не до 5:
 * не появлялись цены вида 137,3, и не опускаемся ниже 25.
 */
export function casePriceFloor(ev: number): number {
  const safeEv = Math.max(0, Number(ev) || 0);
  if (safeEv <= 0) return 25;
  return Math.max(25, Math.ceil(safeEv / MAX_CASE_RTP));
}

export function casePriceOf(
  caseId: string,
  catalogPrice: number,
  ev: number,
  config: EconomyConfig,
): number {
  // Пол: ни ручная цена, ни каталожная не могут продать кейс с RTP выше 98 %.
  // Это и есть «замок прибыли»: отдельный исход не гарантирован, но математика
  // на дистанции всегда остаётся на стороне площадки.
  const floor = casePriceFloor(ev);
  const manual = config.casePriceOverrides[caseId];
  if (Number.isFinite(manual) && manual > 0) return Math.max(floor, 5, Math.round(manual));
  // Свой кейс: цену задаёт владелец, а не глобальный целевой RTP. Иначе поле
  // «цена» в конструкторе молча игнорировалось бы в режиме target-rtp.
  if (caseId.startsWith('custom-') && catalogPrice > 0) return Math.max(floor, 25, Math.round(catalogPrice));
  if (config.casePriceMode === 'target-rtp' && ev > 0) {
    return Math.max(25, Math.round(ev / Math.max(0.8, config.targetRtp)));
  }
  return Math.max(floor, 5, Math.round(catalogPrice));
}

/** Фактический возврат кейса при текущей цене: EV / цена. */
export function caseRtp(ev: number, price: number): number {
  if (!(price > 0)) return 0;
  return ev / price;
}

/** Маржа площадки на кейсе, в процентах. */
export function caseMargin(ev: number, price: number): number {
  return Math.round((1 - caseRtp(ev, price)) * 1000) / 10;
}

/** Средний возврат раскладки — вилка симметрична, поэтому среднее арифметическое. */
export function contractRtp(config: EconomyConfig): number {
  return (config.contractBandLow + config.contractBandHigh) / 2;
}

/**
 * Публичная часть настроек: только то, что игрок должен знать до ставки.
 * Служебные поля (кто и когда менял) наружу не отдаём.
 */
export function publicEconomy(config: EconomyConfig) {
  return {
    casePriceMode: config.casePriceMode,
    targetRtp: config.targetRtp,
    sellbackRate: config.sellbackRate,
    upgradeEdge: config.upgradeEdge,
    minesEdge: config.minesEdge,
    plinkoEdge: config.plinkoEdge,
    diceEdge: config.diceEdge,
    crashEdge: config.crashEdge,
    wheelEdge: config.wheelEdge,
    contractBandLow: config.contractBandLow,
    contractBandHigh: config.contractBandHigh,
    contractRtp: contractRtp(config),
    dailyBonus: config.dailyBonus,
    welcomeBonus: config.welcomeBonus,
    depositBonusPercent: config.depositBonusPercent,
    depositBonusMax: config.depositBonusMax,
    rakebackPercent: config.rakebackPercent,
    levelReward: config.levelReward,
    vipBoost: config.vipBoost,
    referralPercent: config.referralPercent,
    referralL2Percent: config.referralL2Percent,
    changerEdge: config.changerEdge,
    bonusBudgetCapPct: config.bonusBudgetCapPct,
    flashSaleEnabled: config.flashSaleEnabled,
    firstCaseGuaranteePercent: FIRST_CASE_GUARANTEE_PERCENT,
    firstCaseGuaranteeMax: FIRST_CASE_GUARANTEE_MAX,
  };
}
