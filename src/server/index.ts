import Fastify, { type FastifyReply, type FastifyServerOptions } from 'fastify';
import fastifyHelmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import fastifyCompress from '@fastify/compress';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPubSub } from './pubsub.ts';
import type {
  Battle,
  CaseDetails,
  ContractResult,
  CrashResult,
  DepositItem,
  DropEvent,
  InventoryItem,
  Item,
  OpenResult,
  PlayMode,
  SteamAsset,
  ReferralPayout,
  UpgradeResult,
  User,
  Wear,
  WithdrawalRequest,
  WithdrawalStatus,
  CaseStat,
  FairReceipt,
  DepositStage,
  SkinDeposit,
} from '../shared/types.ts';
import { PLAY_MODES, PLAY_MODE_LABELS } from '../shared/types.ts';
import {
  allTargets,
  canonicalItem,
  CASE_ART_OVERRIDES,
  caseCount,
  caseEconomy,
  CUSTOM_CASE_ITEMS_MAX,
  CUSTOM_CASE_ITEMS_MIN,
  CUSTOM_CASE_LIMIT,
  CUSTOM_CASE_NAME_MAX,
  customCaseItems,
  customCaseSnapshot,
  drawItem,
  findSkinByRef,
  findTarget,
  getCase,
  itemCount,
  listCases,
  maxCatalogTargetPrice,
  nearestTarget,
  priceFor,
  priceSource,
  previewCustomCase,
  randomItemOf,
  rawCase,
  syncCustomCases,
  type CustomCaseSpec,
  RARITY_COLOR,
  searchTargets,
  simulateCustomCase,
  skinByMarketHashName,
} from '../shared/catalog.ts';
import { duplicateName, findRevision, planRollback, pushRevision } from '../shared/case-versions.ts';
import { caseExportPayload, parseCaseCsv, parseCasesJson } from '../shared/case-import.ts';
import { compareCaseSimulations } from '../shared/case-compare.ts';
import { planComparePreset, type ComparePreset } from '../shared/compare-preset.ts';
import { CURRENCY } from '../shared/currency.ts';
import { computeOwnerUnitEconomics, TICKET_SPACE } from '../shared/round-math.ts';
import { buildFlashSchedule, type FlashDeal, type FlashSchedule } from '../shared/flash-sale.ts';
import { CHANGER_MAX_ITEMS, quoteSkinExchange } from '../shared/skin-changer.ts';
import { evaluateProfitValve } from '../shared/profit-valve.ts';
import {
  evaluateWithdrawalShield,
  simulateOwnerCashflow,
  YIELD_PRESETS,
  type YieldPresetId,
} from '../shared/treasury-engine.ts';
import {
  BONUS_DRUM_SECTORS,
  evaluateAutoRtpController,
  spinBonusDrum,
} from '../shared/auto-rtp-controller.ts';
import {
  estimateWholesaleSkinQuote,
  runMonteCarloTreasuryAudit,
} from '../shared/wholesale-pricer.ts';
import { evaluateEventPass } from '../shared/event-pass.ts';
import { csvText } from '../shared/csv.ts';
import type { PublicProfileView } from '../shared/public-profile.ts';
import type { PublicStatus, ServiceComponent } from '../shared/status.ts';
import { canTransitionWithdrawal, holdReasonView, normalizeHoldReason } from '../shared/withdrawals.ts';
import {
  withdrawalItemCount,
  withdrawalItems,
  withdrawalTitle,
  withdrawalValue,
} from '../shared/withdraw-bundle.ts';
import { caseMastery } from '../shared/case-mastery.ts';
import { buildDepositFunnel } from '../shared/deposit-funnel.ts';
import {
  buildOwnerPnl,
  isAutomatedSmokeAccountName,
  isTestAccountName,
  pnlCsv,
  type OwnerPnlAccount,
  type OwnerPnlReport,
} from '../shared/owner-pl.ts';
import {
  computeHousePoolSnapshot,
  evaluateCaseOpenExposure,
  evaluateGlobalSolvencyLock,
  evaluateMaxWinExposure,
  type GlobalSolvencyReport,
  type HousePoolSnapshot,
} from '../shared/house-pool.ts';
import {
  APISKINS_OFFER_PROVIDERS,
  evaluateSkinPriceManipulation,
  quoteSkinProcurementRoute,
  scanMultiMarketOrderbook,
  type SkinProcurementRoute,
} from '../shared/cs2-venue-router.ts';
import {
  pickContractSlotByUnit,
  predictCs2TradeUpFloat,
  simulateInfluencerCampaignRoi,
  solveContractDistribution,
  type Cs2TradeUpFloatInput,
} from '../shared/contract-solver.ts';
import { evaluateBoundedPoolTelemetry, type BoundedPoolTelemetryReport } from '../shared/lmsr-pool-controller.ts';
import {
  evaluateAutoWithdrawDispatch,
  dynamicAutoPriceCeiling,
  normalizeAutoWithdrawConfig,
  type AutoWithdrawConfig,
} from '../shared/auto-withdraw-engine.ts';
import { findSleepingDrops, sleepingDropsSafe } from '../shared/sleeping-drops-engine.ts';
import {
  weekendSprintWindow,
  calculateSprintPoints,
  sprintPrizePool,
  splitSprintPrize,
  DEFAULT_WEEKEND_SPRINT,
} from '../shared/weekend-sprint.ts';
import { isOgCardEligible, buildKnifeOgCardData, renderKnifeOgCard } from '../shared/knife-og-card.ts';
import { depositTimeline, depositReviewHours } from '../shared/deposit-status.ts';
import { depositRiskScore } from '../shared/deposit-risk.ts';
import { maskIp } from '../shared/sessions.ts';
import { buildWithdrawFunnel, withdrawFunnelAlert } from '../shared/withdraw-funnel.ts';
import {
  DEFAULT_SUPPORT_MACROS,
  normalizeSupportMacros,
  SUPPORT_MACRO_LIMIT,
  type SupportMacro,
} from '../shared/support.ts';
import {
  CASE_RTP_TOLERANCE,
  evaluateCase,
  fitCasePrice,
  summariseCases,
} from '../shared/case-health.ts';
import {
  appendLedgerRun,
  ledgerRunsCsv,
  summariseLedgerRuns,
  type LedgerRun,
} from '../shared/ledger-history.ts';
import { ledgerTrend } from '../shared/ledger-trend.ts';
import { planLedgerRepair } from '../shared/ledger-repair.ts';
import { diagnoseLedgerGap, summariseLedgerCauses } from '../shared/ledger-diagnosis.ts';
import { streakCostAlert } from '../shared/streak.ts';
import {
  assignExperiment,
  buildExperimentReport,
  FTD_EXPERIMENT,
  type ExperimentReport,
  type ExperimentUserRow,
} from '../shared/experiments.ts';
import { auditSeo, parseSeoHead } from '../shared/seo.ts';
import { validateOwnPageUrl } from '../shared/og-fetch.ts';
import { summariseOgHistory, type OgRun } from '../shared/og-history.ts';
import { payoutEtaStats, type PayoutEtaMode } from '../shared/payout-eta.ts';
import {
  DEFAULT_ECONOMY,
  caseMargin,
  casePriceOf,
  normalizeEconomyConfig,
  publicEconomy,
  type EconomyConfig,
} from '../shared/economy-config.ts';
import {
  accrueWager,
  ensureDailyQuests,
  ensureWeeklyRakeback,
  levelProgress,
  questViews,
  questsOfDay,
  rakebackAmount,
  rakebackOf,
  trackQuest,
  type QuestMetric,
} from '../shared/rewards.ts';
import {
  UPGRADE_MAX_CHANCE,
  UPGRADE_MIN_CHANCE,
  upgradeChance,
} from '../shared/economy.ts';
import {
  checkPromo,
  computeTieredDepositBonus,
  normalizePromoCode,
  promoCodeValid,
  PROMO_MAX_AMOUNT,
  PROMO_MIN_AMOUNT,
} from '../shared/promos.ts';
import { applyMultiModeAutoRtp, simulateMultiModeCohort } from '../shared/ticket-ranges.ts';
import { hash256, hexToUnit, hmac256, newServerSeed, provableRoll } from '../shared/rng.ts';
import {
  addAudit,
  addHistory,
  allBattles,
  allPromos,
  allDeposits,
  allInvoices,
  allUsers,
  appendLedgerCorrection,
  applyBalance,
  auditSnapshot,
  backfillLedger,
  battleById,
  createBattle,
  createDeposit,
  createInvoice,
  createPromo,
  createSession,
  createTicket,
  depositById,
  depositsFor,
  allTickets,
  notify,
  saveTicket,
  setHistoryHook,
  setLedgerHook,
  ticketById,
  ticketsFor,
  userByRefCode,
  invoiceById,
  invoiceFor,
  inventoryItemByUid,
  saveBattle,
  saveDepositDecision,
  recordDepositIntent,
  allDepositIntents,
  savePromo,
  saveInvoice,
  createUser,
  dropSession,
  dropUserSessions,
  feedSnapshot,
  forgetSession,
  hydrateSession,
  hydrateUser,
  forgetUserSessions,
  onSessionChange,
  flushNow,
  pendingChanges,
  ledgerPending,
  promoByCode,
  purgeAutomatedSmokeData,
  pushFeed,
  reconcileLedger,
  revokeUserSessions,
  rotateSeed,
  getSetting,
  saveSetting,
  secretOf,
  sellItem,
  sessionCount,
  SESSION_TTL_SECONDS,
  storeHealthy,
  updateUser,
  userById,
  userBySession,
  userBySteamId,
  userSessionViews,
  userSessionsCount,
  revokeUserSessionById,
} from './store.ts';
import {
  MINES,
  minesCashout,
  minesLayout,
  minesMultiplier,
  normalizeMinesCount,
  normalizeMinesStake,
  type MinesFeedEntry,
  type MinesGameView,
  type MinesStatus,
} from '../shared/mines.ts';
import {
  PLINKO,
  PLINKO_RISKS,
  PLINKO_TABLES,
  normalizePlinkoRisk,
  normalizePlinkoStake,
  plinkoMultiplier,
  plinkoPath,
  plinkoPayout,
  type PlinkoRisk,
} from '../shared/plinko.ts';
import {
  DICE,
  DICE_DIRECTIONS,
  diceMultiplier,
  dicePayout,
  diceRoll,
  diceThreshold,
  diceWin,
  normalizeDiceChance,
  normalizeDiceDirection,
  type DiceDirection,
} from '../shared/dice.ts';
import {
  WHEEL,
  normalizeWheelStake,
  wheelBaseRtp,
  wheelIndex,
  wheelPayout,
  wheelSegments,
} from '../shared/wheel.ts';
import {
  CRASH,
  crashMultiplierAt,
  crashPayout,
  crashPointFromHex,
  normalizeCrashStake,
} from '../shared/crash.ts';
import { GUIDES, guideBySlug } from '../shared/guides.ts';
import { FIRST_CASE_GUARANTEE_MAX, firstCaseGuarantee } from '../shared/first-case.ts';
import {
  BATTLE_RULE_META,
  normalizeBattleRule,
  resolveBattleOutcome,
  type BattleRuleMode,
} from '../shared/battle.ts';
import { achievementViews, dailyClaimStreak, nextAchievement, type AchievementFacts } from '../shared/achievements.ts';
import {
  buildGiftReport,
  giftReportCsv,
  giftShareAlert,
  type FreeCaseGiftRow,
  type GiftLedgerRow,
} from '../shared/gift-report.ts';
import { riskScore, type RiskFacts, type RiskView } from '../shared/risk.ts';
import { buildOwnerDigest } from '../shared/digest.ts';
import { lowMarginStreak } from '../shared/margin-alert.ts';
import type { ProfitCaseRow, ProfitGuardReport, ProfitModeRow, ProfitWindow } from '../shared/profit.ts';
import { MAX_CASE_RTP } from '../shared/economy-config.ts';
import {
  buildPartnerReport,
  type PartnerPayoutItem,
  type PartnerReport,
  type PartnerReportRow,
  type PartnerReviewItem,
} from '../shared/partner-report.ts';
import { freeCaseProgress, type FreeCaseRules } from '../shared/free-case.ts';
import { STREAK_REWARD_DAYS, STREAK_REWARD_DEFAULT, STREAK_REWARD_MAX, streakRewardStatus } from '../shared/streak.ts';
import {
  PARTNER_TIERS,
  REFERRAL_HOLD_DAYS,
  normalizeReferralSource,
  partnerPercent,
  partnerTierFor,
  partnerView,
  referralGuard,
  referralHoldUntil,
} from '../shared/partner.ts';
import {
  vipDailyAmount,
  vipRakebackPercent,
  vipTierFor,
  vipTiers,
  vipView,
} from '../shared/vip.ts';
import {
  flushMoneyDays,
  moneyTrackingSince,
  recentTrackedDays,
  rebuildMoneyDaysFromUsers,
  trackHistoryMoney,
  trackLedgerMoney,
  trackModeMoney,
  trackedDay,
  trackedModesRange,
  trackedRange,
} from './money-tracker.ts';
import { createProviderPayment, fetchProviderPayment, paymentsConfigured } from './payments.ts';
import {
  createCryptoInvoice,
  cryptopayAsset,
  cryptopayConfigured,
  cryptopayRate,
  cryptopayWebhookSecret,
  cryptoAmountMatches,
  fetchCryptoInvoice,
  type CryptoInvoice,
} from './cryptopay.ts';
import {
  DEFAULT_RACE,
  isoWeekKey,
  normalizeRaceConfig,
  previousWeekWindow,
  racePool,
  splitPrize,
  type RaceConfig,
  type RaceResult,
} from '../shared/race.ts';
import { checkWebhookSecret, checkWebhookSource, parseAllowlist } from './webhook.ts';
import { fetchSteamInventory } from './steam.ts';
import { totpSecretFrom, verifyTotp } from './totp.ts';

const PORT = Number(process.env.PORT ?? 3000);
const STEAM_OPENID_BASE = (process.env.STEAM_OPENID_BASE ?? 'https://steamcommunity.com').replace(/\/+$/, '');
/* Депозитный бонус и остальные деньги читаются из настроек экономики ниже. */
const METRICS_TOKEN = process.env.METRICS_TOKEN ?? '';
const WEBHOOK_IPS = parseAllowlist(process.env.YOOKASSA_WEBHOOK_IPS ?? '');
const WEBHOOK_UA = process.env.YOOKASSA_WEBHOOK_UA ?? '';
if (paymentsConfigured() && WEBHOOK_IPS.length === 0) {
  console.warn('[webhook] YOOKASSA_WEBHOOK_IPS не задан — источник вебхука не фильтруется по IP');
}

const counters = {
  requests: 0,
  errors5xx: 0,
  responseMs: 0,
  opens: 0,
  upgrades: 0,
  contracts: 0,
  minesGames: 0,
  minesWagered: 0,
  minesPayout: 0,
  plinkoGames: 0,
  plinkoWagered: 0,
  plinkoPayout: 0,
  diceGames: 0,
  diceWagered: 0,
  dicePayout: 0,
  wheelGames: 0,
  wheelWagered: 0,
  wheelPayout: 0,
  crashGames: 0,
  crashWagered: 0,
  crashPayout: 0,
  retentionBonuses: 0,
  invoicesCreated: 0,
  invoicesPaid: 0,
  depositsCreated: 0,
  depositsAccepted: 0,
  logins: 0,
  tickets: 0,
  battles: 0,
  limitBlocks: { dailySpend: 0, dailyLoss: 0, selfExclusion: 0 },
  questClaims: 0,
  rakebackClaims: 0,
  welcomeBonuses: 0,
  freeCaseClaims: 0,
  freeCaseValue: 0,
  levelRewards: 0,
  economyUpdates: 0,
  raceSettlements: 0,
  racePrizeTotal: 0,
  webhookRejected: {
    ip_not_allowed: 0,
    user_agent_missing: 0,
    user_agent_mismatch: 0,
    cryptopay_secret_not_configured: 0,
    cryptopay_secret_missing: 0,
    cryptopay_secret_mismatch: 0,
  } as Record<string, number>,
  ageBlocks: 0,
  providerErrors: {} as Record<string, number>,
};

function countProviderError(code: string) {
  counters.providerErrors[code] = (counters.providerErrors[code] ?? 0) + 1;
}
const HOST = process.env.HOST ?? '0.0.0.0';
const DIST = fileURLToPath(new URL('../../dist', import.meta.url));
const SESSION_COOKIE = 'bubs_sid';
const STEAM_STATE_COOKIE = 'bubs_oid_state';
const REF_COOKIE = 'bubs_ref';
const REF_SOURCE_COOKIE = 'bubs_ref_src';
const TRADE_URL_RE = /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d+&token=[A-Za-z0-9_-]{6,12}$/;

/* ─────────────────────────── экономика владельца ─────────────────────────── */

/**
 * Настройки лежат в хранилище (ключ `economy`) и правятся из админки.
 * Переменные окружения задают только стартовые значения на пустой базе:
 * после первого сохранения источником истины становится админка.
 */
function economyFromEnv(): Partial<EconomyConfig> {
  const env = process.env;
  const partial: Partial<EconomyConfig> = {};
  if (env.ECONOMY_CASE_MODE === 'catalog' || env.ECONOMY_CASE_MODE === 'target-rtp') {
    partial.casePriceMode = env.ECONOMY_CASE_MODE;
  }
  if (env.ECONOMY_TARGET_RTP) partial.targetRtp = Number(env.ECONOMY_TARGET_RTP);
  if (env.SELLBACK_RATE) partial.sellbackRate = Number(env.SELLBACK_RATE);
  if (env.UPGRADE_EDGE) partial.upgradeEdge = Number(env.UPGRADE_EDGE);
  if (env.MINES_EDGE) partial.minesEdge = Number(env.MINES_EDGE);
  if (env.PLINKO_EDGE) partial.plinkoEdge = Number(env.PLINKO_EDGE);
  if (env.DICE_EDGE) partial.diceEdge = Number(env.DICE_EDGE);
  if (env.CRASH_EDGE) partial.crashEdge = Number(env.CRASH_EDGE);
  if (env.WHEEL_EDGE) partial.wheelEdge = Number(env.WHEEL_EDGE);
  if (env.DAILY_BONUS) partial.dailyBonus = Number(env.DAILY_BONUS);
  if (env.WELCOME_BONUS) partial.welcomeBonus = Number(env.WELCOME_BONUS);
  if (env.DEPOSIT_BONUS_PERCENT) partial.depositBonusPercent = Number(env.DEPOSIT_BONUS_PERCENT);
  if (env.DEPOSIT_BONUS_MAX) partial.depositBonusMax = Number(env.DEPOSIT_BONUS_MAX);
  if (env.RAKEBACK_PERCENT) partial.rakebackPercent = Number(env.RAKEBACK_PERCENT);
  if (env.LEVEL_REWARD) partial.levelReward = Number(env.LEVEL_REWARD);
  // 0 — валидное значение: полностью выключает VIP-прибавки.
  if (env.VIP_BOOST !== undefined && env.VIP_BOOST !== '') partial.vipBoost = Number(env.VIP_BOOST);
  if (env.REFERRAL_PERCENT) partial.referralPercent = Number(env.REFERRAL_PERCENT);
  if (env.REFERRAL_L2_PERCENT) partial.referralL2Percent = Number(env.REFERRAL_L2_PERCENT);
  return partial;
}

const storedEconomy = getSetting<EconomyConfig>('economy');
const initialRawEconomy =
  !storedEconomy || storedEconomy.updatedBy === 'preset:streamer'
    ? {
        ...DEFAULT_ECONOMY,
        ...YIELD_PRESETS.cis_pro.patch,
        ...economyFromEnv(),
        updatedAt: new Date().toISOString(),
        updatedBy: 'preset:cis_pro',
      }
    : storedEconomy;
const economyInit = normalizeEconomyConfig(initialRawEconomy);
let economyConfig: EconomyConfig = economyInit.config;
if (!storedEconomy || storedEconomy.updatedBy === 'preset:streamer') {
  saveSetting('economy', economyConfig);
}
for (const warning of economyInit.warnings) console.warn('[economy]', warning);

/**
 * Автоматически создаём 3 коммерческих депозитных промокода (паттерн GGDrop / MyCSGO / Case-Battle:
 * 0 ₽ прямой раздачи ботам — буст начисляется строго при пополнении счёта).
 */
for (const seedPromo of [
  { code: 'ARENA15', percent: 15, minDeposit: 100, freeDrumSpin: true },
  { code: 'START20', percent: 20, minDeposit: 500, freeDrumSpin: false },
  { code: 'VIP25', percent: 25, minDeposit: 2500, freeDrumSpin: true },
]) {
  if (!promoByCode(seedPromo.code)) {
    createPromo({
      code: seedPromo.code,
      kind: 'deposit_percent',
      amount: seedPromo.percent,
      percent: seedPromo.percent,
      minDeposit: seedPromo.minDeposit,
      freeDrumSpin: seedPromo.freeDrumSpin,
      maxUses: 50_000,
      expiresAt: null,
      createdBy: 'system',
    });
  }
}

/** Резолвер живой экономики: синхронизирует Auto-RTP сразу по всем 10 игровым режимам. */
let autoRtpCache: { at: number; baseTarget: number; effective: EconomyConfig } = {
  at: 0,
  baseTarget: 0,
  effective: economyConfig,
};

function liveHousePoolSnapshot(baseTargetRtp = economyConfig.targetRtp): HousePoolSnapshot {
  let grossStakesRub = 0;
  let grossPayoutsRub = 0;
  let realDepositsRub = 0;
  let sellbackSavedRub = 0;
  let exchangeBurnSavedRub = 0;
  let bonusSpendRub = 0;

  for (const u of allUsers()) {
    if (isTestAccountName(u.name)) continue;
    const spent = Math.max(0, Math.round(u.stats.spent ?? 0));
    const won = Math.max(0, Math.round(u.stats.won ?? 0));
    const upgWon = Math.min(won, Math.max(0, Math.round(u.stats.upgradeWon ?? 0)));
    const extraExWon = Math.min(
      Math.max(0, won - upgWon),
      Math.max(0, Math.round(u.stats.contractWon ?? 0)) + Math.max(0, Math.round(u.stats.changerWon ?? 0)),
    );
    const cashWon = Math.max(0, won - upgWon - extraExWon);
    grossStakesRub += spent;
    grossPayoutsRub += cashWon;
    realDepositsRub += Math.max(0, Math.round(u.depositedTotal ?? 0));

    const soldVal = Math.max(0, Math.round(u.stats.soldValue ?? 0));
    const soldPaid = Math.min(soldVal, Math.max(0, Math.round(u.stats.soldPayout ?? 0)));
    sellbackSavedRub += Math.max(0, soldVal - soldPaid);

    const contractMode = u.stats.modes?.contract;
    const upgradeMode = u.stats.modes?.upgrade;
    if (contractMode && contractMode.stake > contractMode.payout) {
      exchangeBurnSavedRub += contractMode.stake - contractMode.payout;
    }
    if (upgradeMode && upgradeMode.stake > upgradeMode.payout) {
      exchangeBurnSavedRub += upgradeMode.stake - upgradeMode.payout;
    }

    for (const entry of u.ledger) {
      if (
        entry.kind === 'bonus' &&
        entry.amount > 0 &&
        entry.note !== 'стартовый баланс' &&
        entry.note !== 'пополнение предпросмотра'
      ) {
        bonusSpendRub += entry.amount;
      }
    }
  }

  return computeHousePoolSnapshot({
    grossStakesRub,
    grossPayoutsRub,
    realDepositsRub,
    sellbackSavedRub,
    exchangeBurnSavedRub,
    bonusSpendRub,
    targetRtp: baseTargetRtp,
    poolGuardEnabled: true,
  });
}

function liveEffectiveEconomy(): EconomyConfig {
  const now = Date.now();
  if (
    now - autoRtpCache.at > 15_000 ||
    autoRtpCache.baseTarget !== economyConfig.targetRtp
  ) {
    const pool = liveHousePoolSnapshot(economyConfig.targetRtp);
    const realWin = moneyWindow(now - 7 * 86_400_000, now, { tests: false });
    const snap = evaluateAutoRtpController({
      enabled: true,
      targetRtp: economyConfig.targetRtp,
      realTurnover: Math.max(realWin.stakes, pool.lockedOwnerVaultRub > 0 ? Math.round(pool.lockedOwnerVaultRub / Math.max(0.06, 1 - economyConfig.targetRtp)) : 0),
      realCashPaidPrizes: realWin.payout,
      bonusSpend: realWin.bonuses,
    });
    autoRtpCache = {
      at: now,
      baseTarget: economyConfig.targetRtp,
      effective: applyMultiModeAutoRtp(economyConfig, snap),
    };
  }
  return autoRtpCache.effective;
}

/** Текущие настройки. Все игровые формулы (кейсы, апгрейд, мины, плинко, краш, колесо, кости, обменник) читают живую стабилизированную экономику. */
function economy(): EconomyConfig {
  return liveEffectiveEconomy();
}

function priceResolver(id: string, basePrice: number, ev: number): number {
  return casePriceOf(id, basePrice, ev, liveEffectiveEconomy());
}

function currentFlashSchedule(now = Date.now()): FlashSchedule {
  const baseCases = listCases(priceResolver);
  const candidates = baseCases
    .map((summary) => {
      const rec = rawCase(summary.id);
      if (!rec) return null;
      return { id: summary.id, name: summary.name, basePrice: summary.price, ev: rec.ev };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  return buildFlashSchedule(candidates, {
    now,
    enabled: economyConfig.flashSaleEnabled !== false,
    sellbackRate: economyConfig.sellbackRate,
    targetRtp: economyConfig.targetRtp,
  });
}

function activeFlashDealFor(caseId: string): FlashDeal | null {
  const schedule = currentFlashSchedule();
  if (!schedule.active) return null;
  return schedule.deals.find((deal) => deal.caseId === caseId) ?? null;
}

function effectiveCasePrice(record: { id: string; price: number; ev: number }): number {
  const flash = activeFlashDealFor(record.id);
  if (flash) return flash.newPrice;
  return priceResolver(record.id, record.price, record.ev);
}

/** Оборот: XP, недельный рейкбек и награда за уровни. Вызывать до updateUser. */
function recordWager(user: User, amount: number) {
  const wager = Math.max(0, Math.round(Number(amount) || 0));
  if (wager <= 0) return;
  trackRaceWager(user.id, wager);
  const result = accrueWager(user, wager);
  if (result.level > user.rewardedLevel) {
    const gained = result.level - user.rewardedLevel;
    user.rewardedLevel = result.level;
    const rawReward = economy().levelReward * gained;
    const valve = !isTestAccountName(user.name) && currentProfitValve().bonusThrottleActive;
    const reward = valve ? Math.max(1, Math.floor(rawReward * 0.5)) : rawReward;
    if (reward > 0) {
      counters.levelRewards += 1;
      applyBalance(user, reward, 'bonus', `награда за уровень ${result.level}`);
      addHistory(user, {
        id: randomUUID(),
        kind: 'bonus',
        title: `Новый уровень ${result.level}`,
        value: reward,
        at: new Date().toISOString(),
        detail: `награда за ${gained} ур.`,
      });
      notify(user, {
        kind: 'bonus',
        title: `Уровень ${result.level}: +${reward} ₽`,
        body: 'Награда зачислена на баланс',
      });
    }
  }
}

/** Действие для ежедневного квеста: не пишет в хранилище, это делает вызывающий. */
function trackAction(user: User, metric: QuestMetric, amount = 1) {
  user.quests = trackQuest(user.quests, metric, amount);
}

/**
 * Арифметика владельца по режимам. Ставки и выплаты пишутся отдельными
 * вызовами: ставка — в момент списания, выплата — в момент начисления.
 * Отрицательные значения допустимы только для возвратов (отмена баттла,
 * зависший раунд), иначе счётчик разъедется с балансом.
 */
function trackMode(user: User, mode: PlayMode, stake = 0, payout = 0) {
  const book = user.stats.modes ?? (user.stats.modes = {});
  const row = book[mode] ?? (book[mode] = { stake: 0, payout: 0 });
  row.stake = Math.max(0, Math.round(row.stake + (Number(stake) || 0)));
  row.payout = Math.max(0, Math.round(row.payout + (Number(payout) || 0)));
  // Пожизненная книга отвечает «кто кормит», дневная — «что изменилось вчера».
  // Смоук-боты и тестовые профили в дневную кассу не пишутся — иначе shea касса
  // владельца раздувается фантомным оборотом автотестов и расходится с леджером.
  if (!isTestAccountName(user.name) && !isAutomatedSmokeAccountName(user.name)) {
    trackModeMoney(mode, stake, payout);
  }
}

/** Приветственный бонус: один раз на профиль, под защитой ProfitValve и Щита Выплат. */
function grantWelcomeBonus(user: User) {
  const baseAmount = economy().welcomeBonus;
  if (user.welcomeBonusAt || baseAmount <= 0) return;
  const throttled = !isTestAccountName(user.name) && currentProfitValve().bonusThrottleActive;
  const amount = throttled ? Math.max(10, Math.floor(baseAmount * 0.5)) : baseAmount;
  user.welcomeBonusAt = new Date().toISOString();
  counters.welcomeBonuses += 1;
  applyBalance(user, amount, 'bonus', 'приветственный бонус');
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: `Приветственный бонус +${amount}`,
    value: amount,
    at: user.welcomeBonusAt,
    detail: 'за регистрацию',
  });
  notify(user, {
    kind: 'bonus',
    title: `Добро пожаловать: +${amount} ₽`,
    body: 'Бонус уже на балансе — можно открыть первый кейс',
  });
  updateUser(user);
}


const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
    // Токен dev-предпросмотра может прийти query-параметром: в логи он попадать не должен.
    serializers: {
      req(request: unknown) {
        const raw = request as {
          method?: string;
          url?: string;
          hostname?: string;
          headers?: Record<string, unknown>;
          ip?: string;
          socket?: { remotePort?: number };
        };
        return {
          method: raw.method,
          url: String(raw.url ?? '').replace(/([?&](?:token|t)=)[^&]*/gi, '$1***'),
          host: raw.headers?.host ?? raw.hostname,
          remoteAddress: raw.ip,
          remotePort: raw.socket?.remotePort,
        };
      },
    },
  },
  // Доверяем X-Forwarded-For только от Caddy/локальной сети, иначе клиент подделает свой IP
  // и обойдёт allowlist вебхука и rate-limit. Переопределяется через TRUST_PROXY (hops | CIDR-список).
  trustProxy: process.env.TRUST_PROXY ?? '127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16',
  bodyLimit: 64 * 1024,
} as FastifyServerOptions);

/**
 * Шина SSE: с `REDIS_URL` события общие для всех реплик, без него — память
 * процесса. Падение Redis не роняет сайт: createPubSub вернёт memory-режим.
 */
const pubsub = await createPubSub({
  url: process.env.REDIS_URL,
  channel: process.env.REDIS_CHANNEL ?? 'bubs:feed',
  onError: (error) => app.log.warn({ err: error.message }, 'redis pub/sub'),
});
const INSTANCE_ID = randomUUID();

// Выход/истечение/админский сброс на одной реплике должны выкинуть токен и на остальных.
onSessionChange((event) => {
  void pubsub.publish(JSON.stringify({ origin: INSTANCE_ID, session: event }));
});

await app.register(fastifyCookie);

/**
 * Базовые заголовки безопасности. CSP и X-Frame-Options ставит собственный
 * onSend ниже (там же исключение для /overlay), поэтому у Helmet они выключены:
 * два источника политик легко расходятся. Helmet добавляет то, чего не было:
 * nosniff, DNS-prefetch, download options, permitted cross-domain policies.
 */
await app.register(fastifyHelmet, {
  contentSecurityPolicy: false,
  xFrameOptions: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
});

/**
 * Cookie могла прийти на реплику, которая этот вход не создавала. Один запрос
 * в общий Postgres — и сессия с пользователем оказываются в локальном кэше.
 * Для JSON-драйвера ничего не делает.
 */
app.addHook('onRequest', async (req) => {
  if (!req.url.startsWith('/api/')) return;
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token || userBySession(token)) return;
  // Дешёвый тормоз: случайные cookie не должны превращаться в поток запросов к БД.
  if (limited(`hydrate:${req.ip}`, 60, 60_000)) return;
  await hydrateSession(token);
});
/**
 * Сжимаем всё, что больше 1 КБ: JSON каталога, JS/CSS, HTML-оболочку.
 * Статика уже с хешем в имени, поэтому кэш не мешает обновлениям.
 */
/** COMPRESSION=off — для замеров без сжатия; по умолчанию включено. */
if (process.env.COMPRESSION !== 'off') {
  await app.register(fastifyCompress, { global: true, threshold: 1024, encodings: ['gzip'] });
}
if (existsSync(DIST)) {
  await app.register(fastifyStatic, {
    root: DIST,
    prefix: '/',
    maxAge: '30d',
    index: false,
  });
}

app.addHook('onResponse', async (req, reply) => {
  counters.requests += 1;
  if (reply.statusCode >= 500) counters.errors5xx += 1;
  counters.responseMs += reply.elapsedTime ?? 0;
});

/* ─────────────────── пользовательские кейсы из настройки ─────────────────── */

const CUSTOM_CASES_KEY = 'custom_cases';
const LEDGER_RUNS_KEY = 'ledger_runs';
const EXPERIMENT_EXPOSURES_KEY = 'experiment_exposures';
const EXPERIMENT_DECISIONS_KEY = 'experiment_decisions';
const CUSTOM_TEMPLATES_KEY = 'custom_case_templates';
const CUSTOM_TEMPLATE_LIMIT = 20;
const OG_LAST_BATCH_KEY = 'og_last_batch';
const OG_HISTORY_KEY = 'og_history';
const OG_HISTORY_LIMIT = 14;
const CASE_COMPARE_PRESETS_KEY = 'case_compare_presets';
const CASE_COMPARE_PRESETS_LIMIT = 12;

function customCasesSetting(): CustomCaseSpec[] {
  const value = getSetting<CustomCaseSpec[]>(CUSTOM_CASES_KEY);
  return Array.isArray(value) ? value : [];
}

function reloadCustomCases(): CustomCaseSpec[] {
  const specs = customCasesSetting();
  syncCustomCases(specs);
  return specs;
}

interface CaseTemplate {
  id: string;
  name: string;
  itemIds: string[];
  price: number;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

function caseTemplates(): CaseTemplate[] {
  const value = getSetting<CaseTemplate[]>(CUSTOM_TEMPLATES_KEY);
  return Array.isArray(value) ? value.slice(0, CUSTOM_TEMPLATE_LIMIT) : [];
}

function templateView(template: CaseTemplate) {
  const items = customCaseItems(template.itemIds);
  const check = customCaseRtp({ id: 'custom-template', itemIds: template.itemIds, price: template.price });
  return {
    ...template,
    items,
    count: items.length,
    ev: Math.round(check.preview.ev * 100) / 100,
    rtp: Math.round(check.rtp * 1000) / 10,
    missing: template.itemIds.length - items.length,
  };
}

reloadCustomCases();

/* ─────────────────────────── безопасность ─────────────────────────── */

const ALLOWED_ORIGINS = new Set(
  [process.env.PUBLIC_URL, process.env.STEAM_REALM]
    .filter(Boolean)
    .map((value) => String(value).replace(/\/+$/, '')),
);

/**
 * CSRF-страховка поверх SameSite: изменяющие запросы из чужого origin отклоняем.
 * Вебхуки платёжного провайдера идут без Origin — их не трогаем, они проверяются перезапросом платежа.
 */
app.addHook('onRequest', async (req, reply) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site') {
    return reply.status(403).send({ error: 'Запрос с чужого сайта', code: 'bad_origin' });
  }
  if (!origin) return;
  const host = req.headers.host ?? '';
  const sameHost = origin === `http://${host}` || origin === `https://${host}`;
  if (!sameHost && !ALLOWED_ORIGINS.has(origin)) {
    return reply.status(403).send({ error: 'Запрос с чужого сайта', code: 'bad_origin' });
  }
});

app.addHook('onSend', async (req, reply, payload) => {
  // хешированные бандлы кешируем навсегда, html — никогда
  if (req.url.startsWith('/assets/')) {
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (
    !reply.getHeader('cache-control') &&
    (typeof payload === 'string' || (reply.getHeader('content-type') as string | undefined)?.includes('text/html'))
  ) {
    // no-cache по умолчанию — но публичные чтения сами ставят свой max-age (см. sendCached)
    reply.header('Cache-Control', 'no-cache');
  }
  // Персональные API не должны попадать ни в CDN, ни в кэш браузера.
  if (
    ['/api/me', '/api/auth/', '/api/deposits', '/api/withdrawals', '/api/inventory', '/api/support', '/api/notifications'].some(
      (prefix) => req.url.startsWith(prefix),
    )
  ) {
    reply.header('Cache-Control', 'private, no-store');
    reply.header('Vary', 'Cookie, Authorization, Accept-Encoding');
  }
  reply.header('X-Content-Type-Options', 'nosniff');
  // /overlay встраивается только в наш же /stream; страницы — только в превью
  // Arena (e2b) и собственный фрейм. Чужие сайты кадр не получат.
  const overlayFrame = req.url.startsWith('/overlay');
  if (overlayFrame) reply.header('X-Frame-Options', 'SAMEORIGIN');
  reply.header('Cross-Origin-Opener-Policy', 'same-origin');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
  if (PUBLIC_URL.startsWith('https://')) {
    reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  reply.header(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: https://community.akamai.steamstatic.com https://community.cloudflare.steamstatic.com https://avatars.akamai.steamstatic.com https://avatars.cloudflare.steamstatic.com https://avatars.steamstatic.com",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "font-src 'self'",
      "connect-src 'self'",
      "base-uri 'self'",
      "form-action 'self' https://steamcommunity.com",
      `frame-ancestors ${
        overlayFrame ? "'self'" : "'self' https://arena.ai https://*.arena.ai https://*.e2b.app"
      }`,
      "object-src 'none'",
      "manifest-src 'self'",
      "worker-src 'self'",
    ].join('; '),
  );
});

app.setErrorHandler((error: Error & { statusCode?: number }, _req, reply) => {
  const status = error.statusCode ?? 500;
  if (status >= 500) app.log.error(error);
  reply.status(status).send({ error: status >= 500 ? 'Внутренняя ошибка' : error.message, code: 'error' });
});

const PACKAGE_VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version ?? '0.0.0');
  } catch {
    return '0.0.0';
  }
})();

app.get('/api/health', async (_req, reply) => {
  const storeOk = await storeHealthy();
  const payload = {
    ok: storeOk,
    version: PACKAGE_VERSION,
    commit: (process.env.GIT_SHA ?? process.env.COMMIT_SHA ?? '').slice(0, 12),
    uptime: Math.round(process.uptime()),
    cases: caseCount(),
    store: process.env.STORE_DRIVER ?? 'json',
    storeOk,
    pendingWrites: pendingChanges(),
    ledgerPending: ledgerPending(),
    pubsub: pubsub.kind,
    pubsubOk: pubsub.healthy(),
  };
  // Docker/Caddy видят 503 и не пускают трафик в инстанс без базы.
  if (!storeOk) reply.status(503);
  return payload;
});

/** Публичный статус: только доступность, без денег и персональных данных. */
app.get('/api/status', async () => {
  const storeOk = await storeHealthy();
  const ledger = jobStates.get('ledger');
  const components: ServiceComponent[] = [
    { id: 'api', label: 'Сайт и API', state: 'ok', detail: 'отвечает на запросы' },
    {
      id: 'store',
      label: 'Профили и история',
      state: storeOk ? 'ok' : 'degraded',
      detail: storeOk ? 'чтение и запись в порядке' : 'хранилище недоступно, часть операций может не сохраниться',
    },
    {
      id: 'realtime',
      label: 'Живая лента и баттлы',
      state: pubsub.healthy() ? 'ok' : 'degraded',
      detail: pubsub.healthy() ? 'события доставляются' : 'канал событий переподключается',
    },
    {
      id: 'steam',
      label: 'Авторизация и Steam-боты',
      state: process.env.STEAM_REALM || DEV_LOGIN ? 'ok' : 'off',
      detail: process.env.STEAM_REALM
        ? 'Steam OpenID и P2P-выдача активны'
        : DEV_LOGIN
          ? '1-клик вход профиля и приём скинов активны'
          : 'ожидает подключения домена STEAM_REALM',
    },
    {
      id: 'ledger',
      label: 'Сверка леджера',
      state: ledger?.lastOk === false ? 'degraded' : 'ok',
      detail: ledger?.lastOk === false ? 'есть расхождение, идёт ручная сверка' : 'балансы сверяются автоматически',
    },
  ];
  const payload: PublicStatus = {
    ok: components.every((component) => component.state !== 'degraded'),
    checkedAt: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    version: PACKAGE_VERSION,
    components,
    note: 'Плановых работ нет. Если что-то не работает — напишите в поддержку из профиля.',
  };
  return payload;
});

/* ─────────────────────────── сессии ─────────────────────────── */

function secureEqual(leftValue: string, rightValue: string): boolean {
  const left = Buffer.from(leftValue);
  const right = Buffer.from(rightValue);
  return left.length === right.length && timingSafeEqual(left, right);
}

function requestSessionToken(req: {
  cookies?: Record<string, string | undefined>;
  headers?: Record<string, unknown>;
  query?: unknown;
}): string | undefined {
  const header = String(req.headers?.authorization ?? '');
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  // Превью-прокси может срезать Authorization и произвольные заголовки, поэтому
  // dev-предпросмотр умеет передать токен ещё и query-параметром. В проде
  // (DEV_LOGIN выключен) query-токен не принимается вовсе.
  const previewHeader = String(req.headers?.['x-bubs-token'] ?? '').trim();
  const previewToken = DEV_LOGIN ? previewHeader : '';
  const query = req.query && typeof req.query === 'object' ? (req.query as Record<string, unknown>) : {};
  const queryToken = DEV_LOGIN ? String(query.token ?? '').trim() : '';
  return bearer || previewToken || queryToken || req.cookies?.[SESSION_COOKIE];
}

/** Метаданные нового входа: только маска IP и UA, без токена. */
function sessionMeta(req: {
  ip?: string;
  headers?: Record<string, unknown>;
}): { ip: string | null; userAgent: string | null } {
  const agent = req.headers?.['user-agent'];
  return {
    // В БД и в UI попадает только маска: полный IP не нужен даже для «узнать устройство».
    ip: req.ip ? maskIp(req.ip) : null,
    userAgent: typeof agent === 'string' ? agent.slice(0, 300) : null,
  };
}

function currentUser(req: {
  cookies: Record<string, string | undefined>;
  headers?: Record<string, unknown>;
  query?: unknown;
}): User | null {
  return userBySession(requestSessionToken(req));
}

function requireUser(
  req: { cookies: Record<string, string | undefined> },
  reply: { status: (code: number) => { send: (body: unknown) => unknown } },
): User | null {
  const user = currentUser(req);
  if (!user) reply.status(401).send({ error: 'Нужен вход через Steam', code: 'unauthorized' });
  else if (user.blocked) {
    reply.status(403).send({ error: 'Аккаунт заблокирован — напишите в поддержку', code: 'blocked' });
    return null;
  }
  return user;
}

/**
 * Отдаём профиль без служебных сетевых полей: IP регистрации и последнего входа
 * не нужны браузеру и не должны утекать в JSON даже владельцу аккаунта.
 * serverSeedHash остаётся: он и так публичен по замыслу provably fair.
 */
function vipFor(user: User) {
  return vipView(user.depositedTotal, economy().vipBoost);
}

function publicUser(user: User) {
  const { regIp: _regIp, lastIp: _lastIp, crash: _crash, crashLast: _crashLast, ...visible } = user;
  const goalItem = user.goalItemId ? findTarget(user.goalItemId) : null;
  return { ...visible, vip: vipFor(user), goalItem };
}

/**
 * Вход для локальной разработки. В production его нет физически:
 * роут отвечает 404, если NODE_ENV=production или DEV_LOGIN не включён.
 */
const DEV_LOGIN = process.env.NODE_ENV !== 'production' && process.env.DEV_LOGIN === 'on';
/**
 * Предпросмотр владельца: первый заход в браузере сразу создаёт/открывает
 * тестовый профиль с подтверждённым 18+ и большим балансом. Только dev:
 * флаг работает лишь вместе с DEV_LOGIN и не существует в production.
 */
const DEV_AUTO_LOGIN = DEV_LOGIN && process.env.DEV_AUTO_LOGIN === 'on';
const DEV_PREVIEW_STEAM_ID = 'dev-preview-owner';
const DEV_PREVIEW_NAME = process.env.DEV_AUTO_LOGIN_NAME ?? 'Vortex · CS2';
// Баланс предпросмотра всегда <= подтверждённых депозитов: разница — это уже
// потраченный на кейсы оборот, а не необеспеченные обязательства. Раньше
// 1 000 000 ₽ баланса при 250 000 ₽ депозитов создавали −750 000 ₽ фантомного
// долга в кассе владельца на старте. Теперь касса сходится с леджером.
const DEV_PREVIEW_BALANCE = Number(process.env.DEV_AUTO_LOGIN_BALANCE ?? 48_500);
const DEV_PREVIEW_DEPOSITS = Number(process.env.DEV_AUTO_LOGIN_DEPOSITS ?? 50_000);
/** Совпадение IP с партнёром — на ручную проверку. `off` оставляет только self-click. */
const REFERRAL_IP_GUARD = process.env.REFERRAL_IP_GUARD !== 'off';

app.get('/api/auth/dev/available', async () => ({ available: DEV_LOGIN, auto: DEV_AUTO_LOGIN }));

/**
 * Доливает баланс предпросмотра ровно до канонической отметки — не больше.
 * Раньше `applyBalance(user, DEV_PREVIEW_BALANCE, ...)` доливал полную сумму
 * поверх остатка и раздувал баланс фантомными деньгами. Теперь доливается
 * только недостающая дельта, и леджер остаётся сверенным.
 */
function topUpPreviewBalance(user: User): boolean {
  const target = Math.round(DEV_PREVIEW_BALANCE);
  if (user.balance >= target) return false;
  applyBalance(user, target - user.balance, 'bonus', 'пополнение предпросмотра');
  return true;
}

/**
 * Синхронизирует канонический профиль предпросмотра владельца после зачистки
 * клонов: депозиты и баланс приводятся к константам, чтобы касса, леджер и
 * P&L сходились бит-в-бит. Вызывается на старте и в `/api/admin/cleanup-smoke`.
 */
function reconcilePreviewOwnerAccount(): {
  found: boolean;
  balanceRub: number;
  depositsRub: number;
  corrected: boolean;
} {
  const owner = userBySteamId(DEV_PREVIEW_STEAM_ID);
  if (!owner) {
    return { found: false, balanceRub: 0, depositsRub: 0, corrected: false };
  }
  let corrected = false;
  // Мигрируем имя владельца предпросмотра к каноническому (исторически был
  // 'bubs_preview' — приводим к текущему DEV_PREVIEW_NAME, чтобы purge ловил
  // оставшихся клонов со старым именем, а не канонического владельца).
  if (owner.name !== DEV_PREVIEW_NAME) {
    owner.name = DEV_PREVIEW_NAME;
    corrected = true;
  }
  const targetDeposits = Math.round(DEV_PREVIEW_DEPOSITS);
  if (Math.round(owner.depositedTotal) !== targetDeposits) {
    owner.depositedTotal = targetDeposits;
    corrected = true;
  }
  owner.ageConfirmedAt ||= new Date().toISOString();
  // Баланс приводится к константе через applyBalance с корректирующей дельтой —
  // любая фантомная сумма (остаток от клонов или старого 1 000 000 ₽) списывается,
  // недостача доливается. Леджер получает одну сверочную строку и остаётся чистым.
  const targetBalance = Math.round(DEV_PREVIEW_BALANCE);
  const delta = targetBalance - Math.round(owner.balance);
  if (delta !== 0) {
    applyBalance(owner, delta, 'adjust', 'сверка предпросмотра');
    corrected = true;
  }
  if (corrected) updateUser(owner);
  return { found: true, balanceRub: owner.balance, depositsRub: owner.depositedTotal, corrected };
}

if (DEV_AUTO_LOGIN) {
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (
      path.startsWith('/api/') ||
      path.startsWith('/auth/') ||
      path === '/overlay' ||
      path.includes('.') ||
      !String(req.headers.accept ?? '').includes('text/html') ||
      currentUser(req)
    ) {
      return;
    }
    let user = userBySteamId(DEV_PREVIEW_STEAM_ID);
    if (!user) {
      user = createUser({
        name: DEV_PREVIEW_NAME,
        steamId: DEV_PREVIEW_STEAM_ID,
        balance: DEV_PREVIEW_BALANCE,
        regIp: req.ip,
      });
      user.ageConfirmedAt = new Date().toISOString();
      user.depositedTotal = Math.max(user.depositedTotal, DEV_PREVIEW_DEPOSITS);
      user.lastIp = req.ip;
      updateUser(user);
    } else {
      topUpPreviewBalance(user);
      user.ageConfirmedAt ||= new Date().toISOString();
      user.depositedTotal = Math.max(user.depositedTotal, DEV_PREVIEW_DEPOSITS);
      updateUser(user);
    }
    const token = createSession(user.id, sessionMeta(req));
    await flushNow();
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: req.protocol === 'https',
      maxAge: SESSION_TTL_SECONDS,
    });
  });
}

app.post('/api/auth/dev', async (req, reply) => {
  if (!DEV_LOGIN) return reply.status(404).send({ error: 'Не найдено', code: 'not_found' });
  counters.logins += 1;
  if (limited(`ip:${req.ip}`, 30, 600_000)) {
    return reply.status(429).send({ error: 'Слишком много dev-профилей с одного адреса', code: 'rate_limited' });
  }
  const body = (req.body ?? {}) as { name?: string; preview?: boolean };
  const viewer = currentUser(req);
  const candidate = userByRefCode(String(req.cookies[REF_COOKIE] ?? ''));
  const guard = referralGuard({
    sessionUserId: viewer?.id,
    referrerId: candidate?.id,
    inviteeIp: req.ip,
    referrerRegIp: candidate?.regIp,
    referrerLastIp: candidate?.lastIp,
  });
  const referrer = guard.action === 'ignore' ? null : candidate;
  const review = guard.action === 'hold' && REFERRAL_IP_GUARD ? 'same_ip' : null;
  const preview = DEV_AUTO_LOGIN && body.preview === true;
  const previewUser = preview ? userBySteamId(DEV_PREVIEW_STEAM_ID) : null;
  const user = previewUser ?? createUser({
    name: typeof body.name === 'string' ? body.name : preview ? DEV_PREVIEW_NAME : undefined,
    steamId: preview ? DEV_PREVIEW_STEAM_ID : undefined,
    balance: Number(process.env.DEV_LOGIN_BALANCE ?? (preview ? DEV_PREVIEW_BALANCE : 5000)),
    referredBy: referrer?.id ?? null,
    refSource: referrer ? normalizeReferralSource(req.cookies[REF_SOURCE_COOKIE], 'direct') : null,
    referralReview: review,
    regIp: req.ip,
  });
  user.lastIp = req.ip;
  if (preview) {
    if (previewUser) topUpPreviewBalance(user);
    user.ageConfirmedAt ||= new Date().toISOString();
    user.depositedTotal = Math.max(user.depositedTotal, DEV_PREVIEW_DEPOSITS);
  }
  updateUser(user);
  if (review) {
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: 'system',
      action: 'referral_hold',
      target: `${user.name} (${user.id.slice(0, 8)})`,
      detail: `совпал IP с партнёром ${referrer?.refCode ?? '—'} · комиссия ждёт проверки`,
    });
  }
  if (!previewUser) grantWelcomeBonus(user);
  dropSession(requestSessionToken(req));
  const token = createSession(user.id, sessionMeta(req));
  // Сессия должна лежать в общей БД до ответа: на неё может прийти запрос на другую реплику.
  await flushNow();
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    maxAge: SESSION_TTL_SECONDS,
  });
  return { user: publicUser(user), token };
});

app.post('/api/auth/logout', async (req, reply) => {
  dropSession(requestSessionToken(req));
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  return { ok: true };
});

/** Выйти везде: токены на других устройствах перестают работать, а не просто «удаляется cookie». */
app.post('/api/me/logout-all', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const dropped = dropUserSessions(user.id);
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: user.name,
    action: 'sessions_revoked',
    target: user.id.slice(0, 8),
    detail: `закрыто сессий: ${dropped}`,
  });
  return { ok: true, dropped };
});

/** Центр сессий: владелец видит свои входы и может закрыть лишние, не меняя пароль Steam. */
app.get('/api/me/sessions', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const token = requestSessionToken(req);
  return { sessions: userSessionViews(user.id, token), limit: 20 };
});

app.post('/api/me/sessions/:id/revoke', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = req.params as { id: string };
  const token = requestSessionToken(req);
  const current = userSessionViews(user.id, token).find((entry) => entry.id === id);
  if (current?.current) {
    return reply.status(400).send({ error: 'Это текущий вход. Для выхода используйте кнопку «Выйти».', code: 'current_session' });
  }
  if (!revokeUserSessionById(user.id, id, token)) {
    return reply.status(404).send({ error: 'Вход уже закрыт или не найден', code: 'not_found' });
  }
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: user.name,
    action: 'session_revoked',
    target: user.id.slice(0, 8),
    detail: `устройство ${current?.device ?? 'неизвестно'} · ${current?.ipMasked ?? 'адрес скрыт'}`,
  });
  return { ok: true, sessions: userSessionViews(user.id, token) };
});

/**
 * Реальный Steam OpenID 2.0. Работает на VPS с публичным доменом:
 * STEAM_REALM=https://bubsdrop.fan обязателен, иначе Steam не подтвердит return_to.
 */
app.get('/auth/steam', async (req, reply) => {
  const realm = process.env.STEAM_REALM;
  if (limited(`steam-start:${req.ip}`, 30, 60_000)) {
    return reply.status(429).type('text/html; charset=utf-8').send('Слишком много попыток входа. Подождите минуту.');
  }
  if (!realm) {
    if (DEV_LOGIN) {
      let user = userBySteamId(DEV_PREVIEW_STEAM_ID);
      if (!user) {
        user = createUser({
          name: DEV_PREVIEW_NAME,
          steamId: DEV_PREVIEW_STEAM_ID,
          balance: DEV_PREVIEW_BALANCE,
          regIp: req.ip,
        });
      } else {
        topUpPreviewBalance(user);
      }
      user.ageConfirmedAt ||= new Date().toISOString();
      user.depositedTotal = Math.max(user.depositedTotal, DEV_PREVIEW_DEPOSITS);
      user.lastIp = req.ip;
      updateUser(user);
      const token = createSession(user.id, sessionMeta(req));
      await flushNow();
      reply.setCookie(SESSION_COOKIE, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: req.protocol === 'https',
        maxAge: SESSION_TTL_SECONDS,
      });
      return reply.redirect('/');
    }
    return reply
      .status(501)
      .type('text/html; charset=utf-8')
      .send(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>Вход через Steam</title>
<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#0b0c10;color:#f6f2e9;font:16px/1.6 system-ui;padding:24px">
<div style="max-width:520px">
  <h1 style="font-size:22px;margin:0 0 8px">Подключение Steam OpenID</h1>
  <p style="color:#8e8b83;margin:0 0 16px">Укажите домен площадки в <code>STEAM_REALM</code> для боевого редиректа Steam.</p>
  <a href="/" style="display:inline-block;background:#ff3d6e;color:#2a0b12;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:6px">Вернуться к кейсам</a>
</div></body></html>`);
  }
  // state защищает от login CSRF: чужой OpenID-ответ не залогинит жертву в аккаунт атакующего.
  const state = randomUUID().replace(/-/g, '');
  reply.setCookie(STEAM_STATE_COOKIE, state, {
    path: '/auth/steam',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    maxAge: 10 * 60,
  });
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${realm}/auth/steam/callback?state=${state}`,
    'openid.realm': realm,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  return reply.redirect(`${STEAM_OPENID_BASE}/openid/login?${params}`);
});

app.get('/auth/steam/callback', async (req, reply) => {
  const query = req.query as Record<string, string>;
  const expectedState = req.cookies?.[STEAM_STATE_COOKIE] ?? '';
  reply.clearCookie(STEAM_STATE_COOKIE, { path: '/auth/steam' });
  if (limited(`steam-callback:${req.ip}`, 20, 60_000)) return reply.redirect('/?auth=slow');
  if (!expectedState || !secureEqual(expectedState, String(query.state ?? ''))) {
    return reply.redirect('/?auth=failed');
  }
  const claimed = query['openid.claimed_id'] ?? '';
  const match = claimed.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
  if (!match) return reply.redirect('/?auth=failed');

  const verify = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith('openid.')) verify.set(key, value);
  }
  verify.set('openid.mode', 'check_authentication');

  try {
    const response = await fetch(`${STEAM_OPENID_BASE}/openid/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: verify,
    });
    const text = await response.text();
    if (!/is_valid\s*:\s*true/i.test(text)) {
      return reply.redirect('/?auth=failed');
    }
  } catch (error) {
    app.log.error(error);
    return reply.redirect('/?auth=unreachable');
  }

  const steamId = match[1];
  counters.logins += 1;
  let user = userBySteamId(steamId);
  if (!user) {
    const viewer = currentUser(req);
    const candidate = userByRefCode(String(req.cookies[REF_COOKIE] ?? ''));
    const guard = referralGuard({
      sessionUserId: viewer?.id,
      referrerId: candidate?.id,
      inviteeIp: req.ip,
      referrerRegIp: candidate?.regIp,
      referrerLastIp: candidate?.lastIp,
    });
    const referrer = guard.action === 'ignore' ? null : candidate;
    const review = guard.action === 'hold' && REFERRAL_IP_GUARD ? 'same_ip' : null;
    user = createUser({
      steamId,
      name: `Steam ${steamId.slice(-4)}`,
      balance: 0,
      referredBy: referrer?.id ?? null,
      refSource: referrer ? normalizeReferralSource(req.cookies[REF_SOURCE_COOKIE], 'direct') : null,
      referralReview: review,
      regIp: req.ip,
    });
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: 'system',
      action: review ? 'referral_hold' : 'user_created',
      target: `${user.name} (${steamId})`,
      detail: review
        ? `вход через Steam · совпал IP с партнёром ${referrer?.refCode ?? '—'} · комиссия ждёт проверки`
        : 'вход через Steam OpenID',
    });
    grantWelcomeBonus(user);
  }

  const apiKey = process.env.STEAM_API_KEY;
  if (apiKey) {
    try {
      const response = await fetch(
        `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(apiKey)}&steamids=${steamId}`,
        { signal: AbortSignal.timeout(4000) },
      );
      if (response.ok) {
        const data = (await response.json()) as {
          response?: { players?: { personaname?: string; avatarfull?: string }[] };
        };
        const player = data.response?.players?.[0];
        if (player?.personaname) user.name = player.personaname.slice(0, 28);
        if (player?.avatarfull) user.avatar = player.avatarfull;
        updateUser(user);
      }
    } catch (error) {
      app.log.warn({ err: error }, 'Steam profile fetch failed');
    }
  }

  user.lastIp = req.ip;
  updateUser(user);
  // Ротация сессии: старый токен не должен пережить новый вход.
  dropSession(req.cookies?.[SESSION_COOKIE]);
  const token = createSession(user.id, sessionMeta(req));
  await flushNow();
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    maxAge: SESSION_TTL_SECONDS,
  });
  return reply.redirect('/');
});

/**
 * Публичные чтения с ETag: браузер и CDN не тянут один и тот же JSON заново.
 * Ответ 304 отдаём только при точном совпадении тега — данные каталога меняются лишь при рестарте.
 */
/** gzip публичных JSON: сжимаем один раз на тег, а не на каждый запрос (иначе минус 2× rps). */
const gzipCache = new Map<string, Buffer>();
const GZIP_CACHE_LIMIT = 64;

function sendCached(
  req: { headers: Record<string, unknown> },
  reply: {
    header: (name: string, value: string) => unknown;
    status: (code: number) => { send: (body?: unknown) => unknown };
    type: (value: string) => { send: (body?: unknown) => unknown };
  },
  body: unknown,
  maxAge: number,
): unknown {
  const json = JSON.stringify(body);
  const tag = `"${createHash('sha1').update(json).digest('base64url').slice(0, 22)}"`;
  reply.header('etag', tag);
  reply.header('cache-control', `public, max-age=${maxAge}, stale-while-revalidate=${maxAge * 3}`);
  reply.header('vary', 'accept-encoding');
  const incoming = String(req.headers['if-none-match'] ?? '');
  if (incoming && incoming.split(',').some((value) => value.trim() === tag)) {
    return reply.status(304).send();
  }
  const wantsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''));
  if (!wantsGzip) return reply.type('application/json; charset=utf-8').send(json);

  let compressed = gzipCache.get(tag);
  if (!compressed) {
    compressed = gzipSync(Buffer.from(json), { level: 6 });
    if (gzipCache.size >= GZIP_CACHE_LIMIT) gzipCache.clear();
    gzipCache.set(tag, compressed);
  }
  reply.header('content-encoding', 'gzip');
  reply.header('content-length', String(compressed.length));
  return reply.type('application/json; charset=utf-8').send(compressed);
}

/* ─────────────────────────── каталог ─────────────────────────── */

app.get('/api/cases', async (req, reply) => {
  const { q, sort } = req.query as { q?: string; sort?: string };
  const flashSchedule = currentFlashSchedule();
  const flashByCase = new Map(flashSchedule.deals.map((deal) => [deal.caseId, deal]));
  let cases = listCases(priceResolver).map((entry) => {
    const flash = flashByCase.get(entry.id);
    return {
      ...entry,
      price: flash ? flash.newPrice : entry.price,
      custom: entry.id.startsWith('custom-'),
      flash: flash
        ? { oldPrice: flash.oldPrice, discountPct: flash.discountPct, endsAt: flash.endsAt }
        : null,
    };
  });
  if (q) {
    const needle = q.toLowerCase();
    cases = cases.filter((c) => c.name.toLowerCase().includes(needle));
  }
  if (sort === 'cheap') cases = cases.sort((a, b) => a.price - b.price);
  if (sort === 'rich') cases = cases.sort((a, b) => b.topItem.price - a.topItem.price);
  if (sort === 'new') cases = cases.sort((a, b) => b.released.localeCompare(a.released));
  return sendCached(req, reply, { cases, flash: flashSchedule }, 30);
});

app.get('/api/flash-sales', async () => currentFlashSchedule());

app.get('/api/cases/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  const found: CaseDetails | null = getCase(id, priceResolver);
  if (!found) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  const flash = activeFlashDealFor(id);
  const enriched: CaseDetails = flash
    ? {
        ...found,
        price: flash.newPrice,
        houseEdge: Math.max(0, Math.round((1 - found.ev / flash.newPrice) * 1000) / 10),
        custom: found.id.startsWith('custom-'),
        flash: { oldPrice: flash.oldPrice, discountPct: flash.discountPct, endsAt: flash.endsAt },
      }
    : { ...found, custom: found.id.startsWith('custom-'), flash: null };
  return sendCached(req, reply, enriched, 60);
});

app.get('/api/stats', async (req, reply) =>
  sendCached(req, reply, {
  cases: caseCount(),
  items: itemCount(),
  drops: feedSnapshot(40).length,
  uptime: Math.round(process.uptime()),
  prices: priceSource,
  currency: CURRENCY,
  upgrade: { edge: economy().upgradeEdge, minChance: UPGRADE_MIN_CHANCE, maxChance: UPGRADE_MAX_CHANCE },
  mines: { edge: economy().minesEdge, rtp: 1 - economy().minesEdge, minStake: MINES.minStake, maxStake: MINES.maxStake },
  plinko: { edge: economy().plinkoEdge, rtp: 1 - economy().plinkoEdge, minStake: PLINKO.minStake, maxStake: PLINKO.maxStake, rows: PLINKO.rows },
  dice: { edge: economy().diceEdge, rtp: 1 - economy().diceEdge, minStake: DICE.minStake, maxStake: DICE.maxStake, minChance: DICE.minChance, maxChance: DICE.maxChance },
  crash: { edge: economy().crashEdge, rtp: 1 - economy().crashEdge, minStake: CRASH.minStake, maxStake: CRASH.maxStake, maxMultiplier: CRASH.maxMultiplier },
  wheel: { edge: economy().wheelEdge, rtp: Math.round(wheelBaseRtp(wheelSegments(economy().wheelEdge)) * 10_000) / 10_000, minStake: WHEEL.minStake, maxStake: WHEEL.maxStake },
  depositBonus: { percent: economy().depositBonusPercent, max: economy().depositBonusMax },
  economy: publicEconomy(economy()),
  rewards: {
    rakebackPercent: economy().rakebackPercent,
    levelReward: economy().levelReward,
    questsPerDay: 3,
  },
  referral: {
    percent: economy().referralPercent,
    l2Percent: economy().referralL2Percent,
    partnerTiers: PARTNER_TIERS,
  },
  vip: { boost: economy().vipBoost, tiers: vipTiers(economy().vipBoost) },
  payments: {
    provider: paymentsConfigured() ? 'yookassa' : cryptopayConfigured() ? 'cryptopay' : 'yookassa',
    configured: paymentsConfigured() || cryptopayConfigured(),
    currency: 'RUB',
    min: 100,
    max: 50_000,
    providers: [
      { id: 'yookassa', configured: paymentsConfigured(), label: 'Карты и СБП' },
      {
        id: 'cryptopay',
        configured: cryptopayConfigured(),
        label: 'USDT TRC-20',
        asset: cryptopayAsset(),
        rubPerUnit: cryptopayRate(),
      },
    ],
  },
  payout: (() => {
    const eta = payoutEtaNow();
    return {
      etaHours: eta.effectiveHours,
      source: eta.source,
      medianHours: eta.medianHours,
      sample: eta.sample,
      minValue: WITHDRAW_MIN,
    };
  })(),
  steam: { login: Boolean(process.env.STEAM_REALM), deposits: true, apiKey: Boolean(process.env.STEAM_API_KEY) },
  devLogin: DEV_LOGIN,
  }, 10));

/* ─────────────────────────── витрина апгрейда ─────────────────────────── */

app.get('/api/items', async (req, reply) => {
  const query = req.query as { q?: string; min?: string; max?: string; limit?: string; offset?: string };
  const data = searchTargets({
    q: query.q,
    min: query.min ? Number(query.min) : undefined,
    max: query.max ? Number(query.max) : undefined,
    limit: query.limit ? Number(query.limit) : undefined,
    offset: query.offset ? Number(query.offset) : undefined,
  });
  return sendCached(req, reply, { ...data, prices: priceSource }, 120);
});

app.get('/api/items/:id', async (req, reply) => {
  const item = findTarget((req.params as { id: string }).id);
  if (!item) return reply.status(404).send({ error: 'Предмет не найден', code: 'not_found' });
  return { item };
});

app.get('/api/items/nearest', async (req, reply) => {
  const { price } = req.query as { price?: string };
  const value = Number(price);
  if (!Number.isFinite(value) || value <= 0) {
    return reply.status(400).send({ error: 'Нужна цена', code: 'bad_price' });
  }
  const item = nearestTarget(value);
  return item ? { item } : reply.status(404).send({ error: 'Каталог пуст', code: 'empty' });
});

/* ─────────────────────────── пользователь ─────────────────────────── */

app.get('/api/me', async (req, reply) => {
  const user = currentUser(req);
  if (!user) return reply.status(401).send({ error: 'Гость', code: 'unauthorized' });
  return { user: publicUser(user) };
});

/**
 * Кошелёк игрока: одна выдача вместо трёх запросов. Показывает не «сколько
 * выпало», а сколько осталось: дропы, продажи, бонусы и ставки. Только свои
 * данные, без чужих сумм.
 */
app.get('/api/me/wallet', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const now = new Date();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const today = { stakes: 0, drops: 0, bonus: 0, sales: 0, deposits: 0, opens: 0 };
  for (const entry of user.ledger) {
    const at = new Date(entry.at).getTime();
    if (!Number.isFinite(at) || at < start.getTime() || at > now.getTime()) continue;
    if ((entry.kind === 'purchase' || entry.kind === 'battle' || entry.kind === 'game') && entry.amount < 0) {
      today.stakes += -entry.amount;
    } else if (entry.kind === 'bonus' && entry.amount > 0 && entry.note !== 'стартовый баланс' && entry.note !== 'пополнение предпросмотра') {
      today.bonus += entry.amount;
    } else if (entry.kind === 'sale' && entry.amount > 0) {
      today.sales += entry.amount;
    } else if (entry.kind === 'deposit' && entry.amount > 0) {
      today.deposits += entry.amount;
    }
  }
  for (const entry of user.history) {
    if (!['open', 'upgrade', 'contract', 'battle', 'mines', 'plinko', 'dice', 'wheel', 'crash'].includes(entry.kind)) continue;
    const at = new Date(entry.at).getTime();
    if (!Number.isFinite(at) || at < start.getTime() || at > now.getTime()) continue;
    if (entry.value > 0) today.drops += entry.value;
    if (entry.kind === 'open') today.opens += 1;
  }
  const withdrawn = user.withdrawals
    .filter((request) => request.status === 'done' || request.status === 'sent')
    .reduce((sum, request) => sum + withdrawalValue(request), 0);
  const soldValue = user.stats.soldValue ?? 0;
  const soldPayout = user.stats.soldPayout ?? 0;
  // При обмене предметов (апгрейд, контракт, обменник) входные скины сгорают,
  // поэтому вычитаем сожжённую стоимость из начисленных выигрышей.
  const exchangeBurned = (user.stats.modes?.upgrade?.stake ?? 0) + (user.stats.modes?.contract?.stake ?? 0);
  const realized = user.stats.won - exchangeBurned - soldValue + soldPayout;
  const payout = payoutEtaNow();
  return {
    balance: Math.round(user.balance),
    inventory: { count: user.inventory.length, value: Math.round(inventoryValueOf(user)) },
    lifetime: {
      deposited: Math.round(user.depositedTotal),
      withdrawn: Math.round(withdrawn),
      spent: Math.round(user.stats.spent),
      won: Math.round(user.stats.won),
      soldValue: Math.round(soldValue),
      soldPayout: Math.round(soldPayout),
      bonus: Math.round(user.stats.bonusValue ?? 0),
      realized: Math.round(realized),
      net: Math.round(realized - user.stats.spent),
    },
    today: {
      stakes: Math.round(today.stakes),
      drops: Math.round(today.drops),
      bonus: Math.round(today.bonus),
      sales: Math.round(today.sales),
      deposits: Math.round(today.deposits),
      opens: today.opens,
      net: Math.round(today.drops + today.bonus - today.stakes),
    },
    limits: user.limits,
    payout: {
      etaHours: payout.effectiveHours,
      source: payout.source,
      medianHours: payout.medianHours,
      sample: payout.sample,
    },
  };
});

/** Включение публичной витрины — только сам игрок, с записью в аудит. */
app.post('/api/me/public-profile', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  const { enabled } = (req.body ?? {}) as { enabled?: unknown };
  if (typeof enabled !== 'boolean') {
    return reply.status(400).send({ error: 'Нужно enabled: true или false', code: 'bad_request' });
  }
  if (enabled === Boolean(user.publicProfile)) {
    return { ok: true, publicProfile: Boolean(user.publicProfile) };
  }
  user.publicProfile = enabled;
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: user.name,
    action: enabled ? 'public_profile_on' : 'public_profile_off',
    target: `${user.name} (${user.id.slice(0, 8)})`,
    detail: enabled ? 'витрина профиля открыта' : 'витрина профиля закрыта',
  });
  return { ok: true, publicProfile: enabled };
});

function publicProfilePayload(user: User): PublicProfileView {
  const facts: AchievementFacts = {
    opens: user.stats.opened,
    best: user.stats.best,
    upgrades: user.stats.upgrades,
    contracts: user.stats.contracts,
    battles: playerStat(user, 'battles'),
    sales: playerStat(user, 'sales'),
    depositedTotal: user.depositedTotal,
    inventoryCount: user.inventory.length,
    creditedInvites: referralOverview(user).credited,
    level: levelProgress(user.xp).level,
    dailyStreak: dailyClaimStreak(user.freeCaseLog ?? []),
  };
  const achievements = achievementViews(facts);
  const next = nextAchievement(achievements);
  const drops = [...user.inventory]
    .sort((a, b) => b.item.price - a.item.price || b.obtainedAt.localeCompare(a.obtainedAt))
    .slice(0, 6)
    .map((entry) => ({
      uid: entry.uid,
      caseName: entry.caseName,
      obtainedAt: entry.obtainedAt,
      item: entry.item,
    }));
  return {
    id: user.id,
    name: user.name,
    avatar: user.avatar,
    createdAt: user.createdAt ?? null,
    level: levelProgress(user.xp).level,
    vip: vipFor(user),
    stats: {
      opened: user.stats.opened,
      won: user.stats.won,
      best: user.stats.best,
      upgrades: user.stats.upgrades,
      contracts: user.stats.contracts,
      inventoryCount: user.inventory.length,
      inventoryValue: Math.round(inventoryValueOf(user)),
    },
    achievements: {
      unlocked: achievements.filter((entry) => entry.unlocked).length,
      total: achievements.length,
      next: next
        ? { title: next.title, description: next.description, progress: Math.round(next.progress * 100) / 100 }
        : null,
    },
    drops,
  };
}

app.get('/api/public/users/:id', async (req, reply) => {
  if (limited(`public-profile:${req.ip}`, 120, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const user = userById((req.params as { id: string }).id);
  if (!user || user.blocked || !user.publicProfile || !user.ageConfirmedAt) {
    return reply.status(404).send({ error: 'Витрина закрыта', code: 'not_found' });
  }
  return publicProfilePayload(user);
});

/**
 * Достижения и данные для нового профиля. Отдаём только то, что уже есть в
 * профиле и истории: без новых таблиц и без права «дорисовать» себе ачивку.
 */
app.get('/api/me/achievements', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const referral = referralOverview(user);
  const facts: AchievementFacts = {
    opens: user.stats.opened,
    best: user.stats.best,
    upgrades: user.stats.upgrades,
    contracts: user.stats.contracts,
    battles: playerStat(user, 'battles'),
    sales: playerStat(user, 'sales'),
    depositedTotal: user.depositedTotal,
    inventoryCount: user.inventory.length,
    creditedInvites: referral.credited,
    level: levelProgress(user.xp).level,
    dailyStreak: dailyClaimStreak(user.freeCaseLog ?? []),
  };
  const achievements = achievementViews(facts);
  return {
    achievements,
    unlocked: achievements.filter((entry) => entry.unlocked).length,
    total: achievements.length,
    next: nextAchievement(achievements),
    facts: {
      ...facts,
      inventoryValue: inventoryValueOf(user),
      bonusReceived: bonusReceivedOf(user),
      dailyClaims: (user.freeCaseLog ?? []).length,
      lastDailyAt: user.freeCaseLog?.[0]?.at ?? null,
      streakReward: streakStatus(user),
    },
  };
});

/** VIP-клуб: текущий статус, все уровни и эффективные прибавки одним запросом. */
app.get('/api/me/vip', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const cfg = economy();
  return {
    ...vipFor(user),
    tiers: vipTiers(cfg.vipBoost),
    rakebackPercent: vipRakebackPercent(cfg.rakebackPercent, user.depositedTotal, cfg.vipBoost),
    dailyAmount: vipDailyAmount(cfg.dailyBonus, user.depositedTotal, cfg.vipBoost),
  };
});

/**
 * Подтверждение возраста. Отказ — не ошибка: сессия закрывается, аккаунт остаётся,
 * но играть и пополнять нельзя (все такие маршруты проверяют `ageConfirmedAt`).
 */
app.post('/api/me/age', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const adult = Boolean((req.body as { adult?: boolean } | null)?.adult);
  if (!adult) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) dropSession(token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true, adult: false };
  }
  if (!user.ageConfirmedAt) {
    user.ageConfirmedAt = new Date().toISOString();
    updateUser(user);
    addAudit({
      id: randomUUID(),
      at: user.ageConfirmedAt,
      actor: user.name,
      action: 'age_confirmed',
      target: user.id.slice(0, 8),
      detail: 'подтверждение 18+',
    });
  }
  return { ok: true, adult: true, ageConfirmedAt: user.ageConfirmedAt };
});

app.get('/api/me/export.csv', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const escape = (value: string | number | undefined) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const lines = ['дата;операция;сумма;остаток;комментарий'];
  for (const entry of [...user.ledger].reverse()) {
    lines.push(
      [entry.at, entry.kind, entry.amount, entry.balanceAfter, entry.note ?? entry.ref ?? ''].map(escape).join(';'),
    );
  }
  reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', 'attachment; filename="bubs-operations.csv"');
  return `\uFEFF${lines.join('\r\n')}`;
});

app.get('/api/notifications', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  return {
    notifications: user.notifications ?? [],
    unread: (user.notifications ?? []).filter((item) => !item.read).length,
  };
});

app.post('/api/notifications/read', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = (req.body ?? {}) as { id?: string };
  let changed = 0;
  for (const item of user.notifications ?? []) {
    if ((!id || item.id === id) && !item.read) {
      item.read = true;
      changed += 1;
    }
  }
  updateUser(user);
  return { ok: true, changed };
});

type ReferralSourceClick = { clicks: number; lastAt: string };
type ReferralClick = {
  clicks: number;
  lastAt: string;
  /** Разбивка по UTM-меткам: партнёр видит, какой канал реально приводит людей. */
  sources?: Record<string, ReferralSourceClick>;
};

/** Клики по партнёрским ссылкам: без них нельзя посчитать конверсию партнёра. */
function referralClicks(): Record<string, ReferralClick> {
  return getSetting<Record<string, ReferralClick>>('referral_clicks') ?? {};
}

/** Всё, что нужно партнёрскому дашборду: клики по каналам, регистрации, депозиты, комиссии. */
function referralOverview(user: User) {
  const cfg = economy();
  const everyone = allUsers();
  const invitedUsers = everyone
    .filter((entry) => entry.referredBy === user.id)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const invitedIds = new Set(invitedUsers.map((entry) => entry.id));
  const level2 = everyone.filter((entry) => entry.referredBy && invitedIds.has(entry.referredBy)).length;
  const creditedUsers = invitedUsers.filter((entry) => entry.referralCredited);
  const clickRow = referralClicks()[user.refCode] ?? { clicks: 0, lastAt: '' };
  const sources = new Map<string, { clicks: number; signups: number; credited: number; lastAt: string }>();
  const sourceClicks = clickRow.sources ?? {};
  let clickSum = 0;
  for (const [source, row] of Object.entries(sourceClicks)) {
    clickSum += row.clicks;
    sources.set(source, { clicks: row.clicks, signups: 0, credited: 0, lastAt: row.lastAt });
  }
  // Клики до появления UTM-разбивки не теряем: относим остаток к direct.
  if (clickRow.clicks > clickSum) {
    const direct = sources.get('direct') ?? { clicks: 0, signups: 0, credited: 0, lastAt: clickRow.lastAt };
    direct.clicks += clickRow.clicks - clickSum;
    sources.set('direct', direct);
  }
  for (const invited of invitedUsers) {
    const source = normalizeReferralSource(invited.refSource, 'direct');
    const row = sources.get(source) ?? { clicks: 0, signups: 0, credited: 0, lastAt: '' };
    row.signups += 1;
    if (invited.referralCredited) row.credited += 1;
    if (invited.createdAt && invited.createdAt > row.lastAt) row.lastAt = invited.createdAt;
    sources.set(source, row);
  }
  const sourceRows = [...sources.entries()]
    .map(([source, row]) => ({
      source,
      ...row,
      conversion: row.clicks > 0 ? Math.round((row.credited / row.clicks) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.credited - a.credited || a.source.localeCompare(b.source));

  const referrals = user.ledger
    .filter((entry) => entry.kind === 'referral' && entry.amount > 0)
    .sort((a, b) => b.at.localeCompare(a.at));
  const monthAgo = Date.now() - 30 * 86_400_000;
  const clawbacks30d = user.ledger
    .filter(
      (entry) =>
        entry.kind === 'adjust' &&
        entry.amount < 0 &&
        (entry.note ?? '').includes('клоубэк комиссии') &&
        new Date(entry.at).getTime() >= monthAgo,
    )
    .reduce((sum, entry) => sum + Math.abs(entry.amount), 0);
  const earned30d = Math.max(
    0,
    referrals
      .filter((entry) => new Date(entry.at).getTime() >= monthAgo)
      .reduce((sum, entry) => sum + entry.amount, 0) - clawbacks30d,
  );
  const level2Clawed = (user.referralPayouts ?? [])
    .filter((payout) => payout.level === 2 && payout.status === 'clawed' && payout.paidAt)
    .reduce((sum, payout) => sum + payout.amount, 0);
  const level2Earned = Math.max(
    0,
    referrals
      .filter((entry) => (entry.note ?? '').includes('2-го уровня'))
      .reduce((sum, entry) => sum + entry.amount, 0) - level2Clawed,
  );
  const partner = partnerView(cfg.referralPercent, creditedUsers.length);
  const pendingPayouts = (user.referralPayouts ?? []).filter((payout) => payout.status === 'pending');
  const pending = pendingPayouts.reduce((sum, payout) => sum + payout.amount, 0);
  const nextPayoutAt = pendingPayouts
    .map((payout) => payout.availableAt)
    .sort()
    .at(0) ?? null;

  return {
    code: user.refCode,
    earned: user.referralEarned,
    pending,
    pendingCount: pendingPayouts.length,
    nextPayoutAt,
    holdDays: REFERRAL_HOLD_DAYS,
    earned30d,
    level2Earned,
    directEarned: Math.max(0, user.referralEarned - level2Earned),
    invited: invitedUsers.length,
    credited: creditedUsers.length,
    clicks: clickRow.clicks,
    lastClickAt: clickRow.lastAt || null,
    level2,
    basePercent: cfg.referralPercent,
    l2Percent: cfg.referralL2Percent,
    partner,
    sources: sourceRows,
    commissions: referrals.slice(0, 12).map((entry) => ({
      id: entry.id,
      amount: entry.amount,
      note: entry.note,
      at: entry.at,
    })),
    invitees: invitedUsers.slice(0, 40).map((entry) => ({
      id: entry.id.slice(0, 8),
      name: entry.name,
      joinedAt: entry.createdAt,
      source: normalizeReferralSource(entry.refSource, 'direct'),
      deposited: entry.depositedTotal,
      credited: entry.referralCredited,
      review: entry.referralReview === 'same_ip',
      level: levelProgress(entry.xp).level,
    })),
  };
}

/**
 * Сводка партнёрской программы для владельца. Считаем по леджеру и кликам,
 * а не по «количеству регистраций»: пустые профили не должны выглядеть успехом.
 */
function partnerProgramReport(): PartnerReport {
  releaseReferralPayouts();
  const cfg = economy();
  const users = allUsers();
  const clicks = referralClicks();
  const now = Date.now();
  const monthAgo = now - 30 * 86_400_000;
  const invitedBy = new Map<string, User[]>();
  for (const user of users) {
    if (!user.referredBy) continue;
    const list = invitedBy.get(user.referredBy) ?? [];
    list.push(user);
    invitedBy.set(user.referredBy, list);
  }

  type SourceAgg = {
    source: string;
    clicks: number;
    signups: number;
    credited: number;
    deposits: number;
    paid: number;
    paid30d: number;
  };
  const sourceMap = new Map<string, SourceAgg>();
  const addSource = (source: string, patch: Partial<Omit<SourceAgg, 'source'>>) => {
    const key = normalizeReferralSource(source, 'direct');
    const row = sourceMap.get(key) ?? {
      source: key,
      clicks: 0,
      signups: 0,
      credited: 0,
      deposits: 0,
      paid: 0,
      paid30d: 0,
    };
    row.clicks += patch.clicks ?? 0;
    row.signups += patch.signups ?? 0;
    row.credited += patch.credited ?? 0;
    row.deposits += patch.deposits ?? 0;
    row.paid += patch.paid ?? 0;
    row.paid30d += patch.paid30d ?? 0;
    sourceMap.set(key, row);
  };

  let totalClicks = 0;
  let groupedClicks = 0;
  for (const user of users) {
    const click = clicks[user.refCode];
    if (!click) continue;
    totalClicks += click.clicks;
    for (const [source, row] of Object.entries(click.sources ?? {})) {
      addSource(source, { clicks: row.clicks });
      groupedClicks += row.clicks;
    }
  }
  // Клики до появления UTM-разбивки не теряем: остаток уходит в direct.
  if (totalClicks > groupedClicks) addSource('direct', { clicks: totalClicks - groupedClicks });

  // Комиссия в леджере подписана кодом приглашённого. По нему и находим канал:
  // прямой процент и L2 относятся к источнику, откуда пришёл этот игрок.
  const sourceByCode = new Map(users.map((user) => [user.refCode, normalizeReferralSource(user.refSource, 'direct')]));
  for (const user of users) {
    for (const entry of user.ledger) {
      const note = String(entry.note ?? '');
      const match = note.trim().match(/([a-f0-9]{8})$/i);
      const source = match ? sourceByCode.get(match[1]) ?? 'direct' : 'direct';
      if (entry.kind === 'referral' && entry.amount > 0) {
        addSource(source, {
          paid: entry.amount,
          paid30d: new Date(entry.at).getTime() >= monthAgo ? entry.amount : 0,
        });
      }
      // Клоубэк — минус к деньгам канала, иначе EPC/CAC завышены.
      if (entry.kind === 'adjust' && entry.amount < 0 && note.includes('клоубэк комиссии')) {
        addSource(source, {
          paid: entry.amount,
          paid30d: new Date(entry.at).getTime() >= monthAgo ? entry.amount : 0,
        });
      }
    }
  }

  const review: PartnerReviewItem[] = [];
  let rejected = 0;
  for (const user of users) {
    if (!user.referredBy) continue;
    if (user.referralReview === 'rejected') {
      rejected += 1;
      continue;
    }
    if (user.referralReview !== 'same_ip') continue;
    const partner = userById(user.referredBy);
    if (!partner) continue;
    review.push({
      userId: user.id,
      partnerId: partner.id,
      partnerName: partner.name,
      inviteeName: user.name,
      code: user.refCode,
      source: normalizeReferralSource(user.refSource, 'direct'),
      deposited: user.depositedTotal,
      at: user.referralReviewAt ?? user.createdAt,
      reason: 'same_ip',
    });
  }
  review.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));

  const rows: PartnerReportRow[] = [];
  const payouts: PartnerPayoutItem[] = [];
  for (const user of users) {
    for (const payout of user.referralPayouts ?? []) {
      payouts.push({
        ...payout,
        partnerId: user.id,
        partnerName: user.name,
        source: normalizeReferralSource(payout.source, 'direct'),
      });
    }
    const invited = invitedBy.get(user.id) ?? [];
    const click = clicks[user.refCode];
    const clickCount = click?.clicks ?? 0;
    const commissions = user.ledger.filter((entry) => entry.kind === 'referral' && entry.amount > 0);
    const clawed = user.ledger
      .filter(
        (entry) => entry.kind === 'adjust' && entry.amount < 0 && (entry.note ?? '').includes('клоубэк комиссии'),
      )
      .reduce((sum, entry) => sum + Math.abs(entry.amount), 0);
    const paid = Math.max(0, commissions.reduce((sum, entry) => sum + entry.amount, 0) - clawed);
    if (invited.length === 0 && clickCount === 0 && paid === 0) continue;

    const credited = invited.filter((entry) => entry.referralCredited).length;
    const clawed30d = user.ledger
      .filter(
        (entry) =>
          entry.kind === 'adjust' &&
          entry.amount < 0 &&
          (entry.note ?? '').includes('клоубэк комиссии') &&
          new Date(entry.at).getTime() >= monthAgo,
      )
      .reduce((sum, entry) => sum + Math.abs(entry.amount), 0);
    const paid30d = Math.max(
      0,
      commissions
        .filter((entry) => new Date(entry.at).getTime() >= monthAgo)
        .reduce((sum, entry) => sum + entry.amount, 0) - clawed30d,
    );
    const l2Clawed = (user.referralPayouts ?? [])
      .filter((payout) => payout.level === 2 && payout.status === 'clawed' && payout.paidAt)
      .reduce((sum, payout) => sum + payout.amount, 0);
    const l2 = Math.max(
      0,
      commissions
        .filter((entry) => (entry.note ?? '').includes('2-го уровня'))
        .reduce((sum, entry) => sum + entry.amount, 0) - l2Clawed,
    );
    const pending = (user.referralPayouts ?? [])
      .filter((payout) => payout.status === 'pending')
      .reduce((sum, payout) => sum + payout.amount, 0);
    const dates = [
      click?.lastAt ?? '',
      ...invited.map((entry) => entry.createdAt ?? ''),
      ...commissions.map((entry) => entry.at),
    ].filter(Boolean);
    const lastAt = dates.length ? dates.sort().at(-1)! : null;

    for (const invitedUser of invited) {
      addSource(invitedUser.refSource ?? 'direct', {
        signups: 1,
        credited: invitedUser.referralCredited ? 1 : 0,
        deposits: invitedUser.depositedTotal,
      });
    }

    rows.push({
      id: user.id,
      code: user.refCode,
      name: user.name,
      clicks: clickCount,
      signups: invited.length,
      credited,
      deposits: invited.reduce((sum, entry) => sum + entry.depositedTotal, 0),
      paid,
      paid30d,
      l2,
      pending,
      lastAt,
      tier: partnerTierFor(credited).name,
      percent: partnerPercent(cfg.referralPercent, credited),
    });
  }

  return buildPartnerReport({ rows, sources: [...sourceMap.values()], review, rejected, payouts });
}

app.post('/api/referral/track', async (req, reply) => {
  if (limited(`ref:${req.ip}`, 60, 60_000)) {
    return reply.status(429).send({ error: 'Слишком много переходов', code: 'rate_limited' });
  }
  const { code, source } = (req.body ?? {}) as { code?: string; source?: string };
  if (!code) return reply.status(400).send({ error: 'Нужен код', code: 'bad_code' });
  const referrer = userByRefCode(code);
  if (!referrer) return reply.status(404).send({ error: 'Код не найден', code: 'unknown_code' });
  // Своя же ссылка в своей сессии не должна накручивать клики и ставить cookie.
  if (currentUser(req)?.id === referrer.id) {
    return { ok: true, ignored: 'self_click', source: null };
  }
  const cleanSource = normalizeReferralSource(source, 'direct');
  const nowIso = new Date().toISOString();
  const clicks = referralClicks();
  const current = clicks[referrer.refCode] ?? { clicks: 0, lastAt: '' };
  const sourceRow = current.sources?.[cleanSource] ?? { clicks: 0, lastAt: '' };
  clicks[referrer.refCode] = {
    clicks: current.clicks + 1,
    lastAt: nowIso,
    sources: {
      ...(current.sources ?? {}),
      // lastAt канала — последний клик, а не первый: иначе таблица врёт о свежести.
      [cleanSource]: { clicks: sourceRow.clicks + 1, lastAt: nowIso },
    },
  };
  saveSetting('referral_clicks', clicks);
  const cookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: req.protocol === 'https',
    maxAge: 60 * 60 * 24 * 30,
  };
  reply.setCookie(REF_COOKIE, referrer.refCode, cookie);
  reply.setCookie(REF_SOURCE_COOKIE, cleanSource, cookie);
  return { ok: true, referrer: referrer.name, source: cleanSource };
});

/** Компактная карточка для `/bonus` и `/rewards`: ставка уже с уровнем партнёра. */
app.get('/api/me/referral', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const overview = referralOverview(user);
  return { ...overview, percent: overview.partner.percent };
});

/** Полный партнёрский дашборд: каналы, воронка, комиссии и лестница ставок. */
app.get('/api/me/partner', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  releaseReferralPayouts();
  const overview = referralOverview(user);
  return { ...overview, tiers: PARTNER_TIERS, nextAt: overview.partner.next?.minCredited ?? null };
});

/* ─────────────────────────── прогресс, квесты, рейкбек ─────────────────────────── */

/** One-shot для страницы наград: уровень, три квеста дня и недельный рейкбек. */
app.get('/api/me/rewards', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const now = new Date();
  const before = `${user.quests.date}|${user.rakeback.week}`;
  user.quests = ensureDailyQuests(user.quests, now);
  user.rakeback = ensureWeeklyRakeback(user.rakeback, now);
  if (`${user.quests.date}|${user.rakeback.week}` !== before) updateUser(user);
  const cfg = economy();
  return {
    level: levelProgress(user.xp),
    quests: questViews(user.quests, user.rewardedLevel, now),
    rakeback: rakebackOf(user.rakeback, vipRakebackPercent(cfg.rakebackPercent, user.depositedTotal, cfg.vipBoost), now),
    vip: vipFor(user),
    config: {
      rakebackPercent: cfg.rakebackPercent,
      rakebackEffectivePercent: vipRakebackPercent(cfg.rakebackPercent, user.depositedTotal, cfg.vipBoost),
      levelReward: cfg.levelReward,
      welcomeBonus: cfg.welcomeBonus,
      questsPerDay: 3,
    },
    balance: user.balance,
  };
});

app.post('/api/me/quests/claim', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (limited(`quest:${user.id}`, 20, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const { id } = (req.body ?? {}) as { id?: string };
  const now = new Date();
  user.quests = ensureDailyQuests(user.quests, now);
  const quest = questsOfDay(user.quests.date).find((entry) => entry.id === id);
  if (!quest) return reply.status(404).send({ error: 'Такого квеста сегодня нет', code: 'quest_not_found' });
  if (user.quests.claimed.includes(quest.id)) {
    return reply.status(409).send({ error: 'Награда уже получена', code: 'already_claimed' });
  }
  const progress = Math.round(user.quests.counters[quest.metric] ?? 0);
  if (progress < quest.target) {
    return reply.status(400).send({ error: 'Квест ещё не выполнен', code: 'quest_incomplete' });
  }
  user.quests.claimed.push(quest.id);
  counters.questClaims += 1;
  const questThrottled = !isTestAccountName(user.name) && currentProfitValve().bonusThrottleActive;
  const questReward = questThrottled ? Math.max(1, Math.floor(quest.reward * 0.5)) : quest.reward;
  applyBalance(user, questReward, 'bonus', `квест: ${quest.id}`);
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: `Квест выполнен: ${quest.title}`,
    value: questReward,
    at: now.toISOString(),
    detail: 'ежедневный квест',
  });
  notify(user, { kind: 'bonus', title: `Квест: +${questReward} ₽`, body: quest.title });
  updateUser(user);
  return {
    balance: user.balance,
    reward: questReward,
    quests: questViews(user.quests, user.rewardedLevel, now),
  };
});

/** Рейкбек за ISO-неделю: процент от оборота, один раз в неделю. */
app.post('/api/me/rakeback/claim', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (limited(`rakeback:${user.id}`, 10, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const now = new Date();
  user.rakeback = ensureWeeklyRakeback(user.rakeback, now);
  if (user.rakeback.claimed) {
    return reply.status(409).send({ error: 'Рейкбек за эту неделю уже получен', code: 'already_claimed' });
  }
  const cfg = economy();
  const rakebackPercent = vipRakebackPercent(cfg.rakebackPercent, user.depositedTotal, cfg.vipBoost);
  const amount = rakebackAmount(user.rakeback.wagered, rakebackPercent);
  if (amount < 1) {
    return reply.status(400).send({ error: 'Пока нечего получать: нужен оборот за неделю', code: 'rakeback_empty' });
  }
  user.rakeback.claimed = true;
  counters.rakebackClaims += 1;
  applyBalance(user, amount, 'bonus', 'рейкбек за неделю');
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: `Рейкбек за неделю +${amount}`,
    value: amount,
    at: now.toISOString(),
    detail: `${rakebackPercent}% от оборота ${user.rakeback.wagered}`,
  });
  notify(user, { kind: 'bonus', title: `Рейкбек +${amount} ₽`, body: 'Начислен за оборот этой недели' });
  updateUser(user);
  return {
    balance: user.balance,
    amount,
    rakeback: rakebackOf(user.rakeback, rakebackPercent, now),
    vip: vipFor(user),
  };
});

app.get('/api/support/tickets', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  return { tickets: ticketsFor(user.id) };
});

app.post('/api/support/tickets', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { subject, text } = (req.body ?? {}) as { subject?: string; text?: string };
  const cleanSubject = (subject ?? '').trim();
  const cleanText = (text ?? '').trim();
  if (cleanSubject.length < 3) return reply.status(400).send({ error: 'Тема минимум 3 символа', code: 'bad_subject' });
  if (cleanText.length < 10) return reply.status(400).send({ error: 'Опишите проблему подробнее', code: 'bad_text' });
  const open = ticketsFor(user.id).filter((ticket) => ticket.status !== 'closed');
  if (open.length >= 3) {
    return reply.status(409).send({ error: 'Уже три открытых обращения — дождитесь ответа', code: 'too_many_tickets' });
  }
  if (limited(`ticket:${user.id}`, 3, 3_600_000)) {
    return reply.status(429).send({ error: 'Слишком много обращений. Попробуйте позже.', code: 'rate_limited' });
  }
  const ticket = createTicket({ userId: user.id, subject: cleanSubject, text: cleanText });
  counters.tickets += 1;
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: user.name,
    action: 'ticket_created',
    target: ticket.id.slice(0, 8),
    detail: cleanSubject,
  });
  return { ticket };
});

app.post('/api/support/tickets/:id/reply', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const ticket = ticketById((req.params as { id: string }).id);
  if (!ticket || ticket.userId !== user.id) return reply.status(404).send({ error: 'Обращение не найдено', code: 'not_found' });
  if (ticket.status === 'closed') return reply.status(409).send({ error: 'Обращение закрыто', code: 'ticket_closed' });
  const { text } = (req.body ?? {}) as { text?: string };
  const clean = (text ?? '').trim();
  if (clean.length < 2) return reply.status(400).send({ error: 'Пустое сообщение', code: 'bad_text' });
  ticket.messages.push({ id: randomUUID(), at: new Date().toISOString(), author: 'user', text: clean.slice(0, 2000) });
  ticket.status = 'open';
  saveTicket(ticket);
  return { ticket };
});

app.post('/api/me/erase', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { confirm } = (req.body ?? {}) as { confirm?: string };
  if (confirm !== 'УДАЛИТЬ') {
    return reply.status(400).send({ error: 'Введите УДАЛИТЬ заглавными, чтобы подтвердить', code: 'confirm_required' });
  }
  const active = user.withdrawals.filter((request) => request.status === 'pending' || request.status === 'sent');
  if (active.length > 0) {
    return reply.status(409).send({
      error: 'Сначала дождитесь завершения вывода или отмените заявку',
      code: 'withdrawals_active',
    });
  }
  if (user.balance > 0) {
    return reply.status(409).send({
      error: 'Израсходуйте остаток баланса перед закрытием профиля или напишите в поддержку',
      code: 'balance_not_empty',
    });
  }
  user.name = 'Удалённый профиль';
  user.avatar = '';
  user.tradeUrl = '';
  user.steamId = null;
  user.blocked = true;
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'system',
    action: 'account_erased',
    target: user.id.slice(0, 8),
    detail: 'персональные данные удалены, финансовые записи сохранены',
  });
  dropSession(req.cookies[SESSION_COOKIE]);
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  return { ok: true };
});

app.post('/api/me/name', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { name } = (req.body ?? {}) as { name?: string };
  const clean = (name ?? '').trim().slice(0, 24);
  if (clean.length < 2) return reply.status(400).send({ error: 'Минимум 2 символа', code: 'bad_name' });
  // Обычный игрок не может взять служебное имя смоук-бота или владельца предпросмотра —
  // иначе его оборот фильтровался бы из кассы и P&L, создавая дыру в экономике.
  if (isTestAccountName(clean) || isAutomatedSmokeAccountName(clean) || clean === DEV_PREVIEW_NAME) {
    return reply.status(400).send({ error: 'Это имя занято', code: 'reserved_name' });
  }
  user.name = clean;
  updateUser(user);
  return { user: publicUser(user) };
});

/* ─────────────────────────── ответственная игра ─────────────────────────── */

function selfExcluded(user: User): boolean {
  return Boolean(user.limits.selfExclusionUntil && new Date(user.limits.selfExclusionUntil).getTime() > Date.now());
}

interface DayTotals {
  spent: number;
  loss: number;
}

/**
 * Траты и чистый проигрыш за сутки (UTC). Считаем по леджеру: кейсы и ставки баттлов минус продажи
 * предметов за тот же день. Бонусы, пополнения и корректировки не в счёт — это не игра.
 */
function dayTotals(user: User): DayTotals {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const since = start.getTime();
  let spent = 0;
  let net = 0;
  for (const entry of user.ledger) {
    if (new Date(entry.at).getTime() < since) continue;
    if (entry.kind === 'purchase' || entry.kind === 'battle' || entry.kind === 'game') {
      if (entry.amount < 0) spent += -entry.amount;
      net += entry.amount;
    } else if (entry.kind === 'sale') {
      net += entry.amount;
    }
  }
  return { spent, loss: Math.max(0, -net) };
}

/** Действия с деньгами и инвентарём доступны только после подтверждения 18+. */
function requireAdult(
  user: User,
  reply: { status: (code: number) => { send: (body: unknown) => unknown } },
): boolean {
  if (user.ageConfirmedAt) return true;
  counters.ageBlocks += 1;
  reply.status(403).send({ error: 'Подтвердите, что вам есть 18 лет', code: 'age_unconfirmed' });
  return false;
}

function guardPlay(
  user: User,
  reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  price = 0,
): boolean {
  if (!requireAdult(user, reply)) return false;
  if (selfExcluded(user)) {
    counters.limitBlocks.selfExclusion += 1;
    reply.status(403).send({
      error: `Пауза до ${new Date(user.limits.selfExclusionUntil as string).toLocaleDateString('ru-RU')}. Игра и пополнения выключены.`,
      code: 'self_excluded',
    });
    return false;
  }
  if (price > 0 && (user.limits.dailySpend > 0 || user.limits.dailyLoss > 0)) {
    const today = dayTotals(user);
    if (user.limits.dailySpend > 0 && today.spent + price > user.limits.dailySpend) {
      counters.limitBlocks.dailySpend += 1;
      reply.status(403).send({
        error: `Суточный порог операций: ${today.spent} из ${user.limits.dailySpend} ₽. Порог настраивается в профиле.`,
        code: 'daily_limit',
      });
      return false;
    }
    if (user.limits.dailyLoss > 0 && today.loss + price > user.limits.dailyLoss) {
      counters.limitBlocks.dailyLoss += 1;
      reply.status(403).send({
        error: `Достигнут персональный суточный лимит (${today.loss} из ${user.limits.dailyLoss} ₽). Изменить порог можно в профиле.`,
        code: 'loss_limit',
      });
      return false;
    }
  }
  return true;
}

app.get('/api/me/limits', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const today = dayTotals(user);
  return { limits: user.limits, spentToday: today.spent, lossToday: today.loss, excluded: selfExcluded(user) };
});

app.post('/api/me/limits', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const body = (req.body ?? {}) as { dailySpend?: number; dailyLoss?: number };
  if (body.dailySpend !== undefined) {
    user.limits.dailySpend = Math.max(0, Math.min(1_000_000, Math.round(Number(body.dailySpend) || 0)));
  }
  if (body.dailyLoss !== undefined) {
    user.limits.dailyLoss = Math.max(0, Math.min(1_000_000, Math.round(Number(body.dailyLoss) || 0)));
  }
  updateUser(user);
  const today = dayTotals(user);
  return { limits: user.limits, spentToday: today.spent, lossToday: today.loss };
});

app.post('/api/me/self-exclusion', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { hours } = (req.body ?? {}) as { hours?: number };
  const allowed = [24, 168, 720, 4320];
  const span = Number(hours);
  if (!allowed.includes(span)) {
    return reply.status(400).send({ error: 'Доступны паузы 24 ч, 7 дней, 30 дней и 6 месяцев', code: 'bad_duration' });
  }
  if (selfExcluded(user)) {
    return reply.status(409).send({ error: 'Пауза уже идёт — продлить её нельзя, только дождаться', code: 'already_excluded' });
  }
  user.limits.selfExclusionUntil = new Date(Date.now() + span * 3_600_000).toISOString();
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: user.name,
    action: 'self_exclusion',
    target: `${user.name} (${user.id.slice(0, 8)})`,
    detail: `${span} ч`,
  });
  return { limits: user.limits };
});

/* ─────────────────────────── счета на оплату ─────────────────────────── */

const PUBLIC_URL = (process.env.PUBLIC_URL ?? process.env.STEAM_REALM ?? '').replace(/\/+$/, '');
type PaymentProvider = 'yookassa' | 'cryptopay';

function providerConfigured(provider: PaymentProvider): boolean {
  return provider === 'cryptopay' ? cryptopayConfigured() : paymentsConfigured();
}

function providerReady(provider: PaymentProvider): boolean {
  return providerConfigured(provider) && Boolean(PUBLIC_URL);
}

function anyPaymentsConfigured(): boolean {
  return paymentsConfigured() || cryptopayConfigured();
}

function preferredProvider(): PaymentProvider {
  if (paymentsConfigured()) return 'yookassa';
  return 'cryptopay';
}

/** Первый депозит приглашённого: комиссия платится один раз и только после проверки. */
function firstDepositOf(user: User) {
  return (
    user.ledger
      .filter((entry) => entry.kind === 'deposit' && entry.amount >= 500)
      .sort((a, b) => a.at.localeCompare(b.at))[0] ?? null
  );
}

/**
 * Создаёт отложенную выплату: 7 дней она живёт в профиле получателя и только
 * потом попадает в леджер. Сумма фиксируется в момент подтверждения депозита.
 */
function addReferralPayout(
  owner: User,
  invitee: User,
  amount: number,
  percent: number,
  level: 1 | 2,
): ReferralPayout {
  const createdAt = Date.now();
  const payout: ReferralPayout = {
    id: randomUUID(),
    inviteeId: invitee.id,
    inviteeCode: invitee.refCode,
    inviteeName: invitee.name,
    amount: Math.max(0, Math.round(amount)),
    percent,
    level,
    createdAt: new Date(createdAt).toISOString(),
    availableAt: referralHoldUntil(createdAt),
    status: 'pending',
    paidAt: null,
    clawedAt: null,
    source: normalizeReferralSource(invitee.refSource, 'direct'),
  };
  owner.referralPayouts = [payout, ...(owner.referralPayouts ?? [])].slice(0, 200);
  return payout;
}

/**
 * Комиссия за первый депозит не падает на баланс сразу: 7 дней она висит в
 * `referralPayouts`. За это время платёж можно оспорить, а самореферал — поймать
 * до вывода. Уровень партнёра повышается сразу: депозит уже подтверждён.
 */
function creditReferralForFirstDeposit(user: User, amount: number, referenceId: string): boolean {
  if (
    user.referralCredited ||
    !user.referredBy ||
    amount < 500 ||
    user.referralReview === 'same_ip' ||
    user.referralReview === 'rejected'
  ) {
    return false;
  }
  const referrer = userById(user.referredBy);
  if (!referrer || referrer.id === user.id || referrer.blocked) return false;
  const cfg = economy();
  // Уровень считаем до credited этого пользователя: он станет следующим в счёте.
  const creditedBefore = allUsers().filter(
    (entry) => entry.referredBy === referrer.id && entry.referralCredited,
  ).length;
  user.referralCredited = true;
  const referralPercent = partnerPercent(cfg.referralPercent, creditedBefore);
  const tierBefore = partnerTierFor(creditedBefore);

  if (referralPercent > 0) {
    const bonus = Math.round((amount * referralPercent) / 100);
    if (bonus > 0) {
      const payout = addReferralPayout(referrer, user, bonus, referralPercent, 1);
      notify(referrer, {
        kind: 'referral',
        title: `Комиссия +${bonus} в удержании`,
        body: `${user.name} пополнил на ${amount} ₽ · ${referralPercent}% · доступно через ${REFERRAL_HOLD_DAYS} дн.`,
      });
      addAudit({
        id: randomUUID(),
        at: new Date().toISOString(),
        actor: 'automation',
        action: 'referral_hold',
        target: `${referrer.name} (${referrer.id.slice(0, 8)})`,
        detail: `${bonus} ₽ от ${user.name} до ${payout.availableAt} · депозит ${referenceId.slice(0, 8)}`,
      });
    }
  }

  // Второй уровень: небольшой процент тому, кто привёл самого партнёра.
  const grand = referrer.referredBy ? userById(referrer.referredBy) : null;
  if (grand && grand.id !== referrer.id && grand.id !== user.id && !grand.blocked && cfg.referralL2Percent > 0) {
    const bonus2 = Math.round((amount * cfg.referralL2Percent) / 100);
    if (bonus2 > 0) {
      addReferralPayout(grand, user, bonus2, cfg.referralL2Percent, 2);
      notify(grand, {
        kind: 'referral',
        title: `Бонус 2-го уровня +${bonus2}`,
        body: `Пополнение в вашей сети · доступно через ${REFERRAL_HOLD_DAYS} дн.`,
      });
      updateUser(grand);
    }
  }

  // Переход на новый уровень — отдельное уведомление, чтобы партнёр увидел рост.
  const tierAfter = partnerTierFor(creditedBefore + 1);
  if (tierAfter.id !== tierBefore.id) {
    notify(referrer, {
      kind: 'referral',
      title: `Новый уровень: ${tierAfter.name}`,
      body: `Подтверждённых партнёров: ${creditedBefore + 1}. Новая ставка — ${partnerPercent(cfg.referralPercent, creditedBefore + 1)}%`,
    });
  }
  updateUser(referrer);
  return true;
}

/**
 * Освобождает комиссии, у которых прошло 7 дней. Вызывается по расписанию и
 * перед отчётами, чтобы цифры в админке не отставали от реального баланса.
 */
function releaseReferralPayouts(now = Date.now()): { paid: number; amount: number } {
  let paid = 0;
  let amount = 0;
  for (const owner of allUsers()) {
    const payouts = owner.referralPayouts ?? [];
    const due = payouts.filter(
      (payout) => payout.status === 'pending' && new Date(payout.availableAt).getTime() <= now,
    );
    if (due.length === 0) continue;
    for (const payout of due) {
      payout.status = 'paid';
      payout.paidAt = new Date(now).toISOString();
      const note =
        payout.level === 2
          ? `комиссия 2-го уровня ${payout.inviteeName} · удержание ${REFERRAL_HOLD_DAYS} дн. · ${payout.inviteeCode}`
          : `комиссия ${payout.inviteeName} · удержание ${REFERRAL_HOLD_DAYS} дн. · ${payout.inviteeCode}`;
      applyBalance(owner, payout.amount, 'referral', note, payout.id);
      owner.referralEarned += payout.amount;
      addHistory(owner, {
        id: randomUUID(),
        kind: 'bonus',
        title: 'Партнёрская комиссия',
        value: payout.amount,
        at: new Date(now).toISOString(),
        detail:
          payout.level === 2
            ? `${payout.percent}% · второй уровень · ${payout.inviteeName}`
            : `${payout.percent}% от депозита ${payout.inviteeName}`,
      });
      notify(owner, {
        kind: 'referral',
        title: `Комиссия +${payout.amount} на балансе`,
        body: `Удержание ${REFERRAL_HOLD_DAYS} дн. закончилось · ${payout.inviteeName}`,
      });
      paid += 1;
      amount += payout.amount;
    }
    updateUser(owner);
  }
  if (paid > 0) {
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: 'automation',
      action: 'referral_release',
      target: 'партнёрка',
      detail: `освобождено ${paid} выплат на ${amount} ₽`,
    });
  }
  return { paid, amount };
}

/**
 * Клоубэк: отменяет ещё не выплаченную комиссию и снимает уже выплаченную.
 * Баланс может уйти в минус — это честнее, чем оставить выплату за фейковый депозит.
 */
function clawbackReferral(inviteeId: string, reason: string) {
  const invitee = userById(inviteeId);
  if (!invitee) return null;
  const now = new Date().toISOString();
  let pendingAmount = 0;
  let paidAmount = 0;
  let affected = 0;
  for (const owner of allUsers()) {
    const matches = (owner.referralPayouts ?? []).filter(
      (payout) => payout.inviteeId === inviteeId && payout.status !== 'clawed',
    );
    if (matches.length === 0) continue;
    affected += 1;
    for (const payout of matches) {
      payout.status = 'clawed';
      payout.clawedAt = now;
      if (payout.paidAt) {
        applyBalance(owner, -payout.amount, 'adjust', `клоубэк комиссии · ${reason} · ${payout.inviteeCode}`, payout.id);
        owner.referralEarned = Math.max(0, owner.referralEarned - payout.amount);
        paidAmount += payout.amount;
      } else {
        pendingAmount += payout.amount;
      }
    }
    notify(owner, {
      kind: 'referral',
      title: 'Комиссия отозвана',
      body: `Депозит ${invitee.name} не подтвердился · причина: ${reason}`,
    });
    updateUser(owner);
  }
  invitee.referralReview = 'rejected';
  updateUser(invitee);
  return { pendingAmount, paidAmount, affected };
}

const referralReleaseTimer = setInterval(() => {
  try {
    releaseReferralPayouts();
  } catch (error) {
    console.warn('[partners] release', error);
  }
}, 15 * 60_000);
referralReleaseTimer.unref();

function settleInvoice(invoiceId: string) {
  const invoice = invoiceById(invoiceId);
  if (!invoice) return { ok: false as const, code: 'not_found' };
  if (invoice.status === 'paid') return { ok: true as const, invoice, already: true };
  if (invoice.status === 'cancelled') return { ok: false as const, code: 'cancelled' };
  const user = userById(invoice.userId);
  if (!user) return { ok: false as const, code: 'no_user' };
  invoice.status = 'paid';
  invoice.paidAt = new Date().toISOString();
  counters.invoicesPaid += 1;
  recordDepositIntent({
    userId: user.id,
    stage: 'invoice_paid',
    amount: invoice.amount,
    source: invoice.source ?? user.refSource ?? 'direct',
    ref: invoice.id,
    at: invoice.paidAt,
  });
  applyBalance(user, invoice.amount, 'deposit', `пополнение · ${invoice.provider}`, invoice.id);
  user.depositedTotal += invoice.amount;
  addHistory(user, {
    id: randomUUID(),
    kind: 'deposit',
    title: 'Пополнение баланса',
    value: invoice.amount,
    at: invoice.paidAt,
    detail: `${invoice.provider} · счёт ${invoice.id.slice(0, 8)}`,
  });
  const cfg = economy();
  const validInvoiceCoupon =
    user.activeDepositCoupon && new Date(user.activeDepositCoupon.expiresAt).getTime() > Date.now()
      ? user.activeDepositCoupon
      : null;
  if (validInvoiceCoupon) {
    const basePct = Math.max(cfg.depositBonusPercent, validInvoiceCoupon.percent);
    const tiered = computeTieredDepositBonus(invoice.amount, basePct, cfg.depositBonusMax);
    user.activeDepositCoupon = null;
    if (tiered.grantsFreeDrumSpin) user.lastDrumSpinAt = null;
    if (tiered.bonusRub > 0) {
      applyBalance(user, tiered.bonusRub, 'bonus', `буст к пополнению +${tiered.effectivePercent}%`, invoice.id);
      addHistory(user, {
        id: randomUUID(),
        kind: 'bonus',
        title: `Буст к пополнению +${tiered.bonusRub} ₽`,
        value: tiered.bonusRub,
        at: new Date().toISOString(),
        detail: `${tiered.effectivePercent}% от ${invoice.amount} ₽${tiered.grantsFreeDrumSpin ? ' + спин Барабана' : ''}`,
      });
      notify(user, {
        kind: 'bonus',
        title: `Бонус к пополнению +${tiered.bonusRub} ₽`,
        body: `Начислено +${tiered.effectivePercent}% по активному промокоду`,
      });
    }
  } else if (!user.depositBonusUsed && cfg.depositBonusPercent > 0) {
    const bonus = Math.min(cfg.depositBonusMax, Math.round((invoice.amount * cfg.depositBonusPercent) / 100));
    if (bonus > 0) {
      applyBalance(user, bonus, 'bonus', 'бонус к первому пополнению', invoice.id);
      addHistory(user, {
        id: randomUUID(),
        kind: 'bonus',
        title: `Бонус к первому пополнению +${bonus}`,
        value: bonus,
        at: new Date().toISOString(),
        detail: `${cfg.depositBonusPercent}% от ${invoice.amount} ₽`,
      });
      notify(user, { kind: 'bonus', title: `Бонус к пополнению +${bonus}`, body: `${cfg.depositBonusPercent}% от первого платежа` });
    }
    user.depositBonusUsed = true;
  }
  if (!user.referralCredited && user.referredBy && invoice.amount >= 500) {
    // Если реферал не был отмечен при регистрации, проверяем совпадение IP сейчас.
    if (!user.referralReview && REFERRAL_IP_GUARD) {
      const referrer = userById(user.referredBy);
      const guard = referralGuard({
        inviteeIp: user.regIp,
        referrerId: referrer?.id,
        referrerRegIp: referrer?.regIp,
        referrerLastIp: referrer?.lastIp,
      });
      if (guard.action === 'hold') {
        user.referralReview = 'same_ip';
        user.referralReviewAt = new Date().toISOString();
        addAudit({
          id: randomUUID(),
          at: user.referralReviewAt,
          actor: 'system',
          action: 'referral_hold',
          target: `${user.name} (${user.id.slice(0, 8)})`,
          detail: `первый депозит совпал по IP с партнёром ${referrer?.refCode ?? '—'} · комиссия ждёт проверки`,
        });
      }
    }
    creditReferralForFirstDeposit(user, invoice.amount, invoice.id);
  }
  notify(user, {
    kind: 'deposit',
    title: `Баланс пополнен на ${invoice.amount}`,
    body: `Счёт ${invoice.id.slice(0, 8)} · ${invoice.provider}`,
  });
  updateUser(user);
  saveInvoice(invoice);
  return { ok: true as const, invoice, already: false };
}

/** Перепроверяет платёж у провайдера: вебхуку и возврату из браузера не доверяем. */
async function syncInvoice(invoiceId: string) {
  const invoice = invoiceById(invoiceId);
  if (!invoice || invoice.status !== 'pending' || !invoice.providerId) return invoice;
  if (invoice.provider === 'cryptopay') {
    const crypto = await fetchCryptoInvoice(invoice.providerId);
    if (!crypto) return invoice;
    if (crypto.status === 'paid') {
      const expected = invoice.providerAmount !== undefined
        ? { id: invoice.providerId, status: 'paid' as const, amount: invoice.providerAmount, asset: invoice.providerAsset ?? cryptopayAsset() }
        : null;
      if (expected && !cryptoAmountMatches(expected, crypto)) {
        invoice.status = 'cancelled';
        invoice.cancelledAt = new Date().toISOString();
        saveInvoice(invoice);
        return invoice;
      }
      settleInvoice(invoice.id);
    } else if (crypto.status === 'expired') {
      invoice.status = 'cancelled';
      invoice.cancelledAt = new Date().toISOString();
      saveInvoice(invoice);
    }
    return invoiceById(invoiceId);
  }
  const payment = await fetchProviderPayment(invoice.providerId);
  if (!payment) {
    countProviderError('provider_unreachable');
    return invoice;
  }
  if (payment.status === 'succeeded') {
    if (payment.amount !== invoice.amount || payment.currency !== 'RUB') {
      invoice.status = 'cancelled';
      invoice.cancelledAt = new Date().toISOString();
      saveInvoice(invoice);
      return invoice;
    }
    settleInvoice(invoice.id);
  } else if (payment.status === 'canceled') {
    invoice.status = 'cancelled';
    invoice.cancelledAt = new Date().toISOString();
    saveInvoice(invoice);
  }
  return invoiceById(invoiceId);
}

app.post('/api/wallet/invoices', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (selfExcluded(user)) {
    return reply.status(403).send({ error: 'Пополнения выключены на время паузы', code: 'self_excluded' });
  }
  const { amount, provider: rawProvider, source: rawSource } = (req.body ?? {}) as {
    amount?: number;
    provider?: unknown;
    source?: unknown;
  };
  const requested: PaymentProvider = rawProvider === 'cryptopay' ? 'cryptopay' : rawProvider === 'yookassa' ? 'yookassa' : preferredProvider();
  if (!providerReady(requested)) {
    return reply.status(503).send({
      error: 'Платёжный шлюз ожидает подтверждения счёта — выберите активный канал пополнения',
      code: 'payments_unavailable',
    });
  }
  const value = Math.min(50_000, Math.max(100, Math.round(Number(amount) || 1000)));
  const source = normalizeDepositSource(rawSource, user.refSource);
  const invoice = createInvoice(user.id, value, requested, source);
  if (requested === 'cryptopay') {
    const { invoice: crypto, error } = await createCryptoInvoice({
      invoiceId: invoice.id,
      amountRub: value,
      description: `Пополнение BUBS DROP №${invoice.id.slice(0, 8)}`,
    });
    if (!crypto) {
      countProviderError(error ?? 'provider_error');
      return reply.status(502).send({ error: 'Криптосчёт не создался, попробуйте позже', code: error ?? 'provider_error' });
    }
    counters.invoicesCreated += 1;
    invoice.providerId = crypto.id;
    invoice.confirmationUrl = crypto.url;
    invoice.providerAmount = crypto.amount;
    invoice.providerAsset = crypto.asset;
    saveInvoice(invoice);
    recordDepositIntent({
      userId: user.id,
      stage: 'invoice_created',
      amount: value,
      source,
      ref: invoice.id,
    });
    return {
      invoice,
      provider: requested,
      payUrl: crypto.url ?? null,
      configured: true,
      crypto: { asset: crypto.asset, amount: crypto.amount, rubPerUnit: cryptopayRate() },
    };
  }
  const { payment, error } = await createProviderPayment({
    invoiceId: invoice.id,
    amount: value,
    description: `Пополнение BUBS DROP №${invoice.id.slice(0, 8)}`,
    returnUrl: `${PUBLIC_URL}/deposit?invoice=${invoice.id}`,
  });
  if (!payment) {
    countProviderError(error ?? 'provider_error');
    return reply.status(502).send({ error: 'Платёж не создался, попробуйте позже', code: error ?? 'provider_error' });
  }
  counters.invoicesCreated += 1;
  invoice.providerId = payment.id;
  invoice.confirmationUrl = payment.confirmationUrl;
  saveInvoice(invoice);
  recordDepositIntent({
    userId: user.id,
    stage: 'invoice_created',
    amount: value,
    source,
    ref: invoice.id,
  });
  return { invoice, provider: requested, payUrl: payment.confirmationUrl ?? null, configured: true };
});

app.get('/api/wallet/invoices', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const rows = allInvoices()
    .filter((invoice) => invoice.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 20);
  return { invoices: rows };
});

app.get('/api/wallet/invoices/:id', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const invoice = invoiceFor(user.id, (req.params as { id: string }).id);
  if (!invoice) return reply.status(404).send({ error: 'Счёт не найден', code: 'not_found' });
  const fresh = await syncInvoice(invoice.id);
  return { invoice: fresh ?? invoice, balance: userById(user.id)?.balance ?? 0 };
});

app.post('/api/wallet/webhook', async (req, reply) => {
  const source = checkWebhookSource({
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    allowlist: WEBHOOK_IPS,
    userAgentNeedle: WEBHOOK_UA,
  });
  if (!source.ok) {
    counters.webhookRejected[source.reason] = (counters.webhookRejected[source.reason] ?? 0) + 1;
    req.log.warn({ ip: req.ip, reason: source.reason }, '[webhook] источник отклонён');
    return reply.status(403).send({ ok: false, error: 'forbidden' });
  }
  const body = (req.body ?? {}) as { event?: string; object?: { id?: string } };
  const providerId = body.object?.id;
  if (!providerId) return reply.status(200).send({ ok: false, error: 'bad_payload' });
  const invoice = allInvoices().find((entry) => entry.provider === 'yookassa' && entry.providerId === providerId);
  if (!invoice) return reply.status(200).send({ ok: true, ignored: 'unknown_payment' });

  const payment = await fetchProviderPayment(providerId);
  if (!payment) {
    countProviderError('provider_unreachable');
    return reply.status(500).send({ ok: false, error: 'provider_unreachable' });
  }
  if (payment.status === 'succeeded') {
    if (payment.amount !== invoice.amount || payment.currency !== 'RUB') {
      invoice.status = 'cancelled';
      invoice.cancelledAt = new Date().toISOString();
      saveInvoice(invoice);
      return reply.status(200).send({ ok: false, error: 'amount_mismatch' });
    }
    const result = settleInvoice(invoice.id);
    return reply.status(200).send({ ok: true, already: result.ok ? result.already : false });
  }
  if (payment.status === 'canceled') {
    invoice.status = 'cancelled';
    invoice.cancelledAt = new Date().toISOString();
    saveInvoice(invoice);
    return reply.status(200).send({ ok: true, cancelled: true });
  }
  return reply.status(200).send({ ok: true, status: payment.status });
});

/**
 * Вебхук Crypto Pay. Провайдер не подписывает запросы, поэтому секрет приходит
 * в заголовке `X-Crypto-Pay-Secret`, а не в пути URL: путь попадает в журналы
 * прокси. Сумму и статус всё равно перепроверяем через getInvoices.
 */
async function handleCryptoPayWebhook(
  req: { body?: unknown },
  reply: FastifyReply,
) {
  const body = (req.body ?? {}) as {
    update_type?: string;
    payload?: { invoice_id?: number | string; status?: string; amount?: string | number; asset?: string; payload?: string };
  };
  if (body.update_type !== 'invoice_paid' && body.payload?.status !== 'paid') {
    return reply.status(200).send({ ok: true, ignored: 'not_paid' });
  }
  const providerId = body.payload?.invoice_id ? String(body.payload.invoice_id) : '';
  if (!providerId) return reply.status(200).send({ ok: false, error: 'bad_payload' });
  const invoice = allInvoices().find((entry) => entry.provider === 'cryptopay' && entry.providerId === providerId);
  if (!invoice) return reply.status(200).send({ ok: true, ignored: 'unknown_invoice' });
  if (invoice.status === 'paid') return reply.status(200).send({ ok: true, already: true });

  const fresh = await fetchCryptoInvoice(providerId);
  if (!fresh) {
    countProviderError('provider_unreachable');
    return reply.status(500).send({ ok: false, error: 'provider_unreachable' });
  }
  if (fresh.status !== 'paid') return reply.status(200).send({ ok: true, status: fresh.status });
  const expected: CryptoInvoice = {
    id: providerId,
    status: 'paid',
    amount: invoice.providerAmount ?? 0,
    asset: invoice.providerAsset ?? cryptopayAsset(),
  };
  if (!cryptoAmountMatches(expected, fresh)) {
    invoice.status = 'cancelled';
    invoice.cancelledAt = new Date().toISOString();
    saveInvoice(invoice);
    return reply.status(200).send({ ok: false, error: 'amount_mismatch' });
  }
  const result = settleInvoice(invoice.id);
  return reply.status(200).send({ ok: true, already: result.ok ? result.already : false });
}

function rejectCryptoWebhook(
  reply: FastifyReply,
  reason: 'secret_not_configured' | 'secret_missing' | 'secret_mismatch',
) {
  counters.webhookRejected[`cryptopay_${reason}`] =
    (counters.webhookRejected[`cryptopay_${reason}`] ?? 0) + 1;
  return reply.status(403).send({ ok: false, error: 'forbidden' });
}

app.post('/api/wallet/webhook/cryptopay', async (req, reply) => {
  const check = checkWebhookSecret(
    typeof req.headers['x-crypto-pay-secret'] === 'string' ? req.headers['x-crypto-pay-secret'] : undefined,
    cryptopayWebhookSecret(),
  );
  if (!check.ok) return rejectCryptoWebhook(reply, check.reason);
  return handleCryptoPayWebhook(req, reply);
});

/** Переходный режим для старых настроек провайдера: включается только явно. */
if (process.env.CRYPTO_PAY_WEBHOOK_LEGACY_PATH === 'on') {
  app.post('/api/wallet/webhook/cryptopay/:secret', async (req, reply) => {
    const check = checkWebhookSecret(
      (req.params as { secret?: string }).secret,
      cryptopayWebhookSecret(),
    );
    if (!check.ok) return rejectCryptoWebhook(reply, check.reason);
    req.log.warn('[webhook] секрет Crypto Pay пришёл в пути URL — переведите провайдера на заголовок');
    return handleCryptoPayWebhook(req, reply);
  });
}

app.get('/api/admin/invoices', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const rows = allInvoices()
    .map((invoice) => ({
      ...invoice,
      userName: userById(invoice.userId)?.name ?? '—',
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
  return { invoices: rows };
});

/* ─────────────────────────── депозит скинов из Steam ─────────────────────────── */

const DEPOSIT_MAX_ITEMS = 20;

/** Верх воронки пишет клиент; деньги и приём скинов — только сервер. */
const CLIENT_DEPOSIT_STAGES = new Set<DepositStage>([
  'page_view',
  'amount_selected',
  'method_selected',
  'inventory_loaded',
  'items_selected',
]);

function normalizeDepositSource(raw: unknown, fallback?: string | null): string {
  const text = String(raw ?? fallback ?? 'direct')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return text.slice(0, 32) || 'direct';
}

function depositQueueAhead(deposit: SkinDeposit): number {
  const created = new Date(deposit.createdAt).getTime();
  if (!Number.isFinite(created)) return 0;
  return allDeposits().filter((entry) => {
    if (entry.id === deposit.id || entry.status !== 'pending') return false;
    const at = new Date(entry.createdAt).getTime();
    return Number.isFinite(at) && at < created;
  }).length;
}

/** Игроку не показываем внутренний скор и причины: только этапы и срок. */
function publicDeposit(deposit: SkinDeposit): Omit<SkinDeposit, 'risk'> {
  const { risk: _risk, ...visible } = deposit;
  return visible;
}

function depositViewsFor(userId: string) {
  const all = allDeposits();
  const reviewHours = depositReviewHours(all);
  return depositsFor(userId).map((deposit) => {
    const queueAhead = deposit.status === 'pending' ? depositQueueAhead(deposit) : 0;
    return {
      ...publicDeposit(deposit),
      timeline: depositTimeline({
        status: deposit.status,
        createdAt: deposit.createdAt,
        updatedAt: deposit.updatedAt,
        note: deposit.note,
        queueAhead,
        reviewHours,
      }),
    };
  });
}

function depositQueueSummary() {
  const pending = allDeposits().filter((deposit) => deposit.status === 'pending');
  const now = Date.now();
  const ages = pending
    .map((deposit) => (now - new Date(deposit.createdAt).getTime()) / 3_600_000)
    .filter((value) => Number.isFinite(value) && value >= 0);
  return {
    pending: pending.length,
    stale: pending.filter((deposit) => now - new Date(deposit.createdAt).getTime() >= 24 * 3_600_000).length,
    highRisk: pending.filter((deposit) => (deposit.risk?.score ?? 0) >= 40).length,
    oldestHours: ages.length ? Math.round(Math.max(...ages) * 10) / 10 : 0,
  };
}

function depositRiskFor(user: User, value: number) {
  const previous = allDeposits().filter((deposit) => deposit.userId === user.id);
  return depositRiskScore({
    ageDays: accountAgeDays(user),
    sameIpAccounts: sameIpCount(user, allUsers()),
    pendingDeposits: previous.filter((deposit) => deposit.status === 'pending').length,
    rejectedDeposits: previous.filter((deposit) => deposit.status === 'rejected').length,
    value,
    depositedTotal: user.depositedTotal,
    kycStatus: user.kyc?.status ?? 'none',
    selfExcluded: selfExcluded(user),
  });
}

function recordDepositEvent(
  user: User,
  stage: DepositStage,
  input: { amount?: number; items?: number; source?: string | null; ref?: string | null } = {},
) {
  try {
    recordDepositIntent({
      userId: user.id,
      stage,
      amount: input.amount,
      items: input.items,
      source: normalizeDepositSource(input.source, user.refSource),
      ref: input.ref ?? null,
    });
  } catch (error) {
    // Аналитика не должна ронять создание счёта или заявки.
    console.warn('[deposit-funnel] не удалось записать шаг', error);
  }
}
/** Предметы, по которым прямо сейчас идёт проверка инвентаря: два параллельных запроса не создадут дубль. */
const depositAssetsInFlight = new Set<string>();

function wearFromMarketName(marketHashName: string): Wear | null {
  const match = marketHashName.match(/\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/);
  return (match?.[1] as Wear | undefined) ?? null;
}

function priceItem(
  marketHashName: string,
  rawSteamOverrideRub?: number,
): {
  price: number;
  fairLiquidMedianRub: number;
  rawSteamPriceRub: number;
  manipulated: boolean;
  shieldReason: string | null;
  skinId: string | null;
  wear: Wear | null;
} {
  const matched = skinByMarketHashName(marketHashName);
  if (!matched) {
    return {
      price: 0,
      fairLiquidMedianRub: 0,
      rawSteamPriceRub: 0,
      manipulated: false,
      shieldReason: null,
      skinId: null,
      wear: wearFromMarketName(marketHashName),
    };
  }
  const wear = matched.wear ?? 'Field-Tested';
  const catalogBaselineRub = priceFor(matched.skin, wear);
  const simulatedRawSteam =
    rawSteamOverrideRub ??
    Math.round(catalogBaselineRub * (/Well-Worn|StatTrak/i.test(marketHashName) ? 1.42 : 1.08));
  const shield = evaluateSkinPriceManipulation({
    marketHashName,
    rawSteamPriceRub: simulatedRawSteam,
    catalogBaselineRub,
  });
  return {
    price: shield.safeDepositCreditRub,
    fairLiquidMedianRub: shield.fairLiquidMedianRub,
    rawSteamPriceRub: shield.rawSteamPriceRub,
    manipulated: shield.manipulated,
    shieldReason: shield.reason,
    skinId: matched.skin.id,
    wear,
  };
}

/**
 * Для предпросмотра владельца и dev-профилей без 17-значного SteamID64
 * формирует реалистичный Steam-инвентарь из живого каталога CS2, чтобы вкладка
 * «Скины из Steam» и антиманипуляционный щит цен работали в 1 клик.
 */
async function resolveUserSteamInventory(user: User): Promise<Awaited<ReturnType<typeof fetchSteamInventory>>> {
  const realSteamId = /^\d{17}$/.test(String(user.steamId ?? ''));
  if (realSteamId) {
    return fetchSteamInventory(user.steamId!);
  }
  if (!DEV_LOGIN) {
    return { ok: false, code: 'bad_steam_id' };
  }
  const claimed = new Set(
    allDeposits()
      .filter((deposit) => deposit.status !== 'rejected')
      .flatMap((deposit) => deposit.items.map((item) => item.assetId)),
  );
  const samplePool = allTargets()
    .filter((t) => t.price >= 85 && t.price <= 6_500 && !t.name.startsWith('★'))
    .slice(0, 48);
  const picks = [0, 5, 11, 17, 23, 29, 35, 41]
    .map((idx) => samplePool[idx % Math.max(1, samplePool.length)])
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  const wears: Wear[] = [
    'Field-Tested',
    'Minimal Wear',
    'Field-Tested',
    'Factory New',
    'Well-Worn',
    'Minimal Wear',
    'Field-Tested',
    'Battle-Scarred',
  ];
  const assets: SteamAsset[] = picks
    .map((item, idx) => {
      const wear = wears[idx % wears.length]!;
      const assetId = `demo-steam-${user.id.slice(0, 8)}-${idx}-${item.id}`;
      return {
        assetId,
        name: item.name,
        marketHashName: `${item.name} (${wear})`,
        image: item.image,
        rarity: item.rarity,
        wear,
        tradable: true,
        marketable: true,
      };
    })
    .filter((asset) => !claimed.has(asset.assetId));
  return { ok: true, assets };
}

app.get('/api/steam/inventory', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!user.steamId && !DEV_LOGIN) {
    return reply.status(409).send({ error: 'Сначала войдите через Steam', code: 'steam_required' });
  }
  if (selfExcluded(user)) {
    return reply.status(403).send({ error: 'На время паузы депозиты выключены', code: 'self_excluded' });
  }
  const result = await resolveUserSteamInventory(user);
  if (!result.ok) {
    const map: Record<string, { status: number; error: string }> = {
      private: { status: 403, error: 'Инвентарь закрыт: включите «Открытый» в настройках Steam' },
      unavailable: { status: 502, error: 'Steam не ответил — попробуйте через минуту' },
      rate_limited: { status: 429, error: 'Steam просит подождать: слишком много запросов' },
      bad_steam_id: { status: 409, error: 'Привяжите профиль Steam для чтения инвентаря' },
    };
    const entry = map[result.code] ?? map.unavailable;
    return reply.status(entry.status).send({ error: entry.error, code: `steam_${result.code}` });
  }
  const assets = result.assets
    .filter((asset) => asset.tradable && asset.marketable)
    .map((asset) => {
      const price = priceItem(asset.marketHashName);
      return {
        ...asset,
        price: price.price,
        fairLiquidMedianRub: price.fairLiquidMedianRub,
        rawSteamPriceRub: price.rawSteamPriceRub,
        manipulated: price.manipulated,
        shieldReason: price.shieldReason,
        matched: price.skinId !== null,
      };
    });
  return { assets, total: assets.length, matched: assets.filter((asset) => asset.matched).length };
});

app.post('/api/deposits', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (!user.steamId && !DEV_LOGIN) return reply.status(409).send({ error: 'Нужен вход через Steam', code: 'steam_required' });
  if (selfExcluded(user)) {
    return reply.status(403).send({ error: 'На время паузы депозиты выключены', code: 'self_excluded' });
  }
  if (user.blocked) return reply.status(403).send({ error: 'Аккаунт заблокирован', code: 'blocked' });
  const { assetIds, source: rawSource } = (req.body ?? {}) as { assetIds?: string[]; source?: unknown };
  if (!Array.isArray(assetIds) || assetIds.length === 0 || assetIds.length > DEPOSIT_MAX_ITEMS) {
    return reply.status(400).send({ error: `От 1 до ${DEPOSIT_MAX_ITEMS} предметов`, code: 'bad_items' });
  }
  const wanted = [...new Set(assetIds.map(String))];
  if (wanted.length !== assetIds.length) {
    return reply.status(400).send({ error: 'Предметы не должны повторяться', code: 'duplicate_items' });
  }
  if (limited(`deposit:${user.id}`, 4, 10_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Подождите немного.', code: 'rate_limited' });
  }

  /** Что уже принято/ждёт проверки — читаем до резервирования, без ожидания Steam. */
  const claimed = new Set(
    allDeposits()
      .filter((deposit) => deposit.status !== 'rejected')
      .flatMap((deposit) => deposit.items.map((item) => item.assetId)),
  );
  const reservedAssets: string[] = [];
  for (const assetId of wanted) {
    if (claimed.has(assetId) || depositAssetsInFlight.has(assetId)) {
      return reply.status(409).send({
        error: 'Один из предметов уже в заявке — обновите инвентарь',
        code: 'already_deposited',
      });
    }
    reservedAssets.push(assetId);
  }
  for (const assetId of reservedAssets) depositAssetsInFlight.add(assetId);
  try {
    const inventory = await resolveUserSteamInventory(user);
    if (!inventory.ok) {
      return reply.status(502).send({ error: 'Не удалось перечитать инвентарь Steam', code: `steam_${inventory.code}` });
    }
    /** Пока ходили в Steam, заявку мог создать параллельный запрос: проверяем ещё раз. */
    const claimedNow = new Set(
      allDeposits()
        .filter((deposit) => deposit.status !== 'rejected')
        .flatMap((deposit) => deposit.items.map((item) => item.assetId)),
    );
    const duplicate = wanted.find((assetId) => claimedNow.has(assetId));
    if (duplicate) {
      return reply.status(409).send({
        error: 'Один из предметов уже в заявке — обновите инвентарь',
        code: 'already_deposited',
      });
    }

    const byId = new Map<string, SteamAsset>(inventory.assets.map((asset) => [asset.assetId, asset]));
    const items: DepositItem[] = [];
    for (const assetId of wanted) {
      const asset = byId.get(assetId);
      if (!asset) return reply.status(409).send({ error: 'Предмет не найден в инвентаре — обновите список', code: 'asset_missing' });
      if (!asset.tradable || !asset.marketable) {
        return reply.status(409).send({ error: `«${asset.name}» нельзя передать`, code: 'not_tradable' });
      }
      const priced = priceItem(asset.marketHashName);
      if (!priced.skinId) {
        return reply.status(409).send({
          error: `«${asset.marketHashName}» нет в каталоге — принимаем только скины CS2`,
          code: 'unknown_item',
        });
      }
      items.push({
        assetId: asset.assetId,
        name: asset.name,
        marketHashName: asset.marketHashName,
        image: asset.image,
        wear: priced.wear,
        skinId: priced.skinId,
        price: priced.price,
      });
    }
    const totalValue = items.reduce((sum, item) => sum + item.price, 0);
    if (totalValue < 10) {
      return reply.status(400).send({ error: 'Минимальная сумма депозита — 10 ₽', code: 'below_minimum' });
    }
    const risk = depositRiskFor(user, totalValue);
    const created = await createDeposit({
      userId: user.id,
      items,
      totalValue,
      risk,
    });
    if (!created.ok) {
      return reply.status(409).send({
        error: 'Предмет уже в другой заявке — обновите инвентарь',
        code: 'already_deposited',
      });
    }
    const deposit = created.deposit;
    counters.depositsCreated += 1;
    recordDepositEvent(user, 'deposit_submitted', {
      amount: totalValue,
      items: items.length,
      source: rawSource as string | undefined,
      ref: deposit.id,
    });
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: user.name,
      action: 'deposit_created',
      target: `${user.name} (${user.id.slice(0, 8)})`,
      detail: `${items.length} шт. на ${totalValue} · риск ${risk.score}`,
    });
    return { deposit: publicDeposit(deposit) };
  } finally {
    for (const assetId of reservedAssets) depositAssetsInFlight.delete(assetId);
  }
});

app.post('/api/me/deposit-intent', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { stage: rawStage, amount, items, source } = (req.body ?? {}) as {
    stage?: unknown;
    amount?: unknown;
    items?: unknown;
    source?: unknown;
  };
  const stage = String(rawStage ?? '') as DepositStage;
  if (!CLIENT_DEPOSIT_STAGES.has(stage)) {
    return reply.status(400).send({ error: 'Неизвестный шаг воронки', code: 'bad_stage' });
  }
  if (limited(`deposit-intent:${user.id}`, 30, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто', code: 'rate_limited' });
  }
  const intent = recordDepositIntent({
    userId: user.id,
    stage,
    amount: Number(amount) || 0,
    items: Number(items) || 0,
    source: normalizeDepositSource(source, user.refSource),
  });
  return { ok: true, recorded: Boolean(intent), noAutoReminders: true };
});

app.get('/api/deposits', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  return { deposits: depositViewsFor(user.id) };
});

app.get('/api/admin/deposits', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { status } = req.query as { status?: string };
  const reviewHours = depositReviewHours(allDeposits());
  const rows = allDeposits()
    .filter((deposit) => (status ? deposit.status === status : true))
    .map((deposit) => {
      const owner = userById(deposit.userId);
      const ageHours = Math.max(0, Math.round(((Date.now() - new Date(deposit.createdAt).getTime()) / 3_600_000) * 10) / 10);
      return {
        ...deposit,
        userName: owner?.name ?? '—',
        steamId: owner?.steamId ?? null,
        tradeUrl: owner?.tradeUrl ?? '',
        ageHours: Number.isFinite(ageHours) ? ageHours : 0,
        stale: deposit.status === 'pending' && ageHours >= 24,
        queueAhead: deposit.status === 'pending' ? depositQueueAhead(deposit) : 0,
        timeline: depositTimeline({
          status: deposit.status,
          createdAt: deposit.createdAt,
          updatedAt: deposit.updatedAt,
          note: deposit.note,
          queueAhead: deposit.status === 'pending' ? depositQueueAhead(deposit) : 0,
          reviewHours,
        }),
      };
    })
    .sort((a, b) => {
      const pending = Number(b.status === 'pending') - Number(a.status === 'pending');
      if (pending !== 0) return pending;
      const risk = (b.risk?.score ?? 0) - (a.risk?.score ?? 0);
      if (risk !== 0) return risk;
      return b.createdAt.localeCompare(a.createdAt);
    });
  return { deposits: rows };
});

app.get('/api/admin/deposit-funnel', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { days } = req.query as { days?: string };
  const report = buildDepositFunnel(allDepositIntents(), { days: Number(days) || 30 });
  return {
    generatedAt: new Date().toISOString(),
    report,
    queue: depositQueueSummary(),
  };
});

async function acceptSkinDeposit(
  deposit: SkinDeposit,
  actor: string,
): Promise<{ ok: true; credited: number } | { ok: false; code: 'bad_status' | 'no_user' }> {
  if (deposit.status !== 'pending') return { ok: false, code: 'bad_status' };
  const user = userById(deposit.userId);
  if (!user) return { ok: false, code: 'no_user' };

  const at = new Date().toISOString();
  let credited = 0;
  for (const item of deposit.items) {
    if (!item.skinId) continue;
    const base = findTarget(item.skinId);
    if (!base) continue;
    const wear = item.wear ?? base.wear;
    const entry = {
      uid: randomUUID(),
      item: { ...base, wear, price: item.price || base.price },
      caseId: 'deposit',
      caseName: 'Депозит Steam',
      obtainedAt: at,
    };
    user.inventory.unshift(entry);
    credited += entry.item.price;
    addHistory(user, {
      id: entry.uid,
      kind: 'deposit',
      title: `Депозит: ${entry.item.name}`,
      item: entry.item,
      value: entry.item.price,
      at,
      detail: `asset ${item.assetId}`,
    });
  }
  user.depositedTotal += credited;
  notify(user, {
    kind: 'deposit',
    title: `Депозит принят: ${deposit.items.length} предметов`,
    body: `В инвентарь добавлено на ${credited} ₽`,
  });
  updateUser(user);
  deposit.status = 'accepted';
  deposit.updatedAt = at;
  await saveDepositDecision(deposit, false);
  counters.depositsAccepted += 1;
  recordDepositEvent(user, 'deposit_accepted', {
    amount: credited,
    items: deposit.items.length,
    ref: deposit.id,
  });
  addAudit({
    id: randomUUID(),
    at,
    actor,
    action: 'deposit_accepted',
    target: `${user.name} (${user.id.slice(0, 8)})`,
    detail: `${deposit.items.length} шт. на ${credited}`,
  });
  return { ok: true, credited };
}

async function rejectSkinDeposit(
  deposit: SkinDeposit,
  note: string | undefined,
  actor: string,
): Promise<{ ok: true } | { ok: false; code: 'bad_status' }> {
  if (deposit.status !== 'pending') return { ok: false, code: 'bad_status' };
  deposit.status = 'rejected';
  deposit.updatedAt = new Date().toISOString();
  if (note) deposit.note = note.slice(0, 200);
  await saveDepositDecision(deposit, true);
  addAudit({
    id: randomUUID(),
    at: deposit.updatedAt,
    actor,
    action: 'deposit_rejected',
    target: deposit.id.slice(0, 8),
    detail: note ?? '',
  });
  return { ok: true };
}

app.post('/api/admin/deposits/:id/accept', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const deposit = depositById((req.params as { id: string }).id);
  if (!deposit) return reply.status(404).send({ error: 'Заявка не найдена', code: 'not_found' });
  const result = await acceptSkinDeposit(deposit, process.env.ADMIN_NAME ?? 'admin');
  if (!result.ok) {
    return result.code === 'no_user'
      ? reply.status(404).send({ error: 'Пользователь не найден', code: 'no_user' })
      : reply.status(409).send({ error: 'Заявка уже обработана', code: 'bad_status' });
  }
  return { deposit: publicDeposit(deposit), credited: result.credited };
});

app.post('/api/admin/deposits/:id/reject', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const deposit = depositById((req.params as { id: string }).id);
  if (!deposit) return reply.status(404).send({ error: 'Заявка не найдена', code: 'not_found' });
  const { note } = (req.body ?? {}) as { note?: string };
  const result = await rejectSkinDeposit(deposit, note, process.env.ADMIN_NAME ?? 'admin');
  if (!result.ok) return reply.status(409).send({ error: 'Заявка уже обработана', code: 'bad_status' });
  return { deposit: publicDeposit(deposit) };
});

/**
 * Пакетная обработка очереди: владелец закрывает несколько обменов за раз.
 * Каждая заявка обрабатывается отдельно и возвращает свой результат: одна
 * ошибка не откатывает уже принятые. Максимум 20 — чтобы запрос не висел.
 */
app.post('/api/admin/deposits/bulk', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { ids, action, note } = (req.body ?? {}) as {
    ids?: unknown;
    action?: unknown;
    note?: unknown;
  };
  if (action !== 'accept' && action !== 'reject') {
    return reply.status(400).send({ error: 'action: accept или reject', code: 'bad_action' });
  }
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 20) {
    return reply.status(400).send({ error: 'От 1 до 20 заявок', code: 'bad_ids' });
  }
  const unique = [...new Set(ids.map(String))];
  if (unique.length !== ids.length) {
    return reply.status(400).send({ error: 'Заявки не должны повторяться', code: 'duplicate_ids' });
  }
  const actor = process.env.ADMIN_NAME ?? 'admin';
  const results: { id: string; ok: boolean; credited?: number; code?: string }[] = [];
  for (const id of unique) {
    const deposit = depositById(id);
    if (!deposit) {
      results.push({ id, ok: false, code: 'not_found' });
      continue;
    }
    try {
      if (action === 'accept') {
        const result = await acceptSkinDeposit(deposit, actor);
        results.push(result.ok ? { id, ok: true, credited: result.credited } : { id, ok: false, code: result.code });
      } else {
        const result = await rejectSkinDeposit(deposit, typeof note === 'string' ? note : undefined, actor);
        results.push(result.ok ? { id, ok: true } : { id, ok: false, code: result.code });
      }
    } catch (error) {
      console.warn('[deposits] bulk', id, error);
      results.push({ id, ok: false, code: 'save_failed' });
    }
  }
  const done = results.filter((entry) => entry.ok).length;
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor,
    action: action === 'accept' ? 'deposits_bulk_accepted' : 'deposits_bulk_rejected',
    target: `${done} из ${unique.length}`,
    detail: unique.slice(0, 5).join(', '),
  });
  return { results, accepted: action === 'accept' ? done : 0, rejected: action === 'reject' ? done : 0 };
});

/* ─────────────────────────── открытие кейса ─────────────────────────── */

const rate = new Map<string, number[]>();
const idempotent = new Map<string, { at: number; payload: unknown }>();
const RATE_KEYS_SOFT_LIMIT = 4000;
const IDEMPOTENT_TTL_MS = 10 * 60_000;
const IDEMPOTENT_SOFT_LIMIT = 2500;

/**
 * Ключи лимитера живут в памяти. Без уборки поток случайных IP/ключей
 * превращается в утечку: раз в несколько тысяч запросов выбрасываем всё,
 * что точно старше самого длинного окна (1 час).
 */
function limited(userId: string, limit = 8, windowMs = 3000): boolean {
  const now = Date.now();
  if (rate.size > RATE_KEYS_SOFT_LIMIT) {
    const staleBefore = now - 3_600_000;
    for (const [key, values] of rate) {
      const last = values[values.length - 1] ?? 0;
      if (last < staleBefore) rate.delete(key);
    }
  }
  const stamps = (rate.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (stamps.length >= limit) return true;
  stamps.push(now);
  rate.set(userId, stamps);
  return false;
}

function cachedIdempotent(key: string): unknown | undefined {
  const cached = idempotent.get(key);
  if (!cached) return undefined;
  if (Date.now() - cached.at >= IDEMPOTENT_TTL_MS) {
    idempotent.delete(key);
    return undefined;
  }
  return cached.payload;
}

/** Идемпотентные ответы не должны расти бесконечно: старые вытесняем пачкой. */
function rememberIdempotent(key: string, payload: unknown): void {
  if (idempotent.size >= IDEMPOTENT_SOFT_LIMIT) {
    const cutoff = Date.now() - IDEMPOTENT_TTL_MS;
    for (const [entryKey, entry] of idempotent) {
      if (entry.at < cutoff) idempotent.delete(entryKey);
    }
    if (idempotent.size >= IDEMPOTENT_SOFT_LIMIT) idempotent.clear();
  }
  idempotent.set(key, { at: Date.now(), payload });
}

function reelFor(caseId: string, winnerIndex: number, prize: ReturnType<typeof drawItem>) {
  const record = rawCase(caseId)!;
  const reel = Array.from({ length: 62 }, () => randomItemOf(record));
  reel[winnerIndex] = prize;
  return reel;
}

/**
 * Пожизненный прогресс по кейсу. Хранится отдельно от истории: история обрезается,
 * а звание не должно «сгорать» после сотни открытий.
 */
function bumpCaseStat(user: User, caseId: string, price: number, prizePrice: number): void {
  const current: CaseStat = user.caseStats?.[caseId] ?? {
    opens: 0,
    spent: 0,
    won: 0,
    best: 0,
    lastAt: new Date().toISOString(),
  };
  user.caseStats = {
    ...(user.caseStats ?? {}),
    [caseId]: {
      opens: current.opens + 1,
      spent: current.spent + Math.max(0, price),
      won: current.won + Math.max(0, prizePrice),
      best: Math.max(current.best, prizePrice),
      lastAt: new Date().toISOString(),
    },
  };
}

/** Квитанция открытия: без серверного сида, только его хеш до ротации. */
function recordFairReceipt(
  user: User,
  entry: {
    uid: string;
    obtainedAt: string;
    caseId: string;
    caseName: string;
    item: { id: string; name: string; price: number };
  },
  roll: string,
  nonce: number,
  clientSeed: string,
  serverSeedHash: string,
): void {
  const receipt: FairReceipt = {
    id: entry.uid,
    at: entry.obtainedAt,
    game: 'case',
    caseId: entry.caseId,
    caseName: entry.caseName,
    itemId: entry.item.id,
    itemName: entry.item.name,
    itemPrice: entry.item.price,
    roll,
    nonce,
    clientSeed,
    serverSeedHash,
  };
  user.fairReceipts = [receipt, ...(user.fairReceipts ?? [])].slice(0, 60);
}

app.post('/api/cases/:id/open', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  counters.opens += 1;
  const { id } = req.params as { id: string };
  const record = rawCase(id);
  if (!record) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  if (limited(user.id)) return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  const idempotencyId = idempotencyKey ? `${user.id}:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = cachedIdempotent(idempotencyId);
    if (cached !== undefined) return cached;
  }

  const price = effectiveCasePrice(record);
  if (!guardPlay(user, reply, price)) return;

  if (user.balance < price) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  const openExposure = evaluateCaseOpenExposure({
    casePriceRub: price,
    count: 1,
    topPrizeRub: record.topItem.price,
    playerRealDepositsRub: user.depositedTotal,
    availablePrizePoolRub: liveHousePoolSnapshot(economyConfig.targetRtp).availablePrizePoolRub,
    isTestAccount:
      isTestAccountName(user.name) ||
      isAutomatedSmokeAccountName(user.name) ||
      user.steamId === 'dev-preview-owner',
  });
  if (!openExposure.allowed) {
    return reply.status(403).send({
      error: openExposure.reason ?? 'Коллекция доступна после пополнения счёта',
      code: openExposure.code ?? 'vip_deposit_required',
    });
  }

  applyBalance(user, -price, 'purchase', `кейс: ${record.name}`);
  user.stats.spent += price;
  user.nonce += 1;

  const serverSeed = secretOf(user.id);
  const roll = provableRoll(serverSeed, user.clientSeed, user.nonce, record.id);
  const prize = drawItem(record, roll, hexToUnit(roll, 2));
  const eligibleForGuarantee = user.depositedTotal > 0 || isTestAccountName(user.name);
  const guarantee = eligibleForGuarantee
    ? firstCaseGuarantee(price, prize.price, Boolean(user.firstCaseGuaranteeUsed))
    : null;
  // Гарантия «один раз» списывается только реальной выплатой: если первый дроп
  // оказался не ниже порога, обещание остаётся в силе до первой доплаты.
  if (guarantee) user.firstCaseGuaranteeUsed = true;
  const winIndex = 55;

  const inventoryItem = {
    uid: randomUUID(),
    item: prize,
    caseId: record.id,
    caseName: record.name,
    obtainedAt: new Date().toISOString(),
  };
  user.inventory.unshift(inventoryItem);
  user.stats.opened += 1;
  user.stats.won += prize.price;
  trackMode(user, 'cases', price, prize.price);
  user.stats.best = Math.max(user.stats.best, prize.price);
  bumpCaseStat(user, record.id, price, prize.price);
  recordFairReceipt(user, inventoryItem, roll, user.nonce, user.clientSeed, user.serverSeedHash);
  recordWager(user, price);
  trackAction(user, 'opens', 1);
  trackAction(user, 'bestDrop', prize.price);
  addHistory(user, {
    id: inventoryItem.uid,
    kind: 'open',
    title: record.name,
    item: prize,
    value: prize.price,
    at: inventoryItem.obtainedAt,
    detail: `nonce ${user.nonce}`,
  });
  if (guarantee) {
    applyBalance(user, guarantee.amount, 'bonus', `гарантия первого кейса · ${record.name}`);
    addHistory(user, {
      id: randomUUID(),
      kind: 'bonus',
      title: 'Гарантия первого кейса',
      value: guarantee.amount,
      at: inventoryItem.obtainedAt,
      detail:
        guarantee.amount >= FIRST_CASE_GUARANTEE_MAX && prize.price + guarantee.amount < guarantee.floor
          ? `+${guarantee.amount} ₽ (максимальный бонус защиты первого кейса)`
          : `добрали до ${guarantee.floor} ₽ (${guarantee.percent}% цены)`,
    });
  }
  updateUser(user);

  const drop: DropEvent = {
    id: inventoryItem.uid,
    userName: user.name,
    avatar: user.avatar,
    item: prize,
    caseId: record.id,
    caseName: record.name,
    casePrice: price,
    at: inventoryItem.obtainedAt,
  };
  pushFeed(drop);
  broadcast({ type: 'drop', drop });

  const payload: OpenResult = {
    item: inventoryItem,
    reel: reelFor(record.id, winIndex, prize),
    winIndex,
    balance: user.balance,
    nonce: user.nonce,
    clientSeed: user.clientSeed,
    serverSeedHash: user.serverSeedHash,
    roll,
    guarantee,
  };

  if (idempotencyId) rememberIdempotent(idempotencyId, payload);
  return payload;
});

app.post('/api/cases/:id/open-batch', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = req.params as { id: string };
  const record = rawCase(id);
  if (!record) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  const count = Math.max(1, Math.min(5, Math.round(Number((req.body as { count?: number } | null)?.count) || 1)));
  const price = effectiveCasePrice(record);
  const total = price * count;
  if (limited(user.id)) return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  if (!guardPlay(user, reply, total)) return;
  if (user.balance < total) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  const batchExposure = evaluateCaseOpenExposure({
    casePriceRub: price,
    count,
    topPrizeRub: record.topItem.price,
    playerRealDepositsRub: user.depositedTotal,
    availablePrizePoolRub: liveHousePoolSnapshot(economyConfig.targetRtp).availablePrizePoolRub,
    isTestAccount:
      isTestAccountName(user.name) ||
      isAutomatedSmokeAccountName(user.name) ||
      user.steamId === 'dev-preview-owner',
  });
  if (!batchExposure.allowed) {
    return reply.status(403).send({
      error: batchExposure.reason ?? 'Мульти-открытие доступно после пополнения счёта',
      code: batchExposure.code ?? 'vip_deposit_required',
    });
  }

  const items: OpenResult[] = [];
  let bestPrize = 0;
  for (let index = 0; index < count; index += 1) {
    applyBalance(user, -price, 'purchase', `кейс: ${record.name}`);
    user.stats.spent += price;
    user.nonce += 1;
    const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, record.id);
    const prize = drawItem(record, roll, hexToUnit(roll, 2));
    const eligibleForGuarantee = user.depositedTotal > 0 || isTestAccountName(user.name);
    const guarantee = eligibleForGuarantee
      ? firstCaseGuarantee(price, prize.price, Boolean(user.firstCaseGuaranteeUsed))
      : null;
    if (guarantee) user.firstCaseGuaranteeUsed = true;
    const inventoryItem = {
      uid: randomUUID(),
      item: prize,
      caseId: record.id,
      caseName: record.name,
      obtainedAt: new Date().toISOString(),
    };
    user.inventory.unshift(inventoryItem);
    user.stats.opened += 1;
    user.stats.won += prize.price;
    trackMode(user, 'cases', price, prize.price);
    user.stats.best = Math.max(user.stats.best, prize.price);
    bumpCaseStat(user, record.id, price, prize.price);
    recordFairReceipt(user, inventoryItem, roll, user.nonce, user.clientSeed, user.serverSeedHash);
    bestPrize = Math.max(bestPrize, prize.price);
    addHistory(user, {
      id: inventoryItem.uid,
      kind: 'open',
      title: record.name,
      item: prize,
      value: prize.price,
      at: inventoryItem.obtainedAt,
      detail: `nonce ${user.nonce} · ×${count}`,
    });
    if (guarantee) {
      applyBalance(user, guarantee.amount, 'bonus', `гарантия первого кейса · ${record.name}`);
      addHistory(user, {
        id: randomUUID(),
        kind: 'bonus',
        title: 'Гарантия первого кейса',
        value: guarantee.amount,
        at: inventoryItem.obtainedAt,
        detail:
          guarantee.amount >= FIRST_CASE_GUARANTEE_MAX && prize.price + guarantee.amount < guarantee.floor
            ? `+${guarantee.amount} ₽ (максимальный бонус защиты первого кейса)`
            : `добрали до ${guarantee.floor} ₽ (${guarantee.percent}% цены)`,
      });
    }
    const drop: DropEvent = {
      id: inventoryItem.uid,
      userName: user.name,
      avatar: user.avatar,
      item: prize,
      caseId: record.id,
      caseName: record.name,
      casePrice: price,
      at: inventoryItem.obtainedAt,
    };
    pushFeed(drop);
    broadcast({ type: 'drop', drop });
    items.push({
      item: inventoryItem,
      reel: reelFor(record.id, 55, prize),
      winIndex: 55,
      balance: 0,
      nonce: user.nonce,
      clientSeed: user.clientSeed,
      serverSeedHash: user.serverSeedHash,
      roll,
      guarantee,
    });
  }
  recordWager(user, total);
  trackAction(user, 'opens', count);
  trackAction(user, 'bestDrop', bestPrize);
  if (count > 1) trackAction(user, 'multiOpens', 1);
  updateUser(user);
  for (const entry of items) entry.balance = user.balance;
  return { items, balance: user.balance, spent: total, nonce: user.nonce };
});

/* ─────────────────────────── раскладки (контракт) ─────────────────────────── */

const CONTRACT_MIN_ITEMS = 3;
const CONTRACT_MAX_ITEMS = 10;

app.post('/api/contract/preview', async (req, reply) => {
  const viewer = currentUser(req);
  const body = (req.body ?? {}) as { stakeUids?: unknown; stakeValue?: unknown };
  let stakeValue = 0;
  let stakeFloatInputs: Cs2TradeUpFloatInput[] = [];
  if (viewer && Array.isArray(body.stakeUids) && body.stakeUids.length > 0) {
    const unique = [...new Set(body.stakeUids.map(String))];
    const stakes = unique
      .map((uid) => viewer.inventory.find((it) => it.uid === uid))
      .filter((entry): entry is InventoryItem => Boolean(entry));
    stakeValue = stakes.reduce((sum, entry) => sum + entry.item.price, 0);
    // Собираем float входных предметов для прогноза CS2 Source 2 Trade-Up.
    stakeFloatInputs = stakes.map((entry) => ({ float: entry.item.float }));
  } else if (typeof body.stakeValue === 'number' && Number.isFinite(body.stakeValue)) {
    stakeValue = Math.max(0, Math.round(body.stakeValue));
  }
  if (stakeValue <= 0) {
    return reply.status(400).send({ error: 'Выберите предметы для расчёта контракта', code: 'bad_stake' });
  }
  const pool = liveHousePoolSnapshot(economyConfig.targetRtp);
  const safeCap = Math.max(Math.round(stakeValue * 1.6), pool.maxSingleDropCapRub);
  const distribution = solveContractDistribution({
    stakeValue,
    catalog: allTargets(),
    targetRtp: economy().targetRtp,
    maxPayoutCapRub: safeCap,
    maxSlots: 10,
  });
  // Прогноз float крафта: по выбранным входным предметам считаем нормализованное
  // среднее и мапим в диапазон выхода самого вероятного слота распределения.
  const topSlot = [...distribution.slots].sort((a, b) => b.tickets - a.tickets)[0];
  const floatPrediction =
    stakeFloatInputs.length > 0 && topSlot
      ? predictCs2TradeUpFloat(stakeFloatInputs, 0.0001, 0.9999)
      : undefined;
  return { distribution, floatPrediction };
});

app.post('/api/contract', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  counters.contracts += 1;
  const { stakeUids } = (req.body ?? {}) as { stakeUids?: string[] };
  if (!guardPlay(user, reply)) return;
  if (!Array.isArray(stakeUids) || stakeUids.length < CONTRACT_MIN_ITEMS || stakeUids.length > CONTRACT_MAX_ITEMS) {
    return reply.status(400).send({
      error: `В контракте от ${CONTRACT_MIN_ITEMS} до ${CONTRACT_MAX_ITEMS} предметов`,
      code: 'bad_stake',
    });
  }
  const unique = [...new Set(stakeUids)];
  if (unique.length !== stakeUids.length) {
    return reply.status(400).send({ error: 'Предметы не должны повторяться', code: 'duplicate_stake' });
  }
  const stakes = unique
    .map((uid) => user.inventory.find((entry) => entry.uid === uid))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  if (stakes.length !== unique.length) {
    return reply.status(400).send({ error: 'Предмет не найден в инвентаре', code: 'missing_stake' });
  }
  if (limited(user.id, 5, 3000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  const idempotencyId = idempotencyKey ? `${user.id}:contract:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = cachedIdempotent(idempotencyId);
    if (cached !== undefined) return cached;
  }

  const stakeValue = stakes.reduce((sum, entry) => sum + entry.item.price, 0);
  const maxSafeStake = Math.floor(maxCatalogTargetPrice() * 1.15);
  if (stakeValue > maxSafeStake) {
    return reply.status(400).send({
      error: `Сумма набора выше потолка каталога (${maxSafeStake} ₽): уберите самый дорогой скин`,
      code: 'stake_above_catalog',
    });
  }

  const pool = liveHousePoolSnapshot(economyConfig.targetRtp);
  const safeCap =
    isTestAccountName(user.name) || user.steamId === DEV_PREVIEW_STEAM_ID
      ? Math.round(stakeValue * 4)
      : Math.max(Math.round(stakeValue * 1.6), pool.maxSingleDropCapRub);
  const distribution = solveContractDistribution({
    stakeValue,
    catalog: allTargets(),
    targetRtp: economy().targetRtp,
    maxPayoutCapRub: safeCap,
    maxSlots: 10,
  });

  user.nonce += 1;
  const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, `contract:${stakeValue}`);
  const picked = pickContractSlotByUnit(distribution, hexToUnit(roll, 0));
  const target = picked?.slot.item ?? nearestTarget(Math.max(1, Math.round(stakeValue * economy().targetRtp)));
  if (!target) return reply.status(503).send({ error: 'Каталог пуст', code: 'empty' });
  const factor = Math.round((target.price / Math.max(1, stakeValue)) * 1000) / 1000;

  const removed = new Set(unique);
  user.inventory = user.inventory.filter((entry) => !removed.has(entry.uid));
  // Прогноз float по формуле CS2 Source 2 Trade-Up: нормализуем float входных
  // предметов, усредняем и мапим в выходной предмет. Штампуем реалистичный
  // wear/float на итоговый скин — как в боевом клиенте CS2.
  const floatInputs: Cs2TradeUpFloatInput[] = stakes.map((entry) => ({ float: entry.item.float }));
  const floatPrediction = predictCs2TradeUpFloat(floatInputs, 0.0001, 0.9999);
  const craftedTarget: Item = {
    ...target,
    float: floatPrediction.outputFloat,
    wear: floatPrediction.outputWear,
  };
  const item = {
    uid: randomUUID(),
    item: craftedTarget,
    caseId: 'contract',
    caseName: 'Раскладка',
    obtainedAt: new Date().toISOString(),
  };
  user.inventory.unshift(item);
  user.stats.contracts += 1;
  user.stats.won += craftedTarget.price;
  user.stats.contractWon = (user.stats.contractWon ?? 0) + craftedTarget.price;
  trackMode(user, 'contract', stakeValue, craftedTarget.price);
  user.stats.best = Math.max(user.stats.best, craftedTarget.price);

  trackAction(user, 'contracts', 1);
  trackAction(user, 'bestDrop', craftedTarget.price);
  addHistory(user, {
    id: randomUUID(),
    kind: 'contract',
    title: `Раскладка: ${craftedTarget.name}`,
    item: craftedTarget,
    value: craftedTarget.price,
    at: item.obtainedAt,
    detail: `${stakes.length} шт. на ${stakeValue} → ${Math.round(factor * 100)}% · float ${floatPrediction.outputFloat.toFixed(4)} (${floatPrediction.outputWearCode}) · nonce ${user.nonce}`,
  });
  updateUser(user);

  if (craftedTarget.price >= 300) {
    const drop: DropEvent = {
      id: item.uid,
      userName: user.name,
      avatar: user.avatar,
      item: craftedTarget,
      caseName: 'Раскладка',
      at: item.obtainedAt,
    };
    pushFeed(drop);
    broadcast({ type: 'drop', drop });
  }

  const payload: ContractResult = {
    item,
    stakeValue,
    factor,
    roll,
    nonce: user.nonce,
    serverSeedHash: user.serverSeedHash,
    floatPrediction,
  };
  if (idempotencyId) rememberIdempotent(idempotencyId, payload);
  return payload;
});

/* ─────────────────────────── обменник скинов (Skin Changer) ─────────────────────────── */

app.post('/api/changer/quote', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const body = (req.body ?? {}) as { uids?: unknown; targetId?: unknown };
  const uids = Array.isArray(body.uids) ? [...new Set(body.uids.map((v) => String(v)))].filter(Boolean) : [];
  const target = findTarget(String(body.targetId ?? ''));
  if (!target) return reply.status(404).send({ error: 'Целевой скин не найден в каталоге', code: 'target_not_found' });
  const entries = uids
    .map((uid) => user.inventory.find((entry) => entry.uid === uid))
    .filter((entry): entry is InventoryItem => Boolean(entry));
  const quote = quoteSkinExchange({
    sourcePrices: entries.map((e) => e.item.price),
    targetPrice: target.price,
    userBalance: user.balance,
    changerEdge: economy().changerEdge,
    sellbackRate: economy().sellbackRate,
  });
  return { quote, target };
});

app.post('/api/inventory/exchange', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (limited(user.id)) return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });

  const body = (req.body ?? {}) as { uids?: unknown; targetId?: unknown };
  if (!Array.isArray(body.uids)) {
    return reply.status(400).send({ error: 'Выберите предметы для обмена', code: 'bad_uids' });
  }
  const uids = [...new Set(body.uids.map((v) => String(v)))].filter(Boolean);
  if (uids.length === 0 || uids.length > CHANGER_MAX_ITEMS) {
    return reply.status(400).send({ error: `В обмене участвует от 1 до ${CHANGER_MAX_ITEMS} предметов`, code: 'bad_count' });
  }
  const target = findTarget(String(body.targetId ?? ''));
  if (!target) return reply.status(404).send({ error: 'Целевой скин не найден', code: 'target_not_found' });

  const entries = uids
    .map((uid) => user.inventory.find((entry) => entry.uid === uid))
    .filter((entry): entry is InventoryItem => Boolean(entry));
  if (entries.length !== uids.length) {
    return reply.status(409).send({ error: 'Один из выбранных предметов уже отсутствует в инвентаре', code: 'item_missing' });
  }

  const quote = quoteSkinExchange({
    sourcePrices: entries.map((e) => e.item.price),
    targetPrice: target.price,
    userBalance: user.balance,
    changerEdge: economy().changerEdge,
    sellbackRate: economy().sellbackRate,
  });
  if (!quote.ok) {
    if (quote.reason === 'insufficient_balance') {
      return reply.status(402).send({
        error: `Для доплаты не хватает ${quote.cashTopUp - user.balance} ₽ на балансе`,
        code: 'insufficient_funds',
        quote,
      });
    }
    if (quote.reason === 'target_too_cheap') {
      return reply.status(400).send({
        error: 'Выберите более ценный скин (не ниже половины обменного бюджета)',
        code: 'target_too_cheap',
        quote,
      });
    }
    return reply.status(400).send({ error: 'Некорректные параметры обмена', code: quote.reason ?? 'bad_exchange' });
  }

  if (quote.cashTopUp > 0 && !guardPlay(user, reply, quote.cashTopUp)) return;

  const removed = new Set(uids);
  user.inventory = user.inventory.filter((entry) => !removed.has(entry.uid));

  if (quote.cashTopUp > 0) {
    applyBalance(user, -quote.cashTopUp, 'purchase', `доплата обмена: ${target.name}`);
    user.stats.spent += quote.cashTopUp;
    recordWager(user, quote.cashTopUp);
  } else if (quote.cashChange > 0) {
    applyBalance(user, quote.cashChange, 'sale', `сдача обмена: ${target.name}`);
  }

  const createdItem: InventoryItem = {
    uid: randomUUID(),
    item: target,
    caseId: 'changer',
    caseName: 'Обменник',
    obtainedAt: new Date().toISOString(),
  };
  user.inventory.unshift(createdItem);
  user.stats.exchanges = (user.stats.exchanges ?? 0) + 1;
  user.stats.won += target.price;
  user.stats.changerWon = (user.stats.changerWon ?? 0) + target.price;
  user.stats.best = Math.max(user.stats.best, target.price);
  trackMode(user, 'contract', quote.grossIn, target.price + quote.cashChange - quote.cashTopUp);

  addHistory(user, {
    id: randomUUID(),
    kind: 'contract',
    title: `Обмен: ${target.name}`,
    item: target,
    value: target.price,
    at: createdItem.obtainedAt,
    detail: `${entries.length} шт. (${quote.grossIn})${quote.cashTopUp > 0 ? ` + ${quote.cashTopUp} с баланса` : ''}${
      quote.cashChange > 0 ? ` · сдача +${quote.cashChange}` : ''
    }`,
  });
  updateUser(user);

  if (target.price >= 500) {
    const drop: DropEvent = {
      id: createdItem.uid,
      userName: user.name,
      avatar: user.avatar,
      item: target,
      caseName: 'Обменник',
      at: createdItem.obtainedAt,
    };
    pushFeed(drop);
    broadcast({ type: 'drop', drop });
  }

  return {
    item: createdItem,
    quote,
    balance: user.balance,
  };
});

/** Демо-пополнение баланса на предпросмотре стенда: строго под флагом DEV_LOGIN (в production даёт 404). */
app.post('/api/wallet/demo-topup', async (req, reply) => {
  if (!DEV_LOGIN) return reply.status(404).send({ error: 'Не найдено', code: 'not_found' });
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (limited(`demo-topup:${user.id}`, 6, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Подождите минуту.', code: 'rate_limited' });
  }
  const raw = Math.round(Number(((req.body ?? {}) as { amount?: unknown }).amount));
  if (!Number.isFinite(raw) || raw < 100 || raw > 50_000) {
    return reply.status(400).send({ error: 'Сумма от 100 до 50 000', code: 'bad_amount' });
  }
  const nowMs = Date.now();
  const validCoupon =
    user.activeDepositCoupon && new Date(user.activeDepositCoupon.expiresAt).getTime() > nowMs
      ? user.activeDepositCoupon
      : null;
  const firstBonusPct = economy().depositBonusPercent;
  const basePct = validCoupon
    ? Math.max(firstBonusPct, validCoupon.percent)
    : !user.depositBonusUsed && user.depositedTotal === 0
      ? firstBonusPct
      : 0;
  const tieredQuote = validCoupon
    ? computeTieredDepositBonus(raw, basePct, economy().depositBonusMax)
    : null;
  const activePct = tieredQuote ? tieredQuote.effectivePercent : basePct;
  const firstBonus = tieredQuote
    ? tieredQuote.bonusRub
    : activePct > 0
      ? Math.min(economy().depositBonusMax, Math.round((raw * activePct) / 100))
      : 0;
  applyBalance(user, raw, 'deposit', 'пополнение баланса');
  if (firstBonus > 0) {
    if (!validCoupon) user.depositBonusUsed = true;
    user.activeDepositCoupon = null;
    if (tieredQuote?.grantsFreeDrumSpin) {
      user.lastDrumSpinAt = null;
    }
    applyBalance(
      user,
      firstBonus,
      'bonus',
      validCoupon ? `буст пополнения +${activePct}%` : 'бонус первого пополнения',
    );
  }
  user.depositedTotal += raw;
  addHistory(user, {
    id: randomUUID(),
    kind: 'deposit',
    title: `Пополнение +${raw}`,
    value: raw + firstBonus,
    at: new Date().toISOString(),
    detail: firstBonus > 0 ? `включая бонус +${firstBonus} (${activePct}%)` : 'зачислено на счёт',
  });
  updateUser(user);
  return {
    ok: true,
    amount: raw,
    bonus: firstBonus,
    effectivePercent: activePct,
    freeDrumSpin: Boolean(tieredQuote?.grantsFreeDrumSpin),
    balance: user.balance,
  };
});

app.post('/api/inventory/:uid/sell', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { uid } = req.params as { uid: string };
  const sold = sellItem(user, uid, economy().sellbackRate);
  if (!sold) return reply.status(404).send({ error: 'Предмет не найден', code: 'not_found' });
  bumpPlayerStat(user, 'sales');
  trackAction(user, 'sales', 1);
  updateUser(user);
  return { balance: user.balance, sold };
});

/**
 * Продажа дубликатов в 1 клик (P43): оставляет на складе самую дорогую копию каждого скина,
 * а все повторы выкупает на баланс за 90% цены (+10% комиссия выкупа владельцу).
 */
app.post('/api/inventory/sell-duplicates', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (limited(`sell-dup:${user.id}`, 10, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const bestBySkinId = new Map<string, { uid: string; price: number }>();
  for (const entry of user.inventory) {
    const prev = bestBySkinId.get(entry.item.id);
    if (!prev || entry.item.price > prev.price) {
      bestBySkinId.set(entry.item.id, { uid: entry.uid, price: entry.item.price });
    }
  }
  const keepUids = new Set([...bestBySkinId.values()].map((v) => v.uid));
  const duplicateUids = user.inventory
    .filter((entry) => !keepUids.has(entry.uid))
    .slice(0, 50)
    .map((entry) => entry.uid);
  if (duplicateUids.length === 0) {
    return reply.status(400).send({ error: 'На складе нет дубликатов для продажи', code: 'no_duplicates' });
  }
  let credited = 0;
  const soldUids: string[] = [];
  for (const uid of duplicateUids) {
    const idx = user.inventory.findIndex((entry) => entry.uid === uid);
    if (idx < 0) continue;
    const [entry] = user.inventory.splice(idx, 1)!;
    const gain = Math.max(1, Math.round(entry.item.price * economy().sellbackRate));
    user.stats.soldValue = Math.round((user.stats.soldValue ?? 0) + entry.item.price);
    user.stats.soldPayout = Math.round((user.stats.soldPayout ?? 0) + gain);
    applyBalance(user, gain, 'sale', `продажа дубля: ${entry.item.name}`);
    credited += gain;
    soldUids.push(entry.uid);
    bumpPlayerStat(user, 'sales');
    trackAction(user, 'sales', 1);
  }
  updateUser(user);
  return { ok: true, count: soldUids.length, amount: credited, soldUids, balance: user.balance };
});

/**
 * P46-04: Авто-конвертация спящих мелких дропов (старше 72 ч, < 100 ₽)
 * с бонусом +3% поверх sellback. Предпросмотр — без списаний.
 */
app.get('/api/inventory/sleeping-drops', async (req) => {
  const user = currentUser(req);
  if (!user) {
    return { eligible: [], totalCount: 0, totalPayout: 0, maxPriceRub: 100, thresholdHours: 72 };
  }
  const eco = economy();
  const report = findSleepingDrops(user.inventory, {
    maxPriceRub: 100,
    thresholdHours: 72,
    bonusFraction: 0.03,
    sellbackRate: eco.sellbackRate,
  });
  return report;
});

app.post('/api/inventory/convert-sleeping-drops', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (limited(`sleep-conv:${user.id}`, 6, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const eco = economy();
  const safety = sleepingDropsSafe({ sellbackRate: eco.sellbackRate, bonusFraction: 0.03 });
  if (!safety.ok) {
    return reply.status(409).send({ error: safety.reason ?? 'Конвертация временно недоступна', code: 'unsafe_rate' });
  }
  const body = req.body as { uids?: string[] } | null;
  const requestedUids = body?.uids;
  const report = findSleepingDrops(user.inventory, {
    maxPriceRub: 100,
    thresholdHours: 72,
    bonusFraction: 0.03,
    sellbackRate: eco.sellbackRate,
  });
  // Если переданы конкретные uid — конвертируем только их (из числа eligible),
  // иначе — все eligible сразу.
  const eligibleUids = new Set(report.eligible.map((c) => c.uid));
  const targets = requestedUids
    ? requestedUids.filter((uid) => eligibleUids.has(uid))
    : report.eligible.map((c) => c.uid);
  if (targets.length === 0) {
    return reply.status(400).send({ error: 'Нет спящих дропов для конвертации', code: 'no_sleeping_drops' });
  }
  const effectiveRate = Math.min(1, eco.sellbackRate + 0.03);
  let credited = 0;
  const convertedUids: string[] = [];
  for (const uid of targets) {
    const idx = user.inventory.findIndex((entry) => entry.uid === uid);
    if (idx < 0) continue;
    const [entry] = user.inventory.splice(idx, 1)!;
    const gain = Math.max(1, Math.round(entry.item.price * effectiveRate));
    user.stats.soldValue = Math.round((user.stats.soldValue ?? 0) + entry.item.price);
    user.stats.soldPayout = Math.round((user.stats.soldPayout ?? 0) + gain);
    applyBalance(user, gain, 'sale', `авто-конвертация: ${entry.item.name}`);
    credited += gain;
    convertedUids.push(entry.uid);
    bumpPlayerStat(user, 'sales');
    trackAction(user, 'sales', 1);
  }
  updateUser(user);
  return {
    ok: true,
    count: convertedUids.length,
    amount: credited,
    convertedUids,
    bonusPct: 3,
    balance: user.balance,
  };
});

/**
 * Реактивационный оффер «Второе дыхание +15%» (P43):
 * выдаётся игрокам с остатком ниже 50 ₽, если ProfitValve не в режиме торможения бонусов.
 */
app.get('/api/me/reactivation-offer', async (req) => {
  const user = currentUser(req);
  if (!user) {
    return { active: false, bonusPct: 0, maxBonusRub: 0, promoCode: 'SECONDWIND15' };
  }
  const inventoryValue = user.inventory.reduce((sum, entry) => sum + entry.item.price, 0);
  const valve = currentProfitValve();
  const eligible = user.balance + inventoryValue < 50 && !valve.bonusThrottleActive;
  return {
    active: eligible,
    bonusPct: eligible ? 15 : economy().depositBonusPercent,
    maxBonusRub: eligible ? 500 : economy().depositBonusMax,
    promoCode: 'SECONDWIND15',
    liquidTotalRub: user.balance + inventoryValue,
  };
});

/** Пакетная продажа: до 50 предметов за раз, 90% цены, каждая операция — в леджере. */
app.post('/api/inventory/sell-batch', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (limited(`sell-batch:${user.id}`, 12, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const body = (req.body ?? {}) as { uids?: unknown };
  const requested = Array.isArray(body.uids) ? [...new Set(body.uids.map(String))].slice(0, 50) : [];
  if (requested.length === 0) {
    return reply.status(400).send({ error: 'Выберите хотя бы один предмет', code: 'empty_selection' });
  }

  const soldUids: string[] = [];
  let amount = 0;
  const names: string[] = [];
  for (const uid of requested) {
    const index = user.inventory.findIndex((entry) => entry.uid === uid);
    if (index < 0) continue;
    const [entry] = user.inventory.splice(index, 1);
    const gain = Math.round(entry.item.price * economy().sellbackRate);
    user.stats.soldValue = Math.round((user.stats.soldValue ?? 0) + entry.item.price);
    user.stats.soldPayout = Math.round((user.stats.soldPayout ?? 0) + gain);
    applyBalance(user, gain, 'sale', `продажа: ${entry.item.name}`);
    soldUids.push(entry.uid);
    names.push(entry.item.name);
    amount += gain;
  }
  if (soldUids.length === 0) {
    return reply.status(404).send({ error: 'Предметы не найдены в инвентаре', code: 'not_found' });
  }
  bumpPlayerStat(user, 'sales', soldUids.length);
  trackAction(user, 'sales', soldUids.length);
  addHistory(user, {
    id: randomUUID(),
    kind: 'sale',
    title: `Продажа предметов: ${soldUids.length}`,
    value: amount,
    at: new Date().toISOString(),
    detail: names.slice(0, 3).join(', ') + (names.length > 3 ? ` и ещё ${names.length - 3}` : ''),
  });
  updateUser(user);
  return { balance: user.balance, sold: soldUids.length, amount, uids: soldUids };
});

/* ─────────────────────────── вывод предметов ─────────────────────────── */

const WITHDRAW_MIN = Number(process.env.WITHDRAW_MIN ?? 100);
const WITHDRAW_MAX_ACTIVE = Number(process.env.WITHDRAW_MAX_ACTIVE ?? 3);
/** Выключатель набора: откат — `WITHDRAW_BUNDLE_ENABLED=off`, интерфейс скроет кнопку. */
const WITHDRAW_BUNDLE_ENABLED = process.env.WITHDRAW_BUNDLE_ENABLED !== 'off';
const WITHDRAW_BUNDLE_MAX_RAW = Number(process.env.WITHDRAW_BUNDLE_MAX ?? 10);
const WITHDRAW_BUNDLE_MAX = Number.isFinite(WITHDRAW_BUNDLE_MAX_RAW)
  ? Math.max(1, Math.min(10, Math.round(WITHDRAW_BUNDLE_MAX_RAW)))
  : 10;
const WITHDRAW_HOLD_HOURS = Number(process.env.WITHDRAW_HOLD_HOURS ?? 0);
/** Ориентир обработки после очереди; 0 — честно «срок не обещаем». */
const WITHDRAW_ETA_HOURS = Number(process.env.WITHDRAW_ETA_HOURS ?? 48);
/**
 * rule — показывать только правило владельца; auto — после 10 выдач заменить
 * медианой факта; observed — доверять факту с трёх выдач (для стенда).
 * Срок 0 (нет обещания) не подменяется никогда.
 */
const WITHDRAW_ETA_MODE: PayoutEtaMode =
  process.env.WITHDRAW_ETA_MODE === 'rule' || process.env.WITHDRAW_ETA_MODE === 'observed'
    ? (process.env.WITHDRAW_ETA_MODE as PayoutEtaMode)
    : 'auto';
const WITHDRAW_MIN_DEPOSIT = Number(process.env.WITHDRAW_MIN_DEPOSIT ?? 0);
/** Порог, с которого вывод требует проверки личности (0 — выключено). */
const KYC_THRESHOLD = Math.max(0, Number(process.env.KYC_THRESHOLD ?? 0));

type ActiveWithdrawal = WithdrawalRequest;

/** Факт по всем завершённым выдачам: медиана и p90, без имён и сумм. */
function payoutEtaNow() {
  return payoutEtaStats(
    allUsers().flatMap((user) => user.withdrawals),
    { configuredHours: WITHDRAW_ETA_HOURS, mode: WITHDRAW_ETA_MODE },
  );
}

function withdrawalRules() {
  const eta = payoutEtaNow();
  return {
    minValue: WITHDRAW_MIN,
    maxActive: WITHDRAW_MAX_ACTIVE,
    holdHours: WITHDRAW_HOLD_HOURS,
    /** Эффективный срок: правило или медиана, если выборка достаточная. */
    etaHours: eta.effectiveHours,
    etaConfiguredHours: eta.configuredHours,
    etaSource: eta.source,
    etaSample: eta.sample,
    etaMedianHours: eta.medianHours,
    etaP90Hours: eta.p90Hours,
    etaBreaches: eta.breaches,
    etaBreachRate: eta.breachRate,
    minDeposit: WITHDRAW_MIN_DEPOSIT,
    kycThreshold: KYC_THRESHOLD,
    bundleEnabled: WITHDRAW_BUNDLE_ENABLED,
    bundleMaxItems: WITHDRAW_BUNDLE_MAX,
  };
}

/** Очередь по всем игрокам: только агрегаты и позиция, без чужих данных. */
function withdrawalQueue() {
  const active = allUsers()
    .flatMap((user) => user.withdrawals.filter((request) => request.status === 'pending' || request.status === 'hold' || request.status === 'sent'))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const pending = active.filter((request) => request.status === 'pending');
  const ahead = new Map(pending.map((request, index) => [request.id, index]));
  return {
    active: active.length,
    pending: pending.length,
    hold: active.filter((request) => request.status === 'hold').length,
    sent: active.filter((request) => request.status === 'sent').length,
    oldestAt: active[0]?.createdAt ?? null,
    ahead,
  };
}

/** Пауза — тоже активная заявка: иначе лимит можно обойти, отправив четвёртую. */
function isActiveWithdrawal(request: { status: WithdrawalStatus }): boolean {
  return request.status === 'pending' || request.status === 'hold' || request.status === 'sent';
}

function activeWithdrawals(user: User): number {
  return user.withdrawals.filter(isActiveWithdrawal).length;
}

function returnWithdrawalItem(user: User, request: ActiveWithdrawal) {
  for (const entry of withdrawalItems(request)) {
    if (!user.inventory.some((item) => item.uid === entry.uid)) {
      user.inventory.unshift({ ...entry, caseName: entry.caseName || 'Вывод' });
    }
  }
}

/**
 * Общие правила вывода для одного предмета и набора. Ошибки отдаём до списания
 * инвентаря, чтобы игрок видел причину и мог добрать/продать предметы.
 */
function validateWithdrawalSelection(
  user: User,
  entries: InventoryItem[],
  reply: FastifyReply,
): boolean {
  if (entries.length === 0) {
    void reply.status(400).send({ error: 'Выберите хотя бы один предмет', code: 'empty_selection' });
    return false;
  }
  if (!user.tradeUrl) {
    void reply.status(400).send({ error: 'Сначала сохраните Trade-ссылку в профиле', code: 'trade_url_required' });
    return false;
  }
  const total = entries.reduce((sum, entry) => sum + entry.item.price, 0);
  if (total < WITHDRAW_MIN) {
    const saleValue = entries.reduce(
      (sum, entry) => sum + Math.floor(entry.item.price * economy().sellbackRate),
      0,
    );
    void reply.status(400).send({
      error:
        entries.length === 1
          ? `Минимум для вывода — ${WITHDRAW_MIN} ₽. Этот предмет дешевле: продайте его на баланс.`
          : `Набор стоит ${total} ₽, до минимума ${WITHDRAW_MIN} не хватает ${WITHDRAW_MIN - total}. Добавьте предметы или продайте выбранные на баланс.`,
      code: 'below_minimum',
      minValue: WITHDRAW_MIN,
      gap: Math.max(0, WITHDRAW_MIN - total),
      value: total,
      saleValue,
    });
    return false;
  }
  if (activeWithdrawals(user) >= WITHDRAW_MAX_ACTIVE) {
    void reply.status(429).send({
      error: `Одновременно можно держать ${WITHDRAW_MAX_ACTIVE} заявки. Дождитесь обработки текущих.`,
      code: 'too_many_active',
    });
    return false;
  }
  if (user.depositedTotal < WITHDRAW_MIN_DEPOSIT) {
    void reply.status(403).send({
      error: `Вывод открывается после пополнения на ${WITHDRAW_MIN_DEPOSIT} ₽`,
      code: 'deposit_required',
    });
    return false;
  }
  if (KYC_THRESHOLD > 0 && total >= KYC_THRESHOLD && user.kyc.status !== 'verified') {
    void reply.status(403).send({
      error: `Вывод от ${KYC_THRESHOLD} ₽ — после проверки личности. Отправьте заявку в профиле: поддержка свяжется в тикете.`,
      code: 'kyc_required',
    });
    return false;
  }
  if (WITHDRAW_HOLD_HOURS > 0) {
    const holdMs = WITHDRAW_HOLD_HOURS * 3_600_000;
    const oldestLeft = entries.reduce((left, entry) => {
      const age = Date.now() - new Date(entry.obtainedAt).getTime();
      if (!Number.isFinite(age) || age >= holdMs) return left;
      return Math.max(left, Math.ceil((holdMs - age) / 3_600_000));
    }, 0);
    if (oldestLeft > 0) {
      void reply.status(400).send({
        error: `В наборе есть новые предметы: вывод откроется через ${oldestLeft} ч (защита от мгновенного оборота)`,
        code: 'item_on_hold',
        hoursLeft: oldestLeft,
      });
      return false;
    }
  }
  return true;
}

function currentHouseCashPool(): {
  realDepositsRub: number;
  completedWithdrawCatalogRub: number;
  estimatedWholesaleCostRub: number;
  committedCatalogRub: number;
  committedWholesaleRub: number;
  netCashPoolRub: number;
  shieldHeldCount: number;
  solvency: GlobalSolvencyReport;
} {
  let realDepositsRub = 0;
  let completedWithdrawCatalogRub = 0;
  let completedWholesaleRub = 0;
  let committedCatalogRub = 0;
  let committedWholesaleRub = 0;
  let shieldHeldCount = 0;
  for (const account of allUsers()) {
    const isTest = isTestAccountName(account.name) || account.steamId === null;
    for (const w of account.withdrawals ?? []) {
      if (w.status === 'hold' && (w.note ?? '').startsWith('Щит казны:')) {
        shieldHeldCount += 1;
      }
      if (!isTest && (w.status === 'done' || w.status === 'sent' || w.status === 'pending')) {
        const items = withdrawalItems(w);
        const catSum = items.reduce((s, e) => s + e.item.price, 0);
        const whSum = items.reduce((s, e) => s + quoteSkinProcurementRoute(e.item).wholesaleBuyRub, 0);
        committedCatalogRub += catSum;
        committedWholesaleRub += whSum;
        if (w.status === 'done') {
          completedWithdrawCatalogRub += catSum;
          completedWholesaleRub += whSum;
        }
      }
    }
    if (!isTest) {
      realDepositsRub += Math.max(0, Math.round(account.depositedTotal ?? 0));
    }
  }
  const estimatedWholesaleCostRub = completedWholesaleRub;
  const solvency = evaluateGlobalSolvencyLock({
    totalRealDepositsRub: realDepositsRub,
    committedCatalogWithdrawalsRub: committedCatalogRub,
    committedWholesaleWithdrawalsRub: committedWholesaleRub,
    ownerProtectedShare: 0.2,
  });
  const netCashPoolRub = solvency.remainingWithdrawalAllowanceRub;
  return {
    realDepositsRub,
    completedWithdrawCatalogRub,
    estimatedWholesaleCostRub,
    committedCatalogRub,
    committedWholesaleRub,
    netCashPoolRub,
    shieldHeldCount,
    solvency,
  };
}

function createWithdrawal(user: User, entries: InventoryItem[]): ActiveWithdrawal {
  const sorted = [...entries].sort((a, b) => b.item.price - a.item.price);
  const total = sorted.reduce((sum, entry) => sum + entry.item.price, 0);
  const best = sorted[0]!;
  const now = new Date().toISOString();
  const withdrawnDone = (user.withdrawals ?? [])
    .filter((w) => w.status === 'done' || w.status === 'sent' || w.status === 'pending')
    .reduce((sum, w) => sum + withdrawalValue(w), 0);
  const bonusReceived = (user.history ?? [])
    .filter((h) => h.kind === 'bonus' && h.value > 0)
    .reduce((sum, h) => sum + h.value, 0);
  const treasuryPool = currentHouseCashPool();
  const solvencyCheck = evaluateGlobalSolvencyLock({
    totalRealDepositsRub: treasuryPool.realDepositsRub,
    committedCatalogWithdrawalsRub: treasuryPool.committedCatalogRub,
    committedWholesaleWithdrawalsRub: treasuryPool.committedWholesaleRub,
    playerRealDepositsRub: user.depositedTotal ?? 0,
    requestedSkinCatalogRub: total,
    ownerProtectedShare: 0.2,
  });
  const shield = evaluateWithdrawalShield({
    requestValue: total,
    depositedTotal: user.depositedTotal ?? 0,
    wageredTotal: user.stats?.spent ?? 0,
    withdrawnDone,
    bonusReceived,
    netHouseCashPool: solvencyCheck.remainingWithdrawalAllowanceRub,
  });
  const mustHold = shield.autoHold || !solvencyCheck.canAutoWithdrawRequestedSkin;
  const holdNote = shield.note
    ? shield.note
    : !solvencyCheck.canAutoWithdrawRequestedSkin
      ? `Щит казны: заявка ${total} ₽ превышает доступный пул выдачи (${solvencyCheck.remainingWithdrawalAllowanceRub} ₽) — переведена на ручную проверку`
      : undefined;

  // Авто-диспетчер P2P-выводов: для заявок, прошедших щит и замок платёжеспособности,
  // выбирает мгновенную авто-отправку (sent), ручную очередь (pending) или холд.
  const route = quoteSkinProcurementRoute(best.item);
  const autoEval = !mustHold
    ? evaluateAutoWithdrawDispatch({
        config: liveAutoWithdrawConfig(),
        isTestAccount: isTestAccountName(user.name) || isAutomatedSmokeAccountName(user.name),
        depositedTotalRub: user.depositedTotal ?? 0,
        alreadyWithdrawnCatalogRub: withdrawnDone,
        requestCatalogRub: total,
        riskScore: userRisk(user, allUsers()).score,
        shieldAllowed: shield.autoHold === false,
        shieldReason: shield.note ?? undefined,
        solvencyAllowed: solvencyCheck.canAutoWithdrawRequestedSkin,
        bestVenue: {
          providerTitle: route.bestVenue,
          wholesaleAskRub: route.wholesaleBuyRub,
          savedPct: route.ownerArbitragePct,
          instantDelivery: route.deliveryEtaMin <= 10,
        },
      })
    : null;

  let status: WithdrawalStatus = mustHold ? 'hold' : 'pending';
  let holdReason = mustHold ? (shield.holdReason ?? 'manual_review') : undefined;
  let note = mustHold ? holdNote : undefined;
  let sentAt: string | undefined;
  if (autoEval) {
    if (autoEval.decision === 'auto_send') {
      status = 'sent';
      sentAt = now;
      note = autoEval.reason;
    } else if (autoEval.decision === 'shield_hold') {
      status = 'hold';
      holdReason = 'manual_review';
      note = autoEval.reason;
    } else {
      note = autoEval.reason;
    }
  }

  const request: ActiveWithdrawal = {
    id: randomUUID(),
    item: best,
    items: sorted,
    status,
    holdReason,
    note,
    createdAt: now,
    updatedAt: now,
    tradeUrl: user.tradeUrl,
    ...(sentAt ? { sentAt } : {}),
  };
  if (status === 'hold') {
    addAudit({
      id: randomUUID(),
      at: now,
      actor: 'system',
      action: 'treasury_shield_hold',
      target: request.id.slice(0, 8),
      detail: `${user.name} · ${total} ₽ · ${autoEval?.reason ?? (shield.autoHold ? shield.code : solvencyCheck.blockReason)}`,
    });
  } else if (autoEval?.decision === 'auto_send') {
    addAudit({
      id: randomUUID(),
      at: now,
      actor: 'system',
      action: 'auto_withdraw_sent',
      target: request.id.slice(0, 8),
      detail: `${user.name} · ${total} ₽ · ${autoEval.provider} · закуп ${autoEval.wholesaleRub} ₽ · прибыль +${autoEval.ownerArbitrageProfitRub} ₽`,
    });
  }
  const uids = new Set(sorted.map((entry) => entry.uid));
  user.inventory = user.inventory.filter((item) => !uids.has(item.uid));
  user.withdrawals.unshift(request);
  addHistory(user, {
    id: randomUUID(),
    kind: 'withdraw',
    title:
      sorted.length === 1
        ? `Вывод: ${best.item.name}`
        : `Вывод набора: ${sorted.length} шт. на ${total} ₽`,
    item: best.item,
    value: total,
    at: now,
    detail: sorted.length === 1 ? 'заявка создана' : `${sorted.length} предмета · заявка создана`,
  });
  updateUser(user);
  return request;
}

app.post('/api/inventory/:uid/withdraw', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  const { uid } = req.params as { uid: string };
  const entry = user.inventory.find((item) => item.uid === uid);
  if (!entry) return reply.status(404).send({ error: 'Предмет не найден в инвентаре', code: 'not_found' });
  if (!validateWithdrawalSelection(user, [entry], reply)) return;
  const request = createWithdrawal(user, [entry]);
  return { request, rules: withdrawalRules() };
});

/**
 * Набор на вывод: несколько дешёвых дропов складываются в одну заявку.
 * Это не бонус и не меняет оценку предметов — только снимает порог 100 ₽
 * для игроков, у которых много мелких скинов.
 */
app.post('/api/inventory/withdraw-bundle', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (!WITHDRAW_BUNDLE_ENABLED) {
    return reply.status(404).send({ error: 'Вывод набором временно выключен', code: 'bundle_disabled' });
  }
  const { uids } = (req.body ?? {}) as { uids?: unknown };
  if (!Array.isArray(uids)) {
    return reply.status(400).send({ error: 'Нужен список uids', code: 'bad_uids' });
  }
  const unique = [...new Set(uids.map((uid) => String(uid)))].filter(Boolean);
  if (unique.length === 0 || unique.length > WITHDRAW_BUNDLE_MAX) {
    return reply.status(400).send({
      error: `В одном наборе — от 1 до ${WITHDRAW_BUNDLE_MAX} предметов`,
      code: 'bad_bundle_size',
    });
  }
  const entries = unique
    .map((uid) => user.inventory.find((item) => item.uid === uid))
    .filter((entry): entry is InventoryItem => Boolean(entry));
  if (entries.length !== unique.length) {
    return reply.status(404).send({ error: 'Один из предметов уже продан или выведен', code: 'item_missing' });
  }
  if (!validateWithdrawalSelection(user, entries, reply)) return;
  const request = createWithdrawal(user, entries);
  return { request, rules: withdrawalRules() };
});

app.get('/api/withdrawals', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const queue = withdrawalQueue();
  const queueAhead: Record<string, number> = {};
  for (const request of user.withdrawals) {
    const position = queue.ahead.get(request.id);
    if (position !== undefined) queueAhead[request.id] = position;
  }
  return {
    requests: user.withdrawals.slice(0, 50),
    rules: withdrawalRules(),
    kyc: user.kyc,
    queue: { active: queue.active, pending: queue.pending, hold: queue.hold, sent: queue.sent, oldestAt: queue.oldestAt },
    queueAhead,
  };
});

app.post('/api/me/kyc', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (user.kyc.status === 'verified') {
    return reply.status(409).send({ error: 'Проверка уже пройдена', code: 'kyc_verified' });
  }
  if (user.kyc.status === 'pending') {
    return reply.status(409).send({ error: 'Заявка уже на проверке', code: 'kyc_pending' });
  }
  user.kyc = { status: 'pending', requestedAt: new Date().toISOString() };
  notify(user, {
    kind: 'ticket',
    title: 'Заявка на проверку личности отправлена',
    body: 'Ответим в этом же тикете. Вывод крупных предметов откроется после подтверждения.',
  });
  updateUser(user);
  return { kyc: user.kyc };
});

app.post('/api/withdrawals/:id/cancel', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = req.params as { id: string };
  const request = user.withdrawals.find((entry) => entry.id === id);
  if (!request) return reply.status(404).send({ error: 'Заявка не найдена', code: 'not_found' });
  if (request.status !== 'pending' && request.status !== 'hold') {
    return reply.status(409).send({ error: 'Отменить можно только заявку до отправки оффера', code: 'bad_status' });
  }
  request.status = 'cancelled';
  request.updatedAt = new Date().toISOString();
  request.cancelledAt = request.updatedAt;
  returnWithdrawalItem(user, request);
  addHistory(user, {
    id: randomUUID(),
    kind: 'withdraw',
    title:
      withdrawalItemCount(request) > 1
        ? `Вывод набора отменён: ${withdrawalItemCount(request)} предмета`
        : `Вывод отменён: ${request.item.item.name}`,
    item: request.item.item,
    value: withdrawalValue(request),
    at: request.updatedAt,
    detail:
      withdrawalItemCount(request) > 1
        ? 'предметы возвращены в инвентарь'
        : 'предмет возвращён в инвентарь',
  });
  updateUser(user);
  return { request };
});


/* ─────────────────────────── баттлы ─────────────────────────── */

const BATTLE_SEATS = [2, 3, 4] as const;
const BATTLE_OPEN_LIMIT = 3;
const BATTLE_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const BATTLE_COUNTDOWN_MS = Math.max(0, Number(process.env.BATTLE_COUNTDOWN_MS ?? 12_000));
/** Пауза между раскрытием мест в баттле: клиенты синхронизируются по finishedAt. */
const BATTLE_STEP_MS = Math.max(0, Number(process.env.BATTLE_STEP_MS ?? 1600));
const battleRate = new Map<string, number[]>();
const battleTimers = new Map<string, NodeJS.Timeout>();

function newBattleCode(): string {
  let code = '';
  for (let index = 0; index < 6; index += 1) {
    code += BATTLE_CODE_ALPHABET[Math.floor(Math.random() * BATTLE_CODE_ALPHABET.length)];
  }
  return code;
}

function uniqueBattleCode(): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = newBattleCode();
    const taken = allBattles().some((battle) => battle.status === 'waiting' && battle.code === code);
    if (!taken) return code;
  }
  return randomUUID().slice(0, 6).toUpperCase();
}

function battlePasswordHash(battleId: string, password: string): string {
  return hash256(`${battleId}:${password}`);
}

function isBattleMember(battle: Battle, userId?: string): boolean {
  return Boolean(userId && battle.players.some((player) => player.userId === userId));
}

/**
 * Лобби заполнилось — объявляем короткий старт вместо мгновенного открытия:
 * у участников есть BATTLE_COUNTDOWN_MS, чтобы передумать. Таймер не держит процесс,
 * а после рестарта состояние восстанавливается из `startsAt` (см. `resumeBattleTimers`).
 */
function scheduleBattleStart(battle: Battle) {
  if (!battle.startsAt) return;
  const existing = battleTimers.get(battle.id);
  if (existing) clearTimeout(existing);
  const delay = Math.max(0, new Date(battle.startsAt).getTime() - Date.now());
  const timer = setTimeout(() => {
    battleTimers.delete(battle.id);
    const fresh = battleById(battle.id);
    if (!fresh || fresh.status !== 'waiting' || !fresh.startsAt) return;
    if (fresh.players.length < fresh.seats) {
      fresh.startsAt = undefined;
      saveBattle(fresh);
      broadcast({ type: 'battle', battle: publicBattle(fresh) });
      return;
    }
    settleBattle(fresh);
  }, delay + 20);
  timer.unref();
  battleTimers.set(battle.id, timer);
}

function cancelBattleStart(battle: Battle) {
  const timer = battleTimers.get(battle.id);
  if (timer) clearTimeout(timer);
  battleTimers.delete(battle.id);
  if (battle.startsAt) {
    battle.startsAt = undefined;
    saveBattle(battle);
  }
}

/** После рестарта досрочно завершаем просроченные старты и возвращаем таймеры в память. */
function resumeBattleTimers() {
  for (const battle of allBattles()) {
    if (battle.status !== 'waiting' || !battle.startsAt) continue;
    if (battle.players.length < battle.seats) {
      battle.startsAt = undefined;
      saveBattle(battle);
      continue;
    }
    scheduleBattleStart(battle);
  }
}

/** Приватное лобби показываем только участникам: в общих списках его нет. */
function battleVisible(battle: Battle, viewerId?: string): boolean {
  return battle.visibility !== 'private' || isBattleMember(battle, viewerId);
}

function battleLimited(userId: string, limit = 6, windowMs = 10_000): boolean {
  const now = Date.now();
  const stamps = (battleRate.get(userId) ?? []).filter((stamp) => now - stamp < windowMs);
  if (stamps.length >= limit) return true;
  stamps.push(now);
  battleRate.set(userId, stamps);
  return false;
}

const HOUSE_BOT_POOL = [
  { id: 'bot:guard', name: 'Страж Арены', avatar: '' },
  { id: 'bot:caliber', name: 'Калибр', avatar: '' },
  { id: 'bot:phantom', name: 'Фантом', avatar: '' },
] as const;

/** Клиент видит сид только после завершения — до этого только его хеш. */
function publicBattle(battle: Battle, viewerId?: string) {
  const finished = battle.status !== 'waiting';
  const rounds =
    Array.isArray(battle.rounds) && battle.rounds.length > 0
      ? battle.rounds.map((r) => ({
          caseId: r.caseId,
          caseName: r.caseName,
          caseImage: CASE_ART_OVERRIDES[r.caseId] ?? r.caseImage,
          price: r.price,
        }))
      : [
          {
            caseId: battle.caseId,
            caseName: battle.caseName,
            caseImage: CASE_ART_OVERRIDES[battle.caseId] ?? battle.caseImage,
            price: battle.price,
          },
        ];
  return {
    id: battle.id,
    caseId: battle.caseId,
    caseName: battle.caseName,
    caseImage: CASE_ART_OVERRIDES[battle.caseId] ?? battle.caseImage,
    rounds,
    roundCount: rounds.length,
    price: battle.price,
    seats: battle.seats,
    teamMode: Boolean(battle.teamMode),
    winningTeam: battle.winningTeam ?? null,
    rule: normalizeBattleRule(battle.rule),
    jackpotDraw: finished ? battle.jackpotDraw ?? null : null,
    status: battle.status,
    createdAt: battle.createdAt,
    finishedAt: battle.finishedAt ?? null,
    winnerId: battle.winnerId ?? null,
    winnerName: battle.winnerName ?? null,
    totalValue: battle.totalValue,
    seedHash: battle.seedHash,
    seed: finished ? battle.seed ?? null : null,
    startsAt: battle.startsAt ?? null,
    stepMs: BATTLE_STEP_MS,
    visibility: battle.visibility ?? 'public',
    // Код приглашения — секрет лобби, отдаём только участникам.
    code: isBattleMember(battle, viewerId) ? battle.code ?? null : null,
    mine: isBattleMember(battle, viewerId),
    players: battle.players.map((player, idx) => ({
      userId: player.userId,
      name: player.name,
      avatar: player.avatar,
      team: battle.teamMode ? (idx < 2 ? 0 : 1) : undefined,
      isBot: player.userId.startsWith('bot:'),
      item: player.item ?? null,
      roundDrops: player.roundDrops ?? (player.item ? [player.item] : []),
      value: player.value,
      roll: player.roll ?? null,
    })),
  };
}

/** Победитель забирает все скины всех раундов баттла; при равной сумме решает старший ролл. */
function settleBattle(battle: Battle) {
  const roundSpecs =
    Array.isArray(battle.rounds) && battle.rounds.length > 0
      ? battle.rounds
      : [{ caseId: battle.caseId, caseName: battle.caseName, caseImage: battle.caseImage, price: battle.price }];
  const roundRecords = roundSpecs.map((spec) => rawCase(spec.caseId));
  if (roundRecords.some((rec) => !rec)) {
    battle.status = 'cancelled';
    saveBattle(battle);
    return;
  }
  const seed = battle.seed!;
  battle.players.forEach((player, index) => {
    const drops: NonNullable<typeof player.item>[] = [];
    let firstRoll = '';
    roundRecords.forEach((rec, rIdx) => {
      const record = rec!;
      const tag = roundRecords.length === 1 ? record.id : `${record.id}:r${rIdx}`;
      const roll = provableRoll(seed, battle.id, index, tag);
      if (rIdx === 0) firstRoll = roll;
      const item = drawItem(record, roll, hexToUnit(roll, 2));
      drops.push(item);
    });
    const bestDrop = [...drops].sort((a, b) => b.price - a.price)[0]!;
    player.roundDrops = drops;
    player.item = bestDrop;
    player.value = drops.reduce((sum, d) => sum + d.price, 0);
    player.roll = firstRoll;
  });
  const activeRule = normalizeBattleRule(battle.rule);
  const ruleLabelSuffix = activeRule === 'high' ? '' : ` · ${BATTLE_RULE_META[activeRule].label.toLowerCase()}`;
  const jackpotUnit = activeRule === 'jackpot' ? hexToUnit(hmac256(seed, `${battle.id}:jackpot`), 0) : 0;
  const resolution = resolveBattleOutcome({
    rule: activeRule,
    teamMode: Boolean(battle.teamMode),
    entries: battle.players.map((p) => {
      const pDrops = p.roundDrops && p.roundDrops.length > 0 ? p.roundDrops : p.item ? [p.item] : [];
      const lastDrop = pDrops[pDrops.length - 1];
      return {
        value: p.value,
        lastRoundValue: lastDrop ? lastDrop.price : p.value,
        roll: p.roll ?? '',
      };
    }),
    jackpotUnit,
  });
  if (resolution.jackpotDraw) {
    battle.jackpotDraw = resolution.jackpotDraw;
  }
  battle.totalValue = battle.players.reduce((sum, player) => sum + player.value, 0);
  battle.finishedAt = new Date().toISOString();
  battle.status = 'finished';
  counters.battles += 1;

  if (battle.teamMode && battle.players.length === 4) {
    const winTeam: 0 | 1 = resolution.winningTeam ?? 0;
    battle.winningTeam = winTeam;
    const teamPlayers = winTeam === 0 ? [battle.players[0]!, battle.players[1]!] : [battle.players[2]!, battle.players[3]!];
    battle.winnerId = teamPlayers[0]!.userId;
    battle.winnerName = `${teamPlayers[0]!.name} & ${teamPlayers[1]!.name}`;

    // Все скины всех 4 мест сортируем по убыванию и делим поровну между 2 участниками победившей пары:
    const allPotDrops: { item: NonNullable<Battle['players'][number]['item']>; spec: (typeof roundSpecs)[number]; fromName: string }[] = [];
    for (const p of battle.players) {
      const pDrops = p.roundDrops && p.roundDrops.length > 0 ? p.roundDrops : p.item ? [p.item] : [];
      pDrops.forEach((it, rIdx) => {
        allPotDrops.push({ item: it, spec: roundSpecs[rIdx] ?? roundSpecs[0]!, fromName: p.name });
      });
    }
    allPotDrops.sort((a, b) => b.item.price - a.item.price);

    teamPlayers.forEach((mate, mateIdx) => {
      const mateUser = userById(mate.userId);
      if (!mateUser) return;
      const shareDrops = allPotDrops.filter((_, dIdx) => dIdx % 2 === mateIdx);
      let shareSum = 0;
      for (const entry of shareDrops) {
        const uid = randomUUID();
        shareSum += entry.item.price;
        mateUser.inventory.unshift({
          uid,
          item: entry.item,
          caseId: entry.spec.caseId,
          caseName: entry.spec.caseName,
          obtainedAt: battle.finishedAt!,
        });
        addHistory(mateUser, {
          id: uid,
          kind: 'battle',
          title: `баттл 2×2: ${battle.caseName}`,
          item: entry.item,
          value: entry.item.price,
          at: battle.finishedAt!,
          detail: `командная победа 2×2${ruleLabelSuffix}`,
        });
      }
      mateUser.stats.won += shareSum;
      trackMode(mateUser, 'battles', 0, shareSum);
      mateUser.stats.best = Math.max(mateUser.stats.best, shareSum);
      notify(mateUser, {
        kind: 'bonus',
        title: `Победа команды 2×2: +${shareSum} ₽ скинами`,
        body: `${battle.caseName} · общий банк ${battle.totalValue} ₽${ruleLabelSuffix}`,
      });
      updateUser(mateUser);
    });

    for (const player of battle.players) {
      const participant = userById(player.userId);
      if (participant) {
        bumpPlayerStat(participant, 'battles');
        updateUser(participant);
      }
    }
  } else {
    const winner = battle.players[resolution.winnerIndex] ?? battle.players[0]!;
    battle.winnerId = winner.userId;
    battle.winnerName = winner.name;

    const owner = userById(winner.userId);
    if (owner) {
      for (const player of battle.players) {
        const drops = player.roundDrops && player.roundDrops.length > 0 ? player.roundDrops : player.item ? [player.item] : [];
        drops.forEach((dropItem, rIdx) => {
          const spec = roundSpecs[rIdx] ?? roundSpecs[0]!;
          const uid = randomUUID();
          owner.inventory.unshift({
            uid,
            item: dropItem,
            caseId: spec.caseId,
            caseName: spec.caseName,
            obtainedAt: battle.finishedAt!,
          });
          addHistory(owner, {
            id: uid,
            kind: 'battle',
            title: `баттл: ${battle.caseName}`,
            item: dropItem,
            value: dropItem.price,
            at: battle.finishedAt!,
            detail: player.userId === winner.userId ? 'мой скин' : `скин ${player.name}`,
          });
        });
      }
      owner.stats.won += battle.totalValue;
      trackMode(owner, 'battles', 0, battle.totalValue);
      const best = Math.max(...battle.players.map((player) => player.value));
      owner.stats.best = Math.max(owner.stats.best, best);
      notify(owner, {
        kind: 'bonus',
        title: `Победа в баттле: +${battle.totalValue} ₽ в инвентаре`,
        body: `${battle.caseName} · ${battle.players.length} участника${ruleLabelSuffix}`,
      });
      updateUser(owner);
    }

    for (const player of battle.players) {
      const participant = player.userId === winner.userId ? owner : userById(player.userId);
      if (participant) {
        bumpPlayerStat(participant, 'battles');
        updateUser(participant);
      }
    }
  }

  for (const player of battle.players) {
    if (!player.item) continue;
    const drop: DropEvent = {
      id: randomUUID(),
      userName: player.name,
      avatar: player.avatar,
      item: player.item,
      caseId: battle.caseId,
      caseName: `${battle.caseName} · баттл`,
      casePrice: battle.price,
      at: new Date().toISOString(),
    };
    pushFeed(drop);
    broadcast({ type: 'drop', drop });
  }

  addAudit({
    id: randomUUID(),
    at: battle.finishedAt,
    actor: 'system',
    action: 'battle_finished',
    target: battle.id.slice(0, 8),
    detail: `победитель ${battle.winnerName} · ${battle.totalValue} ₽${ruleLabelSuffix}`,
  });
  saveBattle(battle);
  broadcast({ type: 'battle', battle: publicBattle(battle) });
}

function refundBattle(battle: Battle, note: string) {
  for (const player of battle.players) {
    const owner = userById(player.userId);
    if (!owner) continue;
    applyBalance(owner, battle.price, 'battle', note);
    owner.stats.spent = Math.max(0, owner.stats.spent - battle.price);
    trackMode(owner, 'battles', -battle.price, 0);
    notify(owner, { kind: 'bonus', title: 'Баттл отменён, ставка возвращена', body: battle.caseName });
    updateUser(owner);
  }
  battle.status = 'cancelled';
  battle.finishedAt = new Date().toISOString();
  saveBattle(battle);
  broadcast({ type: 'battle', battle: publicBattle(battle) });
}

/**
 * Столы Арены — четыре всегда открытых 1×1 челленджер-лобби против ботов дома,
 * по одному на каждый режим итога (Классика, Крейзи, Терминал, Джекпот).
 * Живой игрок видит столы сразу на /battles и может сесть без ожидания сбора;
 * при входе раунд стартует мгновенно (без отсчёта). Боты-хосты помечены
 * `bot:arena:<rule>` и не пишут оборот в кассу владельца (trackMode для ботов
 * отключён), поэтому экономика остаётся чистой.
 */
interface ArenaChallengerSpec {
  rule: BattleRuleMode;
  caseId: string;
  hostId: string;
  hostName: string;
}

const ARENA_CHALLENGER_SPECS: ArenaChallengerSpec[] = [
  { rule: 'high', caseId: 'crate-4004', hostId: 'bot:arena:high', hostName: 'Страж Арены' },
  { rule: 'crazy', caseId: 'crate-4010', hostId: 'bot:arena:crazy', hostName: 'Калибр' },
  { rule: 'terminal', caseId: 'crate-4187', hostId: 'bot:arena:terminal', hostName: 'Фантом' },
  { rule: 'jackpot', caseId: 'crate-4004', hostId: 'bot:arena:jackpot', hostName: 'Страж Арены' },
];

function ensureArenaChallengerLobbies(): number {
  let created = 0;
  for (const spec of ARENA_CHALLENGER_SPECS) {
    const exists = allBattles().some(
      (b) => b.status === 'waiting' && b.players.some((p) => p.userId === spec.hostId),
    );
    if (exists) continue;
    const record = rawCase(spec.caseId);
    if (!record) continue;
    const price = effectiveCasePrice(record);
    const battle: Battle = {
      id: randomUUID(),
      caseId: record.id,
      caseName: `Арена · ${record.name}`,
      caseImage: CASE_ART_OVERRIDES[record.id] ?? record.image,
      rounds: [
        {
          caseId: record.id,
          caseName: record.name,
          caseImage: CASE_ART_OVERRIDES[record.id] ?? record.image,
          price,
        },
      ],
      price,
      seats: 2,
      teamMode: false,
      rule: spec.rule,
      status: 'waiting',
      players: [{ userId: spec.hostId, name: spec.hostName, avatar: '', value: 0 }],
      createdAt: new Date().toISOString(),
      totalValue: 0,
      visibility: 'public',
      seed: newServerSeed(),
      seedHash: '',
    };
    battle.seedHash = hash256(battle.seed!);
    createBattle(battle);
    created += 1;
  }
  if (created > 0) broadcast({ type: 'battles-refresh' });
  return created;
}

app.get('/api/battles', async (req) => {
  const viewer = userBySession(req.cookies?.bubs_sid);
  const { status } = req.query as { status?: string };
  // Поддерживаем четыре живых стола Арены — лобби всегда есть, куда бы игрок ни зашёл.
  ensureArenaChallengerLobbies();
  const all = allBattles().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const open = all
    .filter((battle) => battle.status === 'waiting' && battleVisible(battle, viewer?.id))
    .slice(0, 30);
  const recent = all
    .filter((battle) => battle.status === 'finished' && battleVisible(battle, viewer?.id))
    .slice(0, 24);
  return {
    open: open.map((battle) => publicBattle(battle, viewer?.id)),
    recent: recent.map((battle) => publicBattle(battle, viewer?.id)),
    mine: viewer
      ? all
          .filter((battle) => battle.players.some((player) => player.userId === viewer.id))
          .slice(0, 12)
          .map((battle) => publicBattle(battle, viewer.id))
      : [],
    filter: status ?? 'all',
    seats: BATTLE_SEATS,
  };
});

app.get('/api/battles/:id', async (req, reply) => {
  const viewer = userBySession(req.cookies?.bubs_sid);
  const { id } = req.params as { id: string };
  const battle = battleById(id);
  if (!battle) return reply.status(404).send({ error: 'Баттл не найден', code: 'not_found' });
  return { battle: publicBattle(battle, viewer?.id) };
});

app.post('/api/battles', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (battleLimited(user.id)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const body = (req.body ?? {}) as {
    caseId?: string;
    caseIds?: string[];
    seats?: number;
    teamMode?: boolean;
    visibility?: string;
    password?: string;
    rule?: string;
    withBots?: boolean;
  };
  const requestedIds =
    Array.isArray(body.caseIds) && body.caseIds.length > 0
      ? body.caseIds.map((id) => String(id).trim()).filter(Boolean)
      : body.caseId
        ? [String(body.caseId).trim()]
        : [];
  if (requestedIds.length < 1 || requestedIds.length > 5) {
    return reply.status(400).send({ error: 'В одном баттле от 1 до 5 кейсов', code: 'bad_rounds' });
  }
  const roundRecords = requestedIds.map((id) => rawCase(id));
  if (roundRecords.some((rec) => !rec)) {
    return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  }
  const record = roundRecords[0]!;
  const rounds = roundRecords.map((rec) => ({
    caseId: rec!.id,
    caseName: rec!.name,
    caseImage: CASE_ART_OVERRIDES[rec!.id] ?? rec!.image,
    price: effectiveCasePrice(rec!),
  }));
  const teamMode = body.teamMode === true;
  const seats = teamMode ? 4 : Math.round(Number(body.seats));
  if (!BATTLE_SEATS.includes(seats as 2 | 3 | 4)) {
    return reply.status(400).send({ error: 'Мест может быть 2, 3 или 4', code: 'bad_seats' });
  }
  const visibility = body.visibility === 'private' ? 'private' : 'public';
  const rule: BattleRuleMode = normalizeBattleRule(body.rule);
  const password = String(body.password ?? '').slice(0, 32);
  if (password && visibility !== 'private') {
    return reply.status(400).send({ error: 'Пароль имеет смысл только для приватного лобби', code: 'password_without_private' });
  }
  if (password.length > 0 && password.length < 4) {
    return reply.status(400).send({ error: 'Пароль — от 4 символов', code: 'weak_password' });
  }
  const openOwn = allBattles().filter(
    (battle) => battle.status === 'waiting' && battle.players[0]?.userId === user.id,
  );
  if (openOwn.length >= BATTLE_OPEN_LIMIT) {
    return reply.status(409).send({ error: 'У вас уже 3 открытых лобби', code: 'too_many_battles' });
  }
  const price = rounds.reduce((sum, r) => sum + r.price, 0);
  const battleTitle =
    rounds.length > 1 ? `${record.name} + ещё ${rounds.length - 1} (${rounds.length} р.)` : record.name;
  if (!guardPlay(user, reply, price)) return;
  if (user.balance < price) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }
  const battleExposure = evaluateCaseOpenExposure({
    casePriceRub: Math.max(...rounds.map((r) => r.price)),
    count: rounds.length,
    topPrizeRub: Math.max(...roundRecords.map((rec) => rec!.topItem.price)),
    playerRealDepositsRub: user.depositedTotal,
    availablePrizePoolRub: liveHousePoolSnapshot(economyConfig.targetRtp).availablePrizePoolRub,
    isTestAccount:
      isTestAccountName(user.name) ||
      isAutomatedSmokeAccountName(user.name) ||
      user.steamId === 'dev-preview-owner',
  });
  if (!battleExposure.allowed) {
    return reply.status(403).send({
      error: battleExposure.reason ?? 'Баттлы этой категории открываются после пополнения счёта',
      code: battleExposure.code ?? 'vip_deposit_required',
    });
  }

  applyBalance(user, -price, 'battle', `баттл: ${battleTitle}`);
  user.stats.spent += price;
  trackMode(user, 'battles', price, 0);
  recordWager(user, price);
  trackAction(user, 'battles', 1);
  updateUser(user);

  const battle: Battle = {
    id: randomUUID(),
    caseId: record.id,
    caseName: battleTitle,
    caseImage: CASE_ART_OVERRIDES[record.id] ?? record.image,
    rounds,
    price,
    seats,
    teamMode,
    rule,
    status: 'waiting',
    players: [{ userId: user.id, name: user.name, avatar: user.avatar, value: 0 }],
    createdAt: new Date().toISOString(),
    totalValue: 0,
    visibility,
    seed: newServerSeed(),
    seedHash: '',
  };
  if (visibility === 'private') {
    battle.code = uniqueBattleCode();
    if (password) battle.passwordHash = battlePasswordHash(battle.id, password);
  }
  battle.seedHash = hash256(battle.seed!);
  if (body.withBots === true) {
    while (battle.players.length < battle.seats) {
      const botIndex = battle.players.filter((p) => p.userId.startsWith('bot:')).length;
      const spec = HOUSE_BOT_POOL[botIndex % HOUSE_BOT_POOL.length]!;
      battle.players.push({
        userId: `${spec.id}:${botIndex + 1}`,
        name: spec.name,
        avatar: spec.avatar,
        value: 0,
      });
    }
    createBattle(battle);
    settleBattle(battle);
    return { battle: publicBattle(battle, user.id), balance: user.balance };
  }
  createBattle(battle);
  broadcast({ type: 'battle', battle: publicBattle(battle) });
  return { battle: publicBattle(battle, user.id), balance: user.balance };
});

app.post('/api/battles/:id/bot', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = req.params as { id: string };
  const battle = battleById(id);
  if (!battle) return reply.status(404).send({ error: 'Баттл не найден', code: 'not_found' });
  if (battle.status !== 'waiting') {
    return reply.status(409).send({ error: 'Баттл уже завершён или идёт', code: 'battle_closed' });
  }
  if (!battle.players.some((player) => player.userId === user.id)) {
    return reply.status(403).send({ error: 'Вызвать бота может только участник этого стола', code: 'not_participant' });
  }
  const { fillAll } = (req.body ?? {}) as { fillAll?: boolean };
  const countToAdd = fillAll !== false ? battle.seats - battle.players.length : Math.min(1, battle.seats - battle.players.length);
  if (countToAdd <= 0) {
    return reply.status(409).send({ error: 'Все места уже заняты', code: 'battle_full' });
  }
  for (let step = 0; step < countToAdd; step += 1) {
    const botIndex = battle.players.filter((p) => p.userId.startsWith('bot:')).length;
    const spec = HOUSE_BOT_POOL[botIndex % HOUSE_BOT_POOL.length]!;
    battle.players.push({
      userId: `${spec.id}:${botIndex + 1}`,
      name: spec.name,
      avatar: spec.avatar,
      value: 0,
    });
  }
  saveBattle(battle);
  if (battle.players.length >= battle.seats) {
    settleBattle(battle);
  } else {
    broadcast({ type: 'battle', battle: publicBattle(battle) });
  }
  return { battle: publicBattle(battle, user.id) };
});

/** Общая часть входа в лобби: и по id из списка, и по коду приглашения. */
function joinBattle(user: User, battle: Battle, reply: FastifyReply) {
  if (battle.status !== 'waiting') {
    return reply.status(409).send({ error: 'Баттл уже начался', code: 'battle_closed' });
  }
  if (battle.players.some((player) => player.userId === user.id)) {
    return reply.status(409).send({ error: 'Вы уже участвуете', code: 'already_joined' });
  }
  if (battle.players.length >= battle.seats) {
    return reply.status(409).send({ error: 'Мест нет', code: 'battle_full' });
  }
  if (battleLimited(user.id)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  if (!guardPlay(user, reply, battle.price)) return;
  if (user.balance < battle.price) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  applyBalance(user, -battle.price, 'battle', `баттл: ${battle.caseName}`);
  user.stats.spent += battle.price;
  trackMode(user, 'battles', battle.price, 0);
  recordWager(user, battle.price);
  trackAction(user, 'battles', 1);
  updateUser(user);
  battle.players.push({ userId: user.id, name: user.name, avatar: user.avatar, value: 0 });
  saveBattle(battle);
  broadcast({ type: 'battle', battle: publicBattle(battle) });

  if (battle.players.length >= battle.seats) {
    // Стол бота-хоста (Арена или стол с ботами) — живой игрок заполнил последнее
    // место, ждать больше некого: запускаем раунд сразу, без отсчёта.
    const botHosted = battle.players[0]?.userId.startsWith('bot:');
    if (botHosted || BATTLE_COUNTDOWN_MS <= 0) {
      settleBattle(battle);
    } else {
      battle.startsAt = new Date(Date.now() + BATTLE_COUNTDOWN_MS).toISOString();
      saveBattle(battle);
      scheduleBattleStart(battle);
      broadcast({ type: 'battle', battle: publicBattle(battle) });
    }
  }

  return { battle: publicBattle(battle, user.id), balance: user.balance };
}

app.post('/api/battles/:id/join', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = req.params as { id: string };
  const battle = battleById(id);
  if (!battle) return reply.status(404).send({ error: 'Баттл не найден', code: 'not_found' });
  const password = String((req.body as { password?: string } | null)?.password ?? '').slice(0, 32);
  if (battle.passwordHash && battlePasswordHash(battle.id, password) !== battle.passwordHash) {
    return reply.status(403).send({ error: 'Неверный пароль лобби', code: 'bad_password' });
  }
  return joinBattle(user, battle, reply);
});

/** Вход по коду приглашения: `{ code, password? }`. */
app.post('/api/battles/join', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const body = (req.body ?? {}) as { code?: string; password?: string };
  const code = String(body.code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) {
    return reply.status(400).send({ error: 'Код лобби — 6 символов из письма/ссылки', code: 'bad_code' });
  }
  const battle = allBattles().find((entry) => entry.code === code && entry.status === 'waiting');
  if (!battle) {
    return reply.status(404).send({ error: 'Лобби с таким кодом не найдено или уже началось', code: 'code_not_found' });
  }
  const password = String(body.password ?? '').slice(0, 32);
  if (battle.passwordHash && battlePasswordHash(battle.id, password) !== battle.passwordHash) {
    return reply.status(403).send({ error: 'Неверный пароль лобби', code: 'bad_password' });
  }
  return joinBattle(user, battle, reply);
});

app.post('/api/battles/:id/leave', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = req.params as { id: string };
  const battle = battleById(id);
  if (!battle) return reply.status(404).send({ error: 'Баттл не найден', code: 'not_found' });
  if (battle.status !== 'waiting') {
    return reply.status(409).send({ error: 'Баттл уже начался', code: 'battle_closed' });
  }
  const index = battle.players.findIndex((player) => player.userId === user.id);
  if (index < 0) return reply.status(409).send({ error: 'Вы не участвуете', code: 'not_joined' });

  if (index === 0) {
    cancelBattleStart(battle);
    refundBattle(battle, 'возврат за отменённый баттл');
    return { battle: publicBattle(battle, user.id), balance: user.balance };
  }
  cancelBattleStart(battle);
  battle.players.splice(index, 1);
  applyBalance(user, battle.price, 'battle', `выход из баттла: ${battle.caseName}`);
  user.stats.spent = Math.max(0, user.stats.spent - battle.price);
  trackMode(user, 'battles', -battle.price, 0);
  updateUser(user);
  saveBattle(battle);
  broadcast({ type: 'battle', battle: publicBattle(battle) });
  return { battle: publicBattle(battle, user.id), balance: user.balance };
});

/* ─────────────────────────── апгрейд ─────────────────────────── */

app.post('/api/upgrade', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  counters.upgrades += 1;
  const { stakeUids, stakeAmount, targetId, direction } = (req.body ?? {}) as {
    stakeUids?: string[];
    stakeAmount?: number;
    targetId?: string;
    direction?: string;
  };

  if (!guardPlay(user, reply)) return;

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  const idempotencyId = idempotencyKey ? `${user.id}:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = cachedIdempotent(idempotencyId);
    if (cached !== undefined) return cached;
  }

  const hasSkins = Array.isArray(stakeUids) && stakeUids.length > 0;
  const rawCash = typeof stakeAmount === 'number' && Number.isFinite(stakeAmount) ? Math.round(stakeAmount) : 0;

  let unique: string[] = [];
  let stakes: NonNullable<User['inventory'][number]>[] = [];
  let skinStakeValue = 0;
  let cashStake = Math.max(0, rawCash);

  if (!hasSkins && cashStake <= 0) {
    return reply.status(400).send({ error: 'Выберите от 1 до 4 скинов или ставку с баланса', code: 'bad_stake' });
  }
  if (hasSkins) {
    if (stakeUids!.length > 4) {
      return reply.status(400).send({ error: 'Максимум 4 скина в одном апгрейде', code: 'bad_stake' });
    }
    unique = [...new Set(stakeUids!)];
    stakes = unique
      .map((uid) => user.inventory.find((entry) => entry.uid === uid))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    if (stakes.length !== unique.length) {
      return reply.status(400).send({ error: 'Предмет не найден в инвентаре', code: 'missing_stake' });
    }
    skinStakeValue = stakes.reduce((sum, entry) => sum + entry.item.price, 0);
  }
  if (cashStake > 0) {
    const minCash = hasSkins ? 5 : 15;
    if (cashStake < minCash || cashStake > 100_000) {
      return reply.status(400).send({ error: `Доплата с баланса — от ${minCash} до 100 000 ₽`, code: 'bad_stake' });
    }
    if (user.balance < cashStake) {
      return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
    }
    if (!guardPlay(user, reply, cashStake)) return;
  }

  const stakeValue = skinStakeValue + cashStake;

  const target = targetId ? findTarget(targetId) : null;
  if (!target) return reply.status(404).send({ error: 'Целевой предмет не найден', code: 'not_found' });

  const chance = upgradeChance(stakeValue, target.price, economy().upgradeEdge);
  if (chance === null) {
    return reply.status(400).send({ error: 'Цель слишком дорогая для этой суммы', code: 'chance_too_low' });
  }
  const upgradeExposure = evaluateMaxWinExposure({
    stakeRub: stakeValue,
    grossPotentialPayoutRub: target.price,
    playerRealDepositsRub: user.depositedTotal,
    availablePrizePoolRub: liveHousePoolSnapshot(economyConfig.targetRtp).availablePrizePoolRub,
    isTestAccount: isTestAccountName(user.name) || user.steamId === DEV_PREVIEW_STEAM_ID,
  });
  if (!upgradeExposure.allowed) {
    return reply.status(400).send({
      error: upgradeExposure.reason ?? 'Цель превышает текущий потолок выплаты раунда',
      code: 'exposure_cap',
    });
  }
  if (limited(user.id, 6, 3000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }

  const dir: 'under' | 'over' = direction === 'over' ? 'over' : 'under';
  user.nonce += 1;
  const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, `upgrade:${target.id}:${dir}`);
  const rollUnit = hexToUnit(roll, 0);
  const won = dir === 'over' ? rollUnit >= 1 - chance : rollUnit < chance;

  if (unique.length > 0) {
    const removed = new Set(unique);
    user.inventory = user.inventory.filter((entry) => !removed.has(entry.uid));
    trackMode(user, 'upgrade', skinStakeValue, won ? Math.round(target.price * (skinStakeValue / stakeValue)) : 0);
  }
  if (cashStake > 0) {
    applyBalance(user, -cashStake, 'upgrade', `апгрейд: доплата балансом → ${target.name}`);
    user.stats.spent += cashStake;
    recordWager(user, cashStake);
    trackMode(
      user,
      unique.length > 0 ? 'upgrade' : 'games',
      cashStake,
      won ? target.price - (unique.length > 0 ? Math.round(target.price * (skinStakeValue / stakeValue)) : 0) : 0,
    );
  }
  user.stats.upgrades += 1;

  let item;
  let consolationCashback = 0;
  if (won) {
    item = {
      uid: randomUUID(),
      item: target,
      caseId: 'upgrade',
      caseName: 'Апгрейд',
      obtainedAt: new Date().toISOString(),
    };
    user.inventory.unshift(item);
    user.stats.won += target.price;
    if (unique.length > 0) {
      user.stats.upgradeWon = (user.stats.upgradeWon ?? 0) + target.price;
    }
    user.stats.best = Math.max(user.stats.best, target.price);
  } else if (stakeValue >= 100 && (isTestAccountName(user.name) || !currentProfitValve().bonusThrottleActive)) {
    // Утешительный кэшбэк +2% при промахе (при upgradeEdge = 10% чистый edge владельца остаётся >= 8.2%)
    const rawCb = Math.min(500, Math.max(2, Math.floor(stakeValue * 0.02)));
    consolationCashback = rawCb;
    applyBalance(user, consolationCashback, 'bonus', 'кэшбэк апгрейда 2%');
  }

  trackAction(user, 'upgrades', 1);
  if (won) trackAction(user, 'bestDrop', target.price);
  addHistory(user, {
    id: randomUUID(),
    kind: 'upgrade',
    title: won ? `Апгрейд: ${target.name}` : 'Апгрейд не прошёл',
    item: target,
    value: won ? target.price : stakeValue,
    at: new Date().toISOString(),
    detail: `шанс ${(chance * 100).toFixed(1)}% · nonce ${user.nonce}`,
  });
  updateUser(user);

  if (won && item) {
    const drop: DropEvent = {
      id: item.uid,
      userName: user.name,
      avatar: user.avatar,
      item: target,
      caseName: 'Апгрейд',
      at: item.obtainedAt,
    };
    pushFeed(drop);
    broadcast({ type: 'drop', drop });
  }

  const payload: UpgradeResult = {
    won,
    chance,
    roll,
    rollUnit,
    direction: dir,
    nonce: user.nonce,
    serverSeedHash: user.serverSeedHash,
    balance: user.balance,
    removed: unique,
    stakeValue,
    stakeBalance: cashStake > 0 ? cashStake : undefined,
    consolationCashback: consolationCashback > 0 ? consolationCashback : undefined,
    item,
    target,
  };

  if (idempotencyId) rememberIdempotent(idempotencyId, payload);
  return payload;
});



/* ─────────────────────────── мины ─────────────────────────── */

interface MinesGame {
  id: string;
  userId: string;
  stake: number;
  mineCount: number;
  edge: number;
  mines: number[];
  picks: number[];
  status: MinesStatus;
  startedAt: string;
  finishedAt?: string;
  payout?: number;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
}

const minesStored = getSetting<{ games?: MinesGame[]; feed?: MinesFeedEntry[] }>('mines_state');
const minesGames = new Map<string, MinesGame>(
  (minesStored?.games ?? [])
    .filter((game) => game && game.id && game.userId && game.status === 'active')
    .map((game) => [game.id, game]),
);
let minesFeed: MinesFeedEntry[] = Array.isArray(minesStored?.feed) ? minesStored.feed.slice(0, 20) : [];

function persistMines() {
  saveSetting('mines_state', {
    games: [...minesGames.values()].filter((game) => game.status === 'active'),
    feed: minesFeed.slice(0, 20),
  });
}

function minesView(game: MinesGame): MinesGameView {
  const edge = game.edge ?? economy().minesEdge;
  const multiplier = minesMultiplier(game.mineCount, game.picks.length, edge);
  const safeTotal = MINES.cells - game.mineCount;
  const finished = game.status !== 'active';
  return {
    id: game.id,
    stake: game.stake,
    mineCount: game.mineCount,
    picks: [...game.picks],
    multiplier,
    cashout: minesCashout(game.stake, multiplier),
    nextMultiplier:
      game.picks.length < safeTotal ? minesMultiplier(game.mineCount, game.picks.length + 1, edge) : multiplier,
    status: game.status,
    startedAt: game.startedAt,
    finishedAt: game.finishedAt,
    mines: finished ? [...game.mines] : undefined,
    payout: game.payout,
    serverSeedHash: game.serverSeedHash,
    clientSeed: game.clientSeed,
    nonce: game.nonce,
  };
}

function minesFinish(game: MinesGame, status: MinesStatus, payout = 0) {
  const user = userById(game.userId);
  if (!user) {
    minesGames.delete(game.id);
    persistMines();
    return;
  }
  game.status = status;
  game.finishedAt = new Date().toISOString();
  game.payout = payout;
  const multiplier = minesMultiplier(game.mineCount, game.picks.length, game.edge ?? economy().minesEdge);
  if (status === 'expired') {
    applyBalance(user, game.stake, 'game', 'возврат: мины зависли');
    user.stats.spent = Math.max(0, user.stats.spent - game.stake);
    trackMode(user, 'games', -game.stake, 0);
    addHistory(user, {
      id: randomUUID(),
      kind: 'mines',
      title: 'Мины: возврат ставки',
      value: 0,
      at: game.finishedAt,
      detail: 'раунд не был завершён',
    });
    notify(user, { kind: 'bonus', title: 'Раунд в минах отменён', body: `Ставка ${game.stake} возвращена на баланс` });
  } else if (status === 'lost') {
    addHistory(user, {
      id: randomUUID(),
      kind: 'mines',
      title: 'Мины: мина',
      value: 0,
      at: game.finishedAt,
      detail: `ставка ${game.stake} · ${game.picks.length} безопасных`,
    });
  } else {
    applyBalance(user, payout, 'game', `мины: выплата ×${multiplier}`);
    user.stats.won += payout;
    trackMode(user, 'games', 0, payout);
    user.stats.best = Math.max(user.stats.best, payout);
    addHistory(user, {
      id: randomUUID(),
      kind: 'mines',
      title: `Мины ×${multiplier}`,
      value: payout,
      at: game.finishedAt,
      detail: `${game.picks.length} из ${MINES.cells - game.mineCount} безопасных`,
    });
    counters.minesPayout += payout;
    if (payout > 0) {
      minesFeed.unshift({
        id: game.id,
        name: user.name,
        payout,
        multiplier,
        mineCount: game.mineCount,
        at: game.finishedAt,
      });
      minesFeed = minesFeed.slice(0, 20);
    }
  }
  minesGames.delete(game.id);
  persistMines();
  updateUser(user);
}

/** Просроченный раунд возвращает ставку: игрок не должен терять деньги из-за закрытой вкладки. */
function expireMines(now = Date.now()): number {
  let expired = 0;
  for (const game of [...minesGames.values()]) {
    if (now - new Date(game.startedAt).getTime() < MINES.ttlMs) continue;
    minesFinish(game, 'expired');
    expired += 1;
  }
  return expired;
}

function activeMines(userId: string): MinesGame | null {
  for (const game of minesGames.values()) {
    if (game.userId !== userId) continue;
    if (Date.now() - new Date(game.startedAt).getTime() >= MINES.ttlMs) {
      minesFinish(game, 'expired');
      return null;
    }
    return game;
  }
  return null;
}

app.get('/api/mines', async (req) => {
  const viewer = userBySession(req.cookies?.bubs_sid);
  const game = viewer ? activeMines(viewer.id) : null;
  return {
    config: {
      cells: MINES.cells,
      minMines: MINES.minMines,
      maxMines: MINES.maxMines,
      minStake: MINES.minStake,
      maxStake: MINES.maxStake,
      edge: economy().minesEdge,
      rtp: 1 - economy().minesEdge,
      ttlMinutes: Math.round(MINES.ttlMs / 60_000),
    },
    active: game ? minesView(game) : null,
    feed: minesFeed.slice(0, 12),
    balance: viewer?.balance ?? null,
  };
});

app.post('/api/mines/start', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { stake: rawStake, mines: rawMines } = (req.body ?? {}) as { stake?: unknown; mines?: unknown };
  const stake = normalizeMinesStake(rawStake);
  const mineCount = normalizeMinesCount(rawMines);
  if (stake === null) {
    return reply.status(400).send({ error: `Ставка от ${MINES.minStake} до ${MINES.maxStake} ₽`, code: 'bad_stake' });
  }
  if (mineCount === null) {
    return reply.status(400).send({ error: `Мин от ${MINES.minMines} до ${MINES.maxMines}`, code: 'bad_mines' });
  }
  if (!guardPlay(user, reply, stake)) return;
  if (limited(user.id, 4, 2500)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const existing = activeMines(user.id);
  if (existing) {
    return reply.status(409).send({ error: 'Сначала завершите текущий раунд', code: 'mines_active', game: minesView(existing) });
  }
  if (user.balance < stake) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  user.nonce += 1;
  const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, `mines:${stake}:${mineCount}`);
  const game: MinesGame = {
    id: randomUUID(),
    userId: user.id,
    stake,
    mineCount,
    edge: economy().minesEdge,
    mines: minesLayout(roll, mineCount),
    picks: [],
    status: 'active',
    startedAt: new Date().toISOString(),
    serverSeedHash: user.serverSeedHash,
    clientSeed: user.clientSeed,
    nonce: user.nonce,
  };
  applyBalance(user, -stake, 'game', `мины: ставка (${mineCount} мин)`);
  user.stats.spent += stake;
  trackMode(user, 'games', stake, 0);
  recordWager(user, stake);
  counters.minesGames += 1;
  counters.minesWagered += stake;
  minesGames.set(game.id, game);
  persistMines();
  updateUser(user);
  return { game: minesView(game), balance: user.balance };
});

app.post('/api/mines/reveal', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const game = activeMines(user.id);
  if (!game) return reply.status(404).send({ error: 'Активного раунда нет', code: 'no_game' });
  if (limited(user.id, 12, 1000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const cell = Math.round(Number((req.body as { cell?: unknown } | null)?.cell));
  if (!Number.isFinite(cell) || cell < 0 || cell >= MINES.cells) {
    return reply.status(400).send({ error: 'Нет такой клетки', code: 'bad_cell' });
  }
  if (game.picks.includes(cell)) {
    return reply.status(400).send({ error: 'Клетка уже открыта', code: 'cell_open' });
  }

  if (game.mines.includes(cell)) {
    minesFinish(game, 'lost');
    return { safe: false, cell, game: minesView(game), balance: user.balance };
  }

  game.picks.push(cell);
  const safeTotal = MINES.cells - game.mineCount;
  if (game.picks.length >= safeTotal) {
    const multiplier = minesMultiplier(game.mineCount, game.picks.length, game.edge ?? economy().minesEdge);
    minesFinish(game, 'won', minesCashout(game.stake, multiplier));
  } else {
    persistMines();
    updateUser(user);
  }
  return { safe: true, cell, game: minesView(game), balance: user.balance };
});

app.post('/api/mines/cashout', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const game = activeMines(user.id);
  if (!game) return reply.status(404).send({ error: 'Активного раунда нет', code: 'no_game' });
  if (game.picks.length === 0) {
    return reply.status(400).send({ error: 'Сначала откройте хотя бы одну клетку', code: 'no_picks' });
  }
  if (limited(user.id, 4, 2000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const multiplier = minesMultiplier(game.mineCount, game.picks.length, game.edge ?? economy().minesEdge);
  const payout = minesCashout(game.stake, multiplier);
  minesFinish(game, 'won', payout);
  return { game: minesView(game), balance: user.balance, payout };
});



/* ─────────────────────────── плинко ─────────────────────────── */

interface PlinkoFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  slot: number;
  risk: PlinkoRisk;
  at: string;
}

const plinkoStored = getSetting<{ feed?: PlinkoFeedEntry[] }>('plinko_feed');
let plinkoFeed: PlinkoFeedEntry[] = Array.isArray(plinkoStored?.feed)
  ? plinkoStored.feed.filter((entry) => Number(entry?.multiplier) > 1).slice(0, 20)
  : [];

app.get('/api/plinko', async (req) => {
  const viewer = userBySession(req.cookies?.bubs_sid);
  const edge = economy().plinkoEdge;
  const tables = Object.fromEntries(
    PLINKO_RISKS.map((risk) => [
      risk,
      PLINKO_TABLES[risk].map((_value, slot) => plinkoMultiplier(risk, slot, edge)),
    ]),
  ) as Record<PlinkoRisk, number[]>;
  return {
    config: {
      rows: PLINKO.rows,
      risks: PLINKO_RISKS,
      tables,
      minStake: PLINKO.minStake,
      maxStake: PLINKO.maxStake,
      edge,
      rtp: 1 - edge,
    },
    feed: plinkoFeed.slice(0, 12),
    balance: viewer?.balance ?? null,
  };
});

app.post('/api/plinko', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  counters.plinkoGames += 1;
  const { stake: rawStake, risk: rawRisk } = (req.body ?? {}) as { stake?: unknown; risk?: unknown };
  const stake = normalizePlinkoStake(rawStake);
  const risk = normalizePlinkoRisk(rawRisk);
  if (stake === null) {
    return reply.status(400).send({ error: `Ставка от ${PLINKO.minStake} до ${PLINKO.maxStake} ₽`, code: 'bad_stake' });
  }
  if (!guardPlay(user, reply, stake)) return;
  if (limited(user.id, 6, 2000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  if (user.balance < stake) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  const idempotencyId = idempotencyKey ? `${user.id}:plinko:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = cachedIdempotent(idempotencyId);
    if (cached !== undefined) return cached;
  }

  user.nonce += 1;
  const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, `plinko:${stake}:${risk}`);
  const { path, slot } = plinkoPath(roll);
  const multiplier = plinkoMultiplier(risk, slot, economy().plinkoEdge);
  const payout = plinkoPayout(stake, multiplier);

  applyBalance(user, -stake, 'game', `плинко: ставка (${risk})`);
  user.stats.spent += stake;
  trackMode(user, 'games', stake, 0);
  recordWager(user, stake);
  counters.plinkoWagered += stake;
  if (payout > 0) {
    applyBalance(user, payout, 'game', `плинко: выплата ×${multiplier}`);
    user.stats.won += payout;
    trackMode(user, 'games', 0, payout);
    user.stats.best = Math.max(user.stats.best, payout);
    counters.plinkoPayout += payout;
    if (payout > stake) {
      plinkoFeed.unshift({
        id: randomUUID(),
        name: user.name,
        payout,
        multiplier,
        slot,
        risk,
        at: new Date().toISOString(),
      });
      plinkoFeed = plinkoFeed.slice(0, 20);
      saveSetting('plinko_feed', { feed: plinkoFeed });
    }
  }
  addHistory(user, {
    id: randomUUID(),
    kind: 'plinko',
    title: payout > 0 ? `Плинко ×${multiplier}` : 'Плинко: мимо',
    value: payout,
    at: new Date().toISOString(),
    detail: `слот ${slot} · риск ${risk}`,
  });
  updateUser(user);

  const payload = {
    path,
    slot,
    stake,
    multiplier,
    payout,
    balance: user.balance,
    nonce: user.nonce,
    clientSeed: user.clientSeed,
    serverSeedHash: user.serverSeedHash,
    roll,
  };
  if (idempotencyId) rememberIdempotent(idempotencyId, payload);
  return payload;
});



/* ─────────────────────────── кости ─────────────────────────── */

interface DiceFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  roll: number;
  chance: number;
  direction: DiceDirection;
  at: string;
}

const diceStored = getSetting<{ feed?: DiceFeedEntry[] }>('dice_feed');
let diceFeed: DiceFeedEntry[] = Array.isArray(diceStored?.feed)
  ? diceStored.feed.filter((entry) => Number(entry?.multiplier) > 1).slice(0, 20)
  : [];

app.get('/api/dice', async (req) => {
  const viewer = userBySession(req.cookies?.bubs_sid);
  const edge = economy().diceEdge;
  return {
    config: {
      minStake: DICE.minStake,
      maxStake: DICE.maxStake,
      minChance: DICE.minChance,
      maxChance: DICE.maxChance,
      directions: DICE_DIRECTIONS,
      edge,
      rtp: 1 - edge,
    },
    multipliers: Array.from({ length: DICE.maxChance - DICE.minChance + 1 }, (_, index) =>
      diceMultiplier(DICE.minChance + index, edge),
    ),
    feed: diceFeed.slice(0, 12),
    balance: viewer?.balance ?? null,
  };
});

app.post('/api/dice', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const body = (req.body ?? {}) as { stake?: unknown; chance?: unknown; direction?: unknown };
  const stake = Math.round(Number(body.stake));
  const chance = normalizeDiceChance(body.chance);
  const direction = normalizeDiceDirection(body.direction);
  if (!Number.isFinite(stake) || stake < DICE.minStake || stake > DICE.maxStake) {
    return reply.status(400).send({ error: `Ставка от ${DICE.minStake} до ${DICE.maxStake} ₽`, code: 'bad_stake' });
  }
  if (chance === null) {
    return reply.status(400).send({ error: `Шанс от ${DICE.minChance} до ${DICE.maxChance} %`, code: 'bad_chance' });
  }
  if (!guardPlay(user, reply, stake)) return;
  if (limited(user.id, 6, 2000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  if (user.balance < stake) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  const idempotencyId = idempotencyKey ? `${user.id}:dice:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = cachedIdempotent(idempotencyId);
    if (cached !== undefined) return cached;
  }

  counters.diceGames += 1;
  user.nonce += 1;
  const rollHex = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, `dice:${stake}:${chance}:${direction}`);
  const roll = diceRoll(rollHex);
  const win = diceWin(direction, chance, roll);
  const multiplier = diceMultiplier(chance, economy().diceEdge);
  const payout = win ? dicePayout(stake, chance, economy().diceEdge) : 0;

  applyBalance(user, -stake, 'game', `кости: ставка ${chance}% ${direction}`);
  user.stats.spent += stake;
  trackMode(user, 'games', stake, 0);
  recordWager(user, stake);
  counters.diceWagered += stake;
  if (payout > 0) {
    applyBalance(user, payout, 'game', `кости: выплата ×${multiplier.toFixed(2)}`);
    user.stats.won += payout;
    trackMode(user, 'games', 0, payout);
    user.stats.best = Math.max(user.stats.best, payout);
    counters.dicePayout += payout;
    if (payout > stake) {
      diceFeed.unshift({
        id: randomUUID(),
        name: user.name,
        payout,
        multiplier,
        roll,
        chance,
        direction,
        at: new Date().toISOString(),
      });
      diceFeed = diceFeed.slice(0, 20);
      saveSetting('dice_feed', { feed: diceFeed });
    }
  }
  addHistory(user, {
    id: randomUUID(),
    kind: 'dice',
    title: win ? `Кости ×${multiplier.toFixed(2)}` : 'Кости: мимо',
    value: payout,
    at: new Date().toISOString(),
    detail: `ролл ${roll.toFixed(2)} · ${direction === 'under' ? '<' : '≥'} ${diceThreshold(direction, chance)} · nonce ${user.nonce}`,
  });
  updateUser(user);

  const payload = {
    win,
    stake,
    roll,
    threshold: diceThreshold(direction, chance),
    chance,
    direction,
    multiplier,
    payout,
    balance: user.balance,
    nonce: user.nonce,
    clientSeed: user.clientSeed,
    serverSeedHash: user.serverSeedHash,
  };
  if (idempotencyId) rememberIdempotent(idempotencyId, payload);
  return payload;
});


/* ─────────────────────────── колесо ─────────────────────────── */

interface WheelFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  index: number;
  at: string;
}

const wheelStored = getSetting<{ feed?: WheelFeedEntry[] }>('wheel_feed');
let wheelFeed: WheelFeedEntry[] = Array.isArray(wheelStored?.feed)
  ? wheelStored.feed.filter((entry) => Number(entry?.multiplier) > 1).slice(0, 20)
  : [];

function wheelConfig(edge = economy().wheelEdge) {
  const segments = wheelSegments(edge);
  return {
    segments: segments.map((segment, index) => ({
      index,
      multiplier: segment.multiplier,
      weight: segment.weight,
      chance: Math.round((segment.weight / 10_000) * 10_000) / 100,
    })),
    minStake: WHEEL.minStake,
    maxStake: WHEEL.maxStake,
    edge,
    rtp: Math.round(wheelBaseRtp(segments) * 10_000) / 10_000,
  };
}

app.get('/api/wheel', async (req) => {
  const viewer = userBySession(req.cookies?.bubs_sid);
  return {
    config: wheelConfig(),
    feed: wheelFeed.slice(0, 12),
    balance: viewer?.balance ?? null,
  };
});

app.post('/api/wheel/spin', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const stake = normalizeWheelStake((req.body as { stake?: unknown } | null)?.stake);
  if (stake === null) {
    return reply.status(400).send({ error: `Ставка от ${WHEEL.minStake} до ${WHEEL.maxStake} ₽`, code: 'bad_stake' });
  }
  if (!guardPlay(user, reply, stake)) return;
  if (limited(user.id, 6, 2000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  if (user.balance < stake) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  const idempotencyId = idempotencyKey ? `${user.id}:wheel:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = cachedIdempotent(idempotencyId);
    if (cached !== undefined) return cached;
  }

  const edge = economy().wheelEdge;
  const segments = wheelSegments(edge);
  user.nonce += 1;
  const rollHex = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, `wheel:${stake}`);
  const index = wheelIndex(rollHex, segments);
  const multiplier = segments[index]?.multiplier ?? 0;
  const payout = wheelPayout(stake, multiplier);

  counters.wheelGames += 1;
  counters.wheelWagered += stake;
  applyBalance(user, -stake, 'game', 'колесо: ставка');
  user.stats.spent += stake;
  trackMode(user, 'games', stake, 0);
  recordWager(user, stake);
  if (payout > 0) {
    applyBalance(user, payout, 'game', `колесо: выплата ×${multiplier.toFixed(2)}`);
    user.stats.won += payout;
    trackMode(user, 'games', 0, payout);
    user.stats.best = Math.max(user.stats.best, payout);
    counters.wheelPayout += payout;
    if (payout > stake) {
      wheelFeed.unshift({
        id: randomUUID(),
        name: user.name,
        payout,
        multiplier,
        index,
        at: new Date().toISOString(),
      });
      wheelFeed = wheelFeed.slice(0, 20);
      saveSetting('wheel_feed', { feed: wheelFeed });
    }
  }
  addHistory(user, {
    id: randomUUID(),
    kind: 'wheel',
    title: payout > 0 ? `Колесо ×${multiplier.toFixed(2)}` : 'Колесо: мимо',
    value: payout,
    at: new Date().toISOString(),
    detail: `сектор ${index + 1} · nonce ${user.nonce}`,
  });
  updateUser(user);

  const payload = {
    index,
    multiplier,
    payout,
    stake,
    winning: payout > stake,
    balance: user.balance,
    nonce: user.nonce,
    clientSeed: user.clientSeed,
    serverSeedHash: user.serverSeedHash,
    segments: segments.map((segment) => segment.multiplier),
    edge,
  };
  if (idempotencyId) rememberIdempotent(idempotencyId, payload);
  return payload;
});

/* ─────────────────────────── краш ─────────────────────────── */

interface CrashFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  crashPoint: number;
  at: string;
}

const crashStored = getSetting<{ feed?: CrashFeedEntry[] }>('crash_feed');
let crashFeed: CrashFeedEntry[] = Array.isArray(crashStored?.feed)
  ? crashStored.feed.filter((entry) => Number(entry?.multiplier) > 1).slice(0, 20)
  : [];
/** Активные раунды, которые нужно закрыть, даже если игрок закрыл вкладку. */
const activeCrashIds = new Set(allUsers().filter((user) => user.crash).map((user) => user.id));

const CRASH_RULES = {
  minStake: CRASH.minStake,
  maxStake: CRASH.maxStake,
  minCashout: CRASH.minCashout,
  maxMultiplier: CRASH.maxMultiplier,
  growth: CRASH.growth,
};

function crashElapsed(round: { startedAt: string }, now = Date.now()): number {
  const started = new Date(round.startedAt).getTime();
  return Number.isFinite(started) ? Math.max(0, now - started) : 0;
}

/** Публичное представление активного раунда: без точки краша и без сида. */
function crashActiveView(round: NonNullable<User['crash']>, now = Date.now()) {
  const elapsed = crashElapsed(round, now);
  return {
    id: round.id,
    stake: round.stake,
    startedAt: round.startedAt,
    elapsedMs: elapsed,
    current: crashMultiplierAt(elapsed),
    clientSeed: round.clientSeed,
    serverSeedHash: round.serverSeedHash,
    nonce: round.nonce,
    autoCashout: round.autoCashout ?? null,
    maxMultiplier: CRASH.maxMultiplier,
    minCashout: CRASH.minCashout,
    growth: CRASH.growth,
  };
}

/** Цель авто-кэшаута: сотые, в пределах раунда; мусор превращается в «выключено». */
function normalizeCrashAuto(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const target = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(target) || target < CRASH.minCashout || target > CRASH.maxMultiplier) return null;
  return target;
}

/** Сид, точка и ролл раскрываются только после завершения раунда. */
function crashReveal(round: NonNullable<User['crash']>) {
  return {
    id: round.id,
    stake: round.stake,
    crashPoint: round.crashPoint,
    serverSeed: round.serverSeed,
    serverSeedHash: round.serverSeedHash,
    clientSeed: round.clientSeed,
    nonce: round.nonce,
  };
}

/**
 * Раунд дожил до точки краша: ставка уже списана, выплаты нет.
 * Пишем историю один раз и очищаем активный раунд.
 */
function settleCrashBust(user: User, round: NonNullable<User['crash']>, now = Date.now()): CrashResult {
  const result: CrashResult = {
    id: round.id,
    stake: round.stake,
    crashPoint: round.crashPoint,
    multiplier: 0,
    payout: 0,
    at: new Date(now).toISOString(),
    busted: true,
    serverSeed: round.serverSeed,
    clientSeed: round.clientSeed,
    nonce: round.nonce,
  };
  user.crash = null;
  user.crashLast = result;
  activeCrashIds.delete(user.id);
  addHistory(user, {
    id: randomUUID(),
    kind: 'crash',
    title: `Краш: взрыв ×${round.crashPoint.toFixed(2)}`,
    value: 0,
    at: result.at,
    detail: `ставка ${round.stake} ₽ · nonce ${round.nonce}`,
  });
  updateUser(user);
  return result;
}

/** Общая выплата: ручной кэшаут и серверный авто-кэшаут идут одним путём. */
function settleCrashCashout(
  user: User,
  round: NonNullable<User['crash']>,
  multiplier: number,
  now = Date.now(),
): CrashResult {
  const payout = crashPayout(round.stake, multiplier);
  applyBalance(user, payout, 'game', `краш: выплата ×${multiplier.toFixed(2)}`);
  user.stats.won += payout;
  trackMode(user, 'games', 0, payout);
  user.stats.best = Math.max(user.stats.best, payout);
  counters.crashPayout += payout;
  const result: CrashResult = {
    id: round.id,
    stake: round.stake,
    crashPoint: round.crashPoint,
    multiplier,
    payout,
    at: new Date(now).toISOString(),
    busted: false,
    serverSeed: round.serverSeed,
    clientSeed: round.clientSeed,
    nonce: round.nonce,
  };
  user.crash = null;
  user.crashLast = result;
  activeCrashIds.delete(user.id);
  addHistory(user, {
    id: randomUUID(),
    kind: 'crash',
    title: `Краш ×${multiplier.toFixed(2)}`,
    value: payout,
    at: result.at,
    detail: `точка ×${round.crashPoint.toFixed(2)} · ставка ${round.stake} ₽ · nonce ${round.nonce}`,
  });
  if (payout > round.stake) {
    crashFeed.unshift({
      id: round.id,
      name: user.name,
      payout,
      multiplier,
      crashPoint: round.crashPoint,
      at: result.at,
    });
    crashFeed = crashFeed.slice(0, 20);
    saveSetting('crash_feed', { feed: crashFeed });
  }
  updateUser(user);
  return result;
}

/**
 * Сначала авто-кэшаут, потом краш: если цель ниже точки краша, она была
 * достигнута раньше, и опоздавший клиент не должен терять выплату.
 */
function settleCrashIfDue(user: User, round: NonNullable<User['crash']>, now = Date.now()): CrashResult | null {
  const current = crashMultiplierAt(crashElapsed(round, now));
  if (round.autoCashout && round.autoCashout < round.crashPoint && current >= round.autoCashout) {
    return settleCrashCashout(user, round, round.autoCashout, now);
  }
  if (current >= round.crashPoint) return settleCrashBust(user, round, now);
  return null;
}

function crashConfigPayload() {
  return {
    minStake: CRASH.minStake,
    maxStake: CRASH.maxStake,
    minCashout: CRASH.minCashout,
    maxMultiplier: CRASH.maxMultiplier,
    growth: CRASH.growth,
    edge: economy().crashEdge,
    rtp: 1 - economy().crashEdge,
  };
}

app.get('/api/crash', async (req, reply) => {
  reply.header('cache-control', 'no-store');
  const viewer = userBySession(req.cookies?.bubs_sid);
  const now = Date.now();
  if (viewer?.crash) settleCrashIfDue(viewer, viewer.crash, now);
  return {
    config: crashConfigPayload(),
    rules: CRASH_RULES,
    feed: crashFeed.slice(0, 12),
    balance: viewer?.balance ?? null,
    active: viewer?.crash ? crashActiveView(viewer.crash, now) : null,
    last: viewer?.crashLast ?? null,
    serverNow: now,
  };
});

app.post('/api/crash/start', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const body = (req.body ?? {}) as { stake?: unknown; autoCashout?: unknown };
  const stake = normalizeCrashStake(body.stake);
  const autoCashout = normalizeCrashAuto(body.autoCashout);
  if (stake === null) {
    return reply.status(400).send({
      error: `Ставка от ${CRASH.minStake} до ${CRASH.maxStake} ₽`,
      code: 'bad_stake',
    });
  }

  const now = Date.now();
  if (user.crash) {
    if (!settleCrashIfDue(user, user.crash, now)) {
      return reply.status(409).send({
        error: 'Раунд уже идёт — заберите выплату или дождитесь краша',
        code: 'crash_active',
        active: crashActiveView(user.crash, now),
        serverNow: now,
      });
    }
  }
  if (!guardPlay(user, reply, stake)) return;
  if (limited(user.id, 4, 5000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  if (user.balance < stake) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  counters.crashGames += 1;
  const id = randomUUID();
  const seed = secretOf(user.id);
  user.nonce += 1;
  const nonce = user.nonce;
  const roll = provableRoll(seed, user.clientSeed, nonce, `crash:${id}`);
  const crashPoint = crashPointFromHex(roll, economy().crashEdge);

  applyBalance(user, -stake, 'game', 'краш: ставка');
  user.stats.spent += stake;
  trackMode(user, 'games', stake, 0);
  recordWager(user, stake);
  counters.crashWagered += stake;
  activeCrashIds.add(user.id);
  user.crash = {
    id,
    stake,
    startedAt: new Date(now).toISOString(),
    crashPoint,
    serverSeed: seed,
    serverSeedHash: hash256(seed),
    clientSeed: user.clientSeed,
    nonce,
    autoCashout,
  };
  updateUser(user);

  return {
    active: crashActiveView(user.crash, now),
    balance: user.balance,
    serverNow: now,
  };
});

app.post('/api/crash/cashout', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const round = user.crash;
  if (!round) {
    return reply.status(409).send({ error: 'Активного раунда нет', code: 'no_round' });
  }
  const now = Date.now();
  const elapsed = crashElapsed(round, now);
  const current = crashMultiplierAt(elapsed);
  const target = round.autoCashout;
  const effective =
    target && target < round.crashPoint && current >= target ? target : current;

  if (target && target < round.crashPoint && current >= target) {
    const last = settleCrashCashout(user, round, target, now);
    return {
      busted: false,
      payout: last.payout,
      multiplier: target,
      balance: user.balance,
      last,
      ...crashReveal(round),
      serverNow: now,
    };
  }

  if (current >= round.crashPoint) {
    const last = settleCrashBust(user, round, now);
    return {
      busted: true,
      ...crashReveal(round),
      current,
      balance: user.balance,
      last,
      serverNow: now,
    };
  }
  if (effective < CRASH.minCashout) {
    return reply.status(400).send({
      error: `Забирать можно с ×${CRASH.minCashout.toFixed(2)}`,
      code: 'too_early',
      current,
    });
  }

  const result = settleCrashCashout(user, round, effective, now);
  return {
    busted: false,
    payout: result.payout,
    multiplier: effective,
    balance: user.balance,
    last: result,
    ...crashReveal(round),
    serverNow: now,
  };
});


/**
 * Фоновый арбитр: авто-кэшаут и краш закрываются без запроса клиента.
 * Раз в 1,2 с проверяем только те профили, у которых есть активный раунд.
 */
const crashSweeper = setInterval(() => {
  if (!activeCrashIds.size) return;
  const now = Date.now();
  for (const userId of [...activeCrashIds]) {
    const player = userById(userId);
    if (!player?.crash) {
      activeCrashIds.delete(userId);
      continue;
    }
    try {
      settleCrashIfDue(player, player.crash, now);
    } catch {
      activeCrashIds.delete(userId);
    }
  }
}, 1200);
crashSweeper.unref?.();

/* ─────────────────────────── бонусы ─────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;

/* ─────────────────────────── кейс дня ─────────────────────────── */

/**
 * Кейс дня — не подарок за вход. Условия держат экономику: депозит отсекает
 * пустые аккаунты, оборот между выдачами покрывает EV, кулдаун не даёт
 * превратить его в ежедневную ренту. Числа меняются env без пересборки.
 */
const FREE_CASE_ENABLED = process.env.FREE_CASE !== 'off';
const FREE_CASE_BASE = String(process.env.FREE_CASE_BASE ?? 'crate-4352');
const FREE_CASE_RULES: FreeCaseRules = {
  minDeposit: Math.max(0, Math.round(Number(process.env.FREE_CASE_MIN_DEPOSIT ?? 500) || 0)),
  // 2 000 оборота при RTP 94 % дают ~120 ₽ маржи — кейс с EV 100 окупается.
  minWager: Math.max(100, Math.round(Number(process.env.FREE_CASE_MIN_WAGER ?? 2000) || 0)),
  cooldownHours: Math.max(1, Number(process.env.FREE_CASE_COOLDOWN_HOURS ?? 24) || 24),
};

const STREAK_REWARD = Math.max(
  0,
  Math.min(STREAK_REWARD_MAX, Math.round(Number(process.env.STREAK_REWARD ?? STREAK_REWARD_DEFAULT) || 0)),
);

function streakStatus(user: User | null) {
  return streakRewardStatus(
    {
      log: user?.freeCaseLog ?? [],
      lastClaimAt: user?.streakRewardAt ?? null,
      selfExcluded: user ? selfExcluded(user) : false,
      reward: STREAK_REWARD,
    },
    Date.now(),
  );
}

function freeCaseWindow(since: number) {
  let claims = 0;
  let value = 0;
  // Отдельный журнал, а не инвентарь или история: предмет могли продать,
  // а история ограничена 60 записями и вытеснит выдачу у активного игрока.
  for (const user of allUsers()) {
    for (const entry of user.freeCaseLog ?? []) {
      const at = new Date(entry.at).getTime();
      if (!Number.isFinite(at) || at < since) continue;
      claims += 1;
      value += entry.value;
    }
  }
  return { claims, value };
}

function dailyCaseRecord() {
  const base = rawCase(FREE_CASE_BASE) ?? rawCase('crate-4352');
  if (!base) return null;
  return { ...base, id: 'daily', name: 'Кейс дня', image: '', released: 'daily', accent: '#86df5a' };
}

function freeCasePayload(user: User | null) {
  const record = dailyCaseRecord();
  if (!record) {
    return { enabled: false, available: false, rules: FREE_CASE_RULES, case: null };
  }
  const progress = freeCaseProgress(
    {
      claimedAt: user?.freeCaseAt ?? null,
      wagerBase: user?.freeCaseWagerBase ?? 0,
      spent: user?.stats.spent ?? 0,
      depositedTotal: user?.depositedTotal ?? 0,
    },
    FREE_CASE_RULES,
  );
  const sorted = [...record.contents].sort((a, b) => b.price - a.price);
  // Витрина показывает разные редкости, а не шесть самых дорогих перчаток:
  // иначе кейс выглядит как один приз с шестью подписями.
  const picked: typeof sorted = [];
  const seenTiers = new Set<string>();
  for (const entry of sorted) {
    if (picked.length >= 6) break;
    if (seenTiers.has(entry.tier)) continue;
    seenTiers.add(entry.tier);
    picked.push(entry);
  }
  for (const entry of sorted) {
    if (picked.length >= 6) break;
    if (!picked.includes(entry)) picked.push(entry);
  }
  const top = picked.map((entry) => ({
    name: entry.skin.name,
    image: entry.skin.image,
    price: entry.price,
    tier: entry.tier,
    chance: Math.round(entry.chance * 10000) / 100,
    color: RARITY_COLOR[entry.tier],
  }));
  return {
    enabled: FREE_CASE_ENABLED,
    available: FREE_CASE_ENABLED && progress.ready,
    rules: FREE_CASE_RULES,
    ...progress,
    /** Серия — витрина привычки; награда платится отдельным действием и только за 7 дней. */
    streak: dailyClaimStreak(user?.freeCaseLog ?? []),
    streakReward: streakStatus(user),
    claims: (user?.freeCaseLog ?? []).length,
    lastClaimAt: user?.freeCaseLog?.[0]?.at ?? null,
    case: {
      name: 'Кейс дня',
      ev: Math.round(record.ev),
      items: record.contents.length,
      top,
    },
  };
}

function nextDailyAt(user: User): string {
  if (!user.dailyClaimedAt) return new Date(0).toISOString();
  return new Date(new Date(user.dailyClaimedAt).getTime() + DAY_MS).toISOString();
}

app.get('/api/bonus/free-case', async (req) => {
  // Гостю тоже показываем кейс и условия: это витрина, а не закрытая комната.
  return freeCasePayload(currentUser(req));
});

app.post('/api/bonus/free-case/open', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!guardPlay(user, reply, 0)) return;
  if (!FREE_CASE_ENABLED) {
    return reply.status(410).send({ error: 'Кейс дня временно выключен', code: 'free_case_disabled' });
  }
  if (limited(`free:${user.id}`, 4, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const record = dailyCaseRecord();
  if (!record) return reply.status(503).send({ error: 'Кейс дня недоступен', code: 'case_unavailable' });

  const progress = freeCaseProgress(
    {
      claimedAt: user.freeCaseAt ?? null,
      wagerBase: user.freeCaseWagerBase ?? 0,
      spent: user.stats.spent,
      depositedTotal: user.depositedTotal,
    },
    FREE_CASE_RULES,
  );
  if (!progress.depositReady) {
    return reply.status(403).send({
      error: `Кейс дня открывается после подтверждённого пополнения от ${FREE_CASE_RULES.minDeposit} ₽`,
      code: 'deposit_required',
      minDeposit: FREE_CASE_RULES.minDeposit,
      deposited: progress.deposited,
    });
  }
  if (!progress.wagerReady) {
    return reply.status(403).send({
      error: `До кейса осталось ${progress.wagerLeft} ₽ оборота`,
      code: 'wager_required',
      minWager: FREE_CASE_RULES.minWager,
      wagerSince: progress.wagerSince,
      wagerLeft: progress.wagerLeft,
    });
  }
  if (!progress.cooldownReady) {
    return reply.status(409).send({
      error: 'Кейс дня уже получен — возвращайтесь после кулдауна',
      code: 'already_claimed',
      nextAt: progress.nextAt,
    });
  }

  user.nonce += 1;
  const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, record.id);
  const prize = drawItem(record, roll, hexToUnit(roll, 2));
  const at = new Date().toISOString();
  const inventoryItem = {
    uid: randomUUID(),
    item: prize,
    caseId: record.id,
    caseName: record.name,
    obtainedAt: at,
  };
  user.inventory.unshift(inventoryItem);
  user.freeCaseAt = at;
  user.freeCaseWagerBase = user.stats.spent;
  user.freeCaseLog = [{ at, value: prize.price }, ...(user.freeCaseLog ?? [])].slice(0, 90);
  counters.freeCaseClaims += 1;
  counters.freeCaseValue += prize.price;
  addHistory(user, {
    id: inventoryItem.uid,
    kind: 'open',
    title: record.name,
    item: prize,
    value: prize.price,
    at,
    caseId: 'daily',
    detail: `nonce ${user.nonce} · бесплатно после оборота`,
  });
  notify(user, {
    kind: 'bonus',
    title: `Кейс дня: ${prize.name}`,
    body: `${prize.wear} · ${prize.price} ₽ · предмет в инвентаре`,
  });
  addAudit({
    id: randomUUID(),
    at,
    actor: user.name,
    action: 'free_case_open',
    target: user.id.slice(0, 8),
    detail: `${prize.name} · ${prize.price} ₽`,
  });
  const drop: DropEvent = {
    id: inventoryItem.uid,
    userName: user.name,
    avatar: user.avatar,
    item: prize,
    caseName: record.name,
    at,
  };
  pushFeed(drop);
  broadcast({ type: 'drop', drop });
  updateUser(user);

  return {
    item: inventoryItem,
    balance: user.balance,
    roll,
    nonce: user.nonce,
    clientSeed: user.clientSeed,
    serverSeedHash: user.serverSeedHash,
    freeCase: freeCasePayload(user),
  };
});

/**
 * Награда за семидневную серию кейса дня. Деньги идут через леджер, один раз
 * за окно серии; на паузе ответственной игры выплата не начисляется.
 */
app.post('/api/me/streak/claim', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (selfExcluded(user)) {
    counters.limitBlocks.selfExclusion += 1;
    return reply.status(403).send({
      error: 'Награда за серию на паузе: профиль временно приостановлен.',
      code: 'rg_paused',
      until: user.limits.selfExclusionUntil,
    });
  }
  if (limited(`streak:${user.id}`, 3, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const status = streakStatus(user);
  if (status.claimed) {
    return reply.status(409).send({ error: status.reason ?? 'Награда уже получена', code: 'already_claimed' });
  }
  if (STREAK_REWARD <= 0) {
    return reply.status(410).send({ error: 'Награда за серию временно выключена', code: 'streak_disabled' });
  }
  if (!status.ready) {
    return reply.status(409).send({
      error: status.reason ?? 'Серия ещё не собрана',
      code: 'streak_not_ready',
      daysLeft: status.daysToReward,
      streak: status.streak,
    });
  }
  const at = new Date().toISOString();
  applyBalance(user, STREAK_REWARD, 'bonus', `награда за ${STREAK_REWARD_DAYS} дней серии`);
  user.streakRewardAt = at;
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: `Серия ${STREAK_REWARD_DAYS} дней: +${STREAK_REWARD}`,
    value: STREAK_REWARD,
    at,
    detail: 'награда за кейс дня · без отыгрыша',
  });
  notify(user, {
    kind: 'bonus',
    title: `Награда за серию +${STREAK_REWARD} ₽`,
    body: `${STREAK_REWARD_DAYS} дней подряд · уже на балансе, без отыгрыша`,
  });
  addAudit({
    id: randomUUID(),
    at,
    actor: user.name,
    action: 'streak_reward',
    target: user.id.slice(0, 8),
    detail: `${STREAK_REWARD_DAYS} дней · ${STREAK_REWARD} ₽`,
  });
  updateUser(user);
  return {
    ok: true,
    reward: STREAK_REWARD,
    balance: user.balance,
    streakReward: streakStatus(user),
  };
});

function streakReport() {
  const everyone = allUsers();
  const now = Date.now();
  const from30 = now - 30 * 86_400_000;
  const claim = (user: User) =>
    user.ledger
      .filter((entry) => entry.kind === 'bonus' && /серии/i.test(entry.note ?? ''))
      .map((entry) => ({ at: entry.at, amount: entry.amount }));
  const allClaims = everyone.flatMap((user) => claim(user).map((entry) => ({ ...entry, userId: user.id })));
  const last30 = allClaims.filter((entry) => new Date(entry.at).getTime() >= from30);
  const cost30 = last30.reduce((sum, entry) => sum + entry.amount, 0);
  const window30 = moneyWindow(from30);
  const ggr30 = window30.stakes - window30.payout;
  const cohorts = new Map<string, { users: number; claims: number; cost: number }>();
  for (const user of everyone) {
    const created = new Date(user.createdAt ?? '').getTime();
    if (!Number.isFinite(created)) continue;
    const weekStart = new Date(Math.floor(created / (7 * 86_400_000)) * 7 * 86_400_000);
    const key = weekStart.toISOString().slice(0, 10);
    const bucket = cohorts.get(key) ?? { users: 0, claims: 0, cost: 0 };
    bucket.users += 1;
    for (const entry of claim(user)) {
      bucket.claims += 1;
      bucket.cost += entry.amount;
    }
    cohorts.set(key, bucket);
  }
  return {
    users: everyone.length,
    claimedUsers: new Set(allClaims.map((entry) => entry.userId)).size,
    claims: allClaims.length,
    totalCost: allClaims.reduce((sum, entry) => sum + entry.amount, 0),
    last30Claims: last30.length,
    last30Cost: cost30,
    shareOfGgr30: ggr30 > 0 ? Math.round((cost30 / ggr30) * 1000) / 10 : 0,
    ggr30: Math.round(ggr30),
    readyNow: everyone.filter((user) => streakStatus(user).ready).length,
    inProgress: everyone.filter((user) => !streakStatus(user).claimed && streakStatus(user).streak > 0 && streakStatus(user).streak < STREAK_REWARD_DAYS).length,
    cohorts: [...cohorts.entries()]
      .map(([week, value]) => ({ week, ...value }))
      .sort((a, b) => b.week.localeCompare(a.week))
      .slice(0, 8),
    reward: STREAK_REWARD,
    days: STREAK_REWARD_DAYS,
    alert: streakCostAlert(cost30, ggr30),
    generatedAt: new Date().toISOString(),
  };
}

app.get('/api/admin/streak/report', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return streakReport();
});

app.get('/api/admin/streak/report.csv', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const report = streakReport();
  const rows: unknown[][] = [
    ['метрика', 'значение'],
    ['пользователи', report.users],
    ['забрали награду', report.claimedUsers],
    ['всего наград', report.claims],
    ['всего ₽', report.totalCost],
    ['наград за 30 дней', report.last30Claims],
    ['₽ за 30 дней', report.last30Cost],
    ['доля GGR 30 дней, %', report.shareOfGgr30],
    ['готовы забрать', report.readyNow],
    ['в процессе', report.inProgress],
    ['награда', report.reward],
    ['дней в окне', report.days],
    [],
    ['когорта', 'игроков', 'наград', '₽'],
    ...report.cohorts.map((cohort) => [cohort.week, cohort.users, cohort.claims, cohort.cost]),
  ];
  const file = csvFile(rows, `bubs-streak-${new Date().toISOString().slice(0, 10)}.csv`);
  return reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="${file.filename}"`)
    .send(file.body);
});


const DRUM_COOLDOWN_MS = 24 * 3_600_000;
const COUPON_TTL_MS = 2 * 3_600_000;

function nextDrumAtOf(user: User): string {
  if (!user.lastDrumSpinAt) return new Date(0).toISOString();
  return new Date(new Date(user.lastDrumSpinAt).getTime() + DRUM_COOLDOWN_MS).toISOString();
}

app.get('/api/bonus', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const next = nextDailyAt(user);
  const nextDrum = nextDrumAtOf(user);
  const nowMs = Date.now();
  const validCoupon =
    user.activeDepositCoupon && new Date(user.activeDepositCoupon.expiresAt).getTime() > nowMs
      ? user.activeDepositCoupon
      : null;
  return {
    dailyAvailable: nowMs >= new Date(next).getTime(),
    nextDailyAt: next,
    dailyAmount: vipDailyAmount(economy().dailyBonus, user.depositedTotal, economy().vipBoost),
    promos: user.promos,
    vip: vipFor(user),
    drumAvailable: nowMs >= new Date(nextDrum).getTime(),
    nextDrumAt: nextDrum,
    activeDepositCoupon: validCoupon,
    drumSectors: BONUS_DRUM_SECTORS,
  };
});

app.post('/api/bonus/drum', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (limited(`drum:${user.id}`, 4, 15_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Подождите секунду.', code: 'rate_limited' });
  }
  const nextDrum = nextDrumAtOf(user);
  if (Date.now() < new Date(nextDrum).getTime()) {
    return reply.status(409).send({ error: 'Барабан бонусов уже прокручен сегодня', code: 'drum_cooldown' });
  }
  const valve = isTestAccountName(user.name)
    ? { bonusThrottleActive: false }
    : currentProfitValve();

  user.nonce += 1;
  const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, 'bonus:drum');
  const outcome = spinBonusDrum(hexToUnit(roll, 0), valve.bonusThrottleActive);
  const nowIso = new Date().toISOString();
  user.lastDrumSpinAt = nowIso;

  if (outcome.kind === 'balance_drop') {
    applyBalance(user, outcome.value, 'bonus', 'барабан бонусов');
    addHistory(user, {
      id: randomUUID(),
      kind: 'bonus',
      title: `Барабан бонусов: +${outcome.value}`,
      value: outcome.value,
      at: nowIso,
      detail: `сектор #${outcome.sectorIndex + 1}`,
    });
  } else {
    user.activeDepositCoupon = {
      percent: outcome.value,
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + COUPON_TTL_MS).toISOString(),
    };
    addHistory(user, {
      id: randomUUID(),
      kind: 'bonus',
      title: `Купон барабана +${outcome.value}% к пополнению`,
      value: 0,
      at: nowIso,
      detail: 'действует 2 часа на следующее пополнение',
    });
  }
  updateUser(user);
  return {
    ok: true,
    outcome,
    balance: user.balance,
    activeDepositCoupon: user.activeDepositCoupon ?? null,
    nextDrumAt: nextDrumAtOf(user),
    roll,
    nonce: user.nonce,
  };
});

function currentProfitValve() {
  const realWindow = moneyWindow(Date.now() - 86_400_000, Date.now(), { tests: false });
  return evaluateProfitValve({
    stakes24h: realWindow.stakes,
    bonuses24h: realWindow.bonuses,
    bonusBudgetCapPct: economy().bonusBudgetCapPct,
    baseDailyBonus: economy().dailyBonus,
  });
}

const AUTO_WITHDRAW_KEY = 'auto_withdraw_config';

/** Конфиг авто-диспетчера P2P-выводов: хранится в настройках, по умолчанию включён. */
function currentAutoWithdrawConfig(): AutoWithdrawConfig {
  return normalizeAutoWithdrawConfig(getSetting(AUTO_WITHDRAW_KEY));
}

/** P46-10: Динамический потолок maxAutoPriceRub от ликвидности пула. */
function liveAutoWithdrawConfig(): AutoWithdrawConfig {
  const base = currentAutoWithdrawConfig();
  if (!base.enabled) return base;
  const cashPool = currentHouseCashPool();
  const solvencyMarginPct =
    cashPool.realDepositsRub > 0
      ? cashPool.solvency.guaranteedOwnerCashFloorRub / cashPool.realDepositsRub
      : 0;
  const pending = allUsers().flatMap((u) => u.withdrawals ?? []).filter(
    (w) => w.status === 'pending' || w.status === 'hold',
  ).length;
  const dyn = dynamicAutoPriceCeiling(base, {
    solvencyMarginPct,
    pendingWithdrawals: pending,
    realDepositsRub: cashPool.realDepositsRub,
    netCashPoolRub: cashPool.netCashPoolRub,
  });
  return { ...base, maxAutoPriceRub: dyn.dynamicMaxAutoPriceRub };
}

function saveAutoWithdrawConfig(raw: unknown): AutoWithdrawConfig {
  const normalized = normalizeAutoWithdrawConfig(raw);
  saveSetting(AUTO_WITHDRAW_KEY, normalized);
  return normalized;
}

app.post('/api/bonus/daily', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  const next = nextDailyAt(user);
  if (Date.now() < new Date(next).getTime()) {
    return reply.status(409).send({ error: 'Бонус уже получен сегодня', code: 'already_claimed' });
  }
  const valve = isTestAccountName(user.name)
    ? { effectiveDailyBonus: economy().dailyBonus, bonusThrottleActive: false }
    : currentProfitValve();
  const amount = vipDailyAmount(valve.effectiveDailyBonus, user.depositedTotal, economy().vipBoost);
  if (amount <= 0) {
    return reply.status(409).send({ error: 'Ежедневный бонус сейчас выключен', code: 'bonus_disabled' });
  }
  applyBalance(user, amount, 'bonus', 'капля дня');
  user.dailyClaimedAt = new Date().toISOString();
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: 'Ежедневный бонус',
    value: amount,
    at: new Date().toISOString(),
    detail: vipTierFor(user.depositedTotal, economy().vipBoost).dailyMultiplier > 1
      ? `VIP ×${vipTierFor(user.depositedTotal, economy().vipBoost).dailyMultiplier}`
      : undefined,
  });
  updateUser(user);
  return { balance: user.balance, amount, nextDailyAt: nextDailyAt(user), vip: vipFor(user) };
});

app.get('/api/bonus/public-promos', async () => {
  const list = allPromos()
    .filter((p) => p.active && p.kind === 'deposit_percent' && (!p.expiresAt || new Date(p.expiresAt).getTime() > Date.now()) && p.uses < p.maxUses)
    .slice(0, 6)
    .map((p) => ({
      code: p.code,
      percent: p.percent ?? p.amount,
      minDeposit: p.minDeposit ?? 100,
      freeDrumSpin: Boolean(p.freeDrumSpin),
    }));
  return { promos: list };
});

app.post('/api/bonus/promo', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  if (limited(`promo:${user.id}`, 10, 60_000)) {
    return reply.status(429).send({ error: 'Слишком много попыток. Подождите минуту.', code: 'rate_limited' });
  }
  const { code } = (req.body ?? {}) as { code?: string };
  const clean = normalizePromoCode(String(code ?? ''));
  if (!promoCodeValid(clean)) {
    return reply.status(400).send({ error: 'Код — от 4 до 24 букв и цифр', code: 'bad_promo' });
  }
  const promo = promoByCode(clean);
  if (!promo) return reply.status(404).send({ error: 'Такого промокода нет', code: 'unknown_promo' });
  const check = checkPromo({ ...promo, code: clean, usedCodes: user.promos });
  if (!check.ok) {
    const map = {
      used: { status: 409, error: 'Этот промокод уже использован', code: 'promo_used' },
      exhausted: { status: 409, error: 'Лимит погашений исчерпан', code: 'promo_exhausted' },
      expired: { status: 410, error: 'Срок действия промокода истёк', code: 'promo_expired' },
      inactive: { status: 410, error: 'Промокод отключён', code: 'promo_inactive' },
      unknown: { status: 404, error: 'Такого промокода нет', code: 'unknown_promo' },
    } as const;
    const answer = map[check.reason];
    return reply.status(answer.status).send({ error: answer.error, code: answer.code });
  }

  // Коммерческий депозитный промокод (% к следующему пополнению + опционально спин Барабана Бонусов)
  if (promo.kind === 'deposit_percent') {
    const pct = Math.max(5, Math.min(50, Math.round(promo.percent ?? promo.amount)));
    promo.uses += 1;
    savePromo(promo);
    user.promos.push(clean);
    user.activeDepositCoupon = {
      percent: pct,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 4 * 3_600_000).toISOString(),
      label: `Промокод ${clean}: +${pct}% к пополнению`,
      code: clean,
    };
    if (promo.freeDrumSpin) {
      user.lastDrumSpinAt = null;
    }
    addHistory(user, {
      id: randomUUID(),
      kind: 'bonus',
      title: `Промокод ${clean}: буст +${pct}% к пополнению${promo.freeDrumSpin ? ' + спин Барабана' : ''}`,
      value: 0,
      at: new Date().toISOString(),
    });
    updateUser(user);
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: user.name,
      action: 'promo_redeemed',
      target: clean,
      detail: `купон +${pct}% к депозиту${promo.freeDrumSpin ? ' + спин барабана' : ''} · ${promo.uses}/${promo.maxUses}`,
    });
    return {
      balance: user.balance,
      kind: 'deposit_percent' as const,
      amount: 0,
      percent: pct,
      freeDrumSpin: Boolean(promo.freeDrumSpin),
      activeDepositCoupon: user.activeDepositCoupon,
      code: clean,
    };
  }

  if (promo.minDeposit && user.depositedTotal < promo.minDeposit) {
    return reply.status(400).send({
      error: `Для этого кода нужно пополнение от ${promo.minDeposit} ₽`,
      code: 'promo_min_deposit',
    });
  }

  const throttled = !isTestAccountName(user.name) && currentProfitValve().bonusThrottleActive;
  const awardAmount = throttled ? Math.max(1, Math.floor(promo.amount * 0.5)) : promo.amount;
  promo.uses += 1;
  savePromo(promo);
  user.promos.push(clean);
  applyBalance(user, awardAmount, 'bonus', `промокод ${clean}`);
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: `Промокод ${clean}`,
    value: awardAmount,
    at: new Date().toISOString(),
  });
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: user.name,
    action: 'promo_redeemed',
    target: clean,
    detail: `+${awardAmount} ₽ · ${promo.uses}/${promo.maxUses}`,
  });
  return { balance: user.balance, kind: 'balance' as const, amount: awardAmount, code: clean };
});

/* ─────────────────────────── профиль ─────────────────────────── */

app.post('/api/me/trade-url', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { tradeUrl } = (req.body ?? {}) as { tradeUrl?: string };
  const clean = (tradeUrl ?? '').trim();
  if (clean && !TRADE_URL_RE.test(clean)) {
    return reply.status(400).send({ error: 'Ссылка должна быть trade-ссылкой Steam', code: 'bad_trade_url' });
  }
  user.tradeUrl = clean;
  updateUser(user);
  return { tradeUrl: user.tradeUrl };
});

/* ─────────────────────────── честность ─────────────────────────── */

/**
 * Публичная статистика честности: сколько открытий, ставок и выданных предметов,
 * какой фактический возврат. Считается по тем же оценкам цен, что видит игрок.
 * Персональных данных нет — только агрегаты.
 */
app.get('/api/fair/stats', async (req, reply) => {
  const realUsers = allUsers().filter((user) => !isTestAccountName(user.name));
  const poolUsers = realUsers.length > 0 ? realUsers : allUsers();
  const opens = poolUsers.reduce((sum, user) => sum + user.stats.opened, 0);
  let caseWagered = 0;
  let caseWon = 0;
  for (const user of poolUsers) {
    for (const stat of Object.values(user.caseStats ?? {})) {
      if (!stat || stat.opens <= 0) continue;
      caseWagered += stat.spent;
      caseWon += stat.won;
    }
  }
  const wagered = caseWagered > 0 ? caseWagered : poolUsers.reduce((sum, user) => sum + user.stats.spent, 0);
  const won = caseWagered > 0 ? caseWon : poolUsers.reduce((sum, user) => sum + user.stats.won, 0);
  const inventoryValue = poolUsers.reduce(
    (sum, user) => sum + user.inventory.reduce((inner, entry) => inner + entry.item.price, 0),
    0,
  );
  const biggest = poolUsers.reduce((best, user) => Math.max(best, user.stats.best), 0);
  // Пожизненный и 30-дневный факт по каждому кейсу: публикуем от 10 открытий, чтобы не пугать шумом 1–2 роллов.
  const cutoff30d = Date.now() - 30 * 86_400_000;
  const byCase = new Map<string, { opens: number; spent: number; won: number }>();
  for (const user of poolUsers) {
    for (const [caseId, stat] of Object.entries(user.caseStats ?? {})) {
      if (!stat || stat.opens <= 0) continue;
      const lastAt = Date.parse(stat.lastAt);
      if (Number.isFinite(lastAt) && lastAt < cutoff30d) continue;
      const row = byCase.get(caseId) ?? { opens: 0, spent: 0, won: 0 };
      row.opens += stat.opens;
      row.spent += stat.spent;
      row.won += stat.won;
      byCase.set(caseId, row);
    }
  }
  const caseRtp30d = [...byCase.entries()]
    .map(([caseId, stat]) => {
      const record = rawCase(caseId);
      if (!record || stat.opens < 10 || stat.spent <= 0) return null;
      const effPrice = effectiveCasePrice(record);
      const publishedRtp = effPrice > 0 ? Math.round((record.ev / effPrice) * 1000) / 10 : 0;
      const realizedRtp = Math.round((stat.won / stat.spent) * 1000) / 10;
      return {
        id: caseId,
        name: record.name,
        opens: stat.opens,
        publishedRtp,
        realizedRtp,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .sort((a, b) => b.opens - a.opens)
    .slice(0, 12);

  return sendCached(req, reply, {
    generatedAt: new Date().toISOString(),
    opens,
    wagered,
    won,
    // Публичный RTP показываем только на выборке от 100 открытий: на десяти роллах он шумит и пугает.
    rtp: opens >= 100 && wagered > 0 ? Math.round((won / wagered) * 1000) / 10 : null,
    ticketSpace: TICKET_SPACE,
    caseRtp30d,
    users: poolUsers.length,
    players: poolUsers.filter((user) => user.stats.opened > 0).length,
    inventoryValue,
    biggest,
    prices: priceSource,
    economy: publicEconomy(economy()),
    // Факт по выдачам, а не обещание: медиана считается по завершённым заявкам.
    payout: (() => {
      const eta = payoutEtaNow();
      return {
        etaHours: eta.effectiveHours,
        source: eta.source,
        medianHours: eta.medianHours,
        sample: eta.sample,
        minValue: WITHDRAW_MIN,
      };
    })(),
  }, 60);
});

app.get('/api/fair', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  return {
    serverSeedHash: user.serverSeedHash,
    clientSeed: user.clientSeed,
    nonce: user.nonce,
    // Квитанции и раскрытые сиды дают самостоятельную проверку без переписки с поддержкой.
    receipts: (user.fairReceipts ?? []).slice(0, 20),
    seeds: (user.seedArchive ?? []).slice(0, 20),
  };
});

/** Прогресс по кейсам для профиля: только личные данные, без рейтинга и чужих сумм. */
app.get('/api/me/cases', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const rows = Object.entries(user.caseStats ?? {})
    .filter(([, stat]) => stat && stat.opens > 0)
    .map(([caseId, stat]) => ({
      caseId,
      name: rawCase(caseId)?.name ?? 'Кейс снят с витрины',
      opens: stat.opens,
      spent: stat.spent,
      won: stat.won,
      best: stat.best,
      lastAt: stat.lastAt,
      mastery: caseMastery(stat.opens),
    }))
    .sort((a, b) => b.opens - a.opens || b.lastAt.localeCompare(a.lastAt))
    .slice(0, 12);
  return { cases: rows };
});

app.post('/api/fair/client-seed', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { clientSeed } = (req.body ?? {}) as { clientSeed?: string };
  const clean = (clientSeed ?? '').trim();
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(clean)) {
    return reply.status(400).send({ error: '4–32 символа: латиница, цифры, _ и -', code: 'bad_seed' });
  }
  user.clientSeed = clean;
  user.nonce = 0;
  updateUser(user);
  return { clientSeed: user.clientSeed, nonce: user.nonce };
});

app.post('/api/fair/rotate', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const result = rotateSeed(user);
  return { ...result, clientSeed: user.clientSeed, nonce: user.nonce };
});

/* ─────────────────────────── топ дропов ─────────────────────────── */

const leaderboardCache = new Map<number, { at: number; payload: unknown }>();

function leaderboard(days: number) {
  const cached = leaderboardCache.get(days);
  if (cached && Date.now() - cached.at < 30_000) return cached.payload;
  const since = Date.now() - days * 86_400_000;
  const rows: {
    uid: string;
    userName: string;
    avatar: string;
    item: ReturnType<typeof canonicalItem>;
    caseId: string;
    caseName: string;
    at: string;
    value: number;
  }[] = [];
  const seenUids = new Set<string>();
  for (const user of allUsers()) {
    if (isTestAccountName(user.name)) continue;
    for (const entry of user.inventory) {
      const at = new Date(entry.obtainedAt).getTime();
      if (!Number.isFinite(at) || at < since) continue;
      seenUids.add(entry.uid);
      rows.push({
        uid: entry.uid,
        userName: user.name,
        avatar: user.avatar,
        item: entry.item,
        caseId: entry.caseId,
        caseName: entry.caseName,
        at: entry.obtainedAt,
        value: entry.item.price,
      });
    }
    for (const h of user.history ?? []) {
      if (!h.item || seenUids.has(h.id)) continue;
      if (h.kind !== 'open' && h.kind !== 'upgrade' && h.kind !== 'battle' && h.kind !== 'contract') continue;
      const at = new Date(h.at).getTime();
      if (!Number.isFinite(at) || at < since) continue;
      seenUids.add(h.id);
      rows.push({
        uid: h.id,
        userName: user.name,
        avatar: user.avatar,
        item: h.item,
        caseId: h.kind,
        caseName: h.title.replace(/^(Открытие|Апгрейд|Баттл|Контракт):\s*/i, '') || 'BUBS DROP',
        at: h.at,
        value: h.item.price,
      });
    }
  }
  rows.sort((a, b) => b.value - a.value || b.at.localeCompare(a.at));
  const payload = {
    days,
    drops: rows.length,
    value: rows.reduce((sum, row) => sum + row.value, 0),
    top: rows.slice(0, 24),
    updatedAt: new Date().toISOString(),
  };
  leaderboardCache.set(days, { at: Date.now(), payload });
  return payload;
}

app.get('/api/leaderboard', async (req) => {
  const query = req.query as { days?: string };
  const days = Math.max(1, Math.min(30, Math.round(Number(query.days) || 7)));
  return leaderboard(days);
});

/* ─────────────────────────── публичный дроп ─────────────────────────── */

app.get('/api/drops/:uid', async (req, reply) => {
  const { uid } = req.params as { uid: string };
  const found = inventoryItemByUid(uid);
  if (found) {
    return {
      drop: {
        id: found.item.uid,
        item: found.item.item,
        caseId: found.item.caseId,
        caseName: found.item.caseName,
        at: found.item.obtainedAt,
        userName: found.user.name,
        avatar: found.user.avatar,
      },
    };
  }
  for (const user of allUsers()) {
    const hist = (user.history ?? []).find((h) => h.id === uid && h.item);
    if (hist && hist.item) {
      return {
        drop: {
          id: hist.id,
          item: hist.item,
          caseId: hist.kind,
          caseName: hist.title,
          at: hist.at,
          userName: user.name,
          avatar: user.avatar,
        },
      };
    }
  }
  return reply.status(404).send({ error: 'Дроп не найден', code: 'not_found' });
});

/* ─────────────────────────── лента дропов ─────────────────────────── */

const clients = new Set<{ write: (chunk: string) => void }>();
/** Ограничения SSE: одно соединение — один браузерный таб, но их можно открыть много. */
const SSE_MAX_CLIENTS = Math.max(1, Number(process.env.SSE_MAX_CLIENTS ?? 5000));
const SSE_MAX_PER_IP = Math.max(1, Number(process.env.SSE_MAX_PER_IP ?? 12));
/** После мегабайта неотправленных данных клиент считается мёртвым и отключается. */
const SSE_MAX_BUFFERED = Math.max(64 * 1024, Number(process.env.SSE_MAX_BUFFERED ?? 1_048_576));
const sseByIp = new Map<string, number>();

/** Пишет SSE-кадр только локальным клиентам этого процесса. */
function writeLocal(payload: string) {
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

function broadcast(event: unknown) {
  const data = JSON.stringify(event);
  writeLocal(`data: ${data}\n\n`);
  // В Redis уходит конверт с origin: своё эхо не дублируем, чужие события — отдаём.
  void pubsub.publish(JSON.stringify({ origin: INSTANCE_ID, data }));
}

// События других реплик — в свои SSE-соединения.
pubsub.onMessage((raw) => {
  try {
    const envelope = JSON.parse(raw) as {
      origin?: string;
      data?: string;
      session?: { action?: string; token?: string; userId?: string };
    };
    if (envelope.origin === INSTANCE_ID) return;
    if (envelope.data) {
      writeLocal(`data: ${envelope.data}\n\n`);
      return;
    }
    if (envelope.session?.action === 'drop' && envelope.session.token) forgetSession(envelope.session.token);
    else if (envelope.session?.action === 'drop-user' && envelope.session.userId) {
      forgetUserSessions(envelope.session.userId);
    }
  } catch {
    // чужой формат в канале не должен ломать ленту
  }
});

/* ─────────────────────────── админка ─────────────────────────── */

const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? '';
const ADMIN_TOTP_SECRET = totpSecretFrom(process.env.ADMIN_TOTP_SECRET ?? '');
const ADMIN_COOKIE = 'bubs_admin';
const adminSessions = new Map<string, number>();

/** Сессии админки — тоже память: чистим просроченные и ограничиваем число. */
function pruneAdminSessions(now = Date.now()): void {
  for (const [token, expires] of adminSessions) {
    if (expires <= now) adminSessions.delete(token);
  }
  while (adminSessions.size > 200) {
    const oldest = adminSessions.keys().next().value;
    if (!oldest) break;
    adminSessions.delete(oldest);
  }
}
/** Счётчики входа в админку: успешные, ошибки и 429 — без персональных данных. */
const adminGateStats = { ok: 0, failed: 0, limited: 0 };

function adminSessionValid(req: { cookies?: Record<string, string | undefined> }): boolean {
  if (DEV_AUTO_LOGIN && currentUser(req as never)?.steamId === DEV_PREVIEW_STEAM_ID) {
    return true;
  }
  const token = req.cookies?.[ADMIN_COOKIE];
  if (!token) return false;
  if (adminSessions.size > 150) pruneAdminSessions();
  const expires = adminSessions.get(token);
  if (!expires) return false;
  if (expires < Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

function adminOk(req: { headers: Record<string, unknown> }): boolean {
  if (!ADMIN_TOKEN) return false;
  const provided = Buffer.from(String(req.headers['x-admin-token'] ?? ''));
  const expected = Buffer.from(ADMIN_TOKEN);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return false;
  if (ADMIN_TOTP_SECRET) {
    return verifyTotp(ADMIN_TOTP_SECRET, String(req.headers['x-admin-code'] ?? ''));
  }
  return true;
}

function adminGate(reply: { status: (code: number) => { send: (body: unknown) => unknown } }): boolean {
  if (!ADMIN_TOKEN) {
    reply.status(503).send({ error: 'Админка выключена: задайте ADMIN_TOKEN', code: 'admin_disabled' });
    return false;
  }
  return true;
}

function adminDenied(
  req: { headers: Record<string, unknown>; ip?: string; cookies?: Record<string, string | undefined> },
  reply: { status: (code: number) => { send: (body: unknown) => unknown } },
): boolean {
  if (!adminGate(reply)) return true;
  if (adminSessionValid(req)) {
    adminGateStats.ok += 1;
    return false;
  }
  // Успешный запрос не должен расходовать бюджет «неудачных попыток»: иначе
  // админка с десятком панелей блокирует сама себя. Лимитируем только ошибки,
  // а для успешных держим высокий потолок от случайного цикла в UI.
  if (adminOk(req)) {
    if (limited(`admin-ok:${req.ip ?? 'local'}`, 300, 60_000)) {
      adminGateStats.limited += 1;
      reply.status(429).send({ error: 'Слишком много запросов к админке. Подождите минуту.', code: 'rate_limited' });
      return true;
    }
    adminGateStats.ok += 1;
    return false;
  }
  if (limited(`admin-fail:${req.ip ?? 'local'}`, 20, 60_000)) {
    adminGateStats.limited += 1;
    reply.status(429).send({ error: 'Слишком много неудачных попыток входа в админку', code: 'rate_limited' });
    return true;
  }
  adminGateStats.failed += 1;
  const code = ADMIN_TOTP_SECRET && String(req.headers['x-admin-code'] ?? '') === '' ? 'admin_totp' : 'admin_denied';
  reply.status(401).send({
    error: code === 'admin_totp' ? 'Нужен код двухфакторной аутентификации' : 'Нет доступа',
    code,
  });
  return true;
}

app.post('/api/admin/session', async (req, reply) => {
  if (!adminGate(reply)) return;
  if (limited(`admin-login:${req.ip}`, 10, 300_000)) {
    return reply.status(429).send({ error: 'Слишком много попыток. Подождите пять минут.', code: 'rate_limited' });
  }
  const { token, code } = (req.body ?? {}) as { token?: string; code?: string };
  const provided = Buffer.from(String(token ?? ''));
  const expected = Buffer.from(ADMIN_TOKEN);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return reply.status(401).send({ error: 'Неверный токен', code: 'admin_denied' });
  }
  if (ADMIN_TOTP_SECRET && !verifyTotp(ADMIN_TOTP_SECRET, String(code ?? ''))) {
    return reply.status(401).send({ error: 'Неверный или просроченный код 2FA', code: 'admin_totp' });
  }
  pruneAdminSessions();
  const session = randomUUID().replace(/-/g, '');
  adminSessions.set(session, Date.now() + 8 * 3_600_000);
  reply.setCookie(ADMIN_COOKIE, session, {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: req.protocol === 'https',
    maxAge: 8 * 3600,
  });
  return { ok: true, totp: Boolean(ADMIN_TOTP_SECRET), expiresIn: 8 * 3600 };
});

function inventoryValueOf(user: User): number {
  return user.inventory.reduce((sum, entry) => sum + entry.item.price, 0);
}

/** Бонусы, которые реально были подарены. Dev-стартовый баланс — не подарок. */
function bonusReceivedOf(user: User): number {
  return user.ledger
    .filter((entry) => entry.kind === 'bonus' && entry.amount > 0 && entry.note !== 'стартовый баланс' && entry.note !== 'пополнение предпросмотра')
    .reduce((sum, entry) => sum + entry.amount, 0);
}

/** Пожизненный счётчик: старые профили без поля считаем по истории (лучшее, что есть). */
function playerStat(user: User, key: 'battles' | 'sales'): number {
  const stored = user.stats[key];
  if (typeof stored === 'number' && Number.isFinite(stored)) return stored;
  const historyKind = key === 'sales' ? 'sale' : 'battle';
  return user.history.filter((entry) => entry.kind === historyKind).length;
}

function bumpPlayerStat(user: User, key: 'battles' | 'sales', amount = 1) {
  user.stats[key] = playerStat(user, key) + Math.max(0, amount);
}

function accountAgeDays(user: User, now = Date.now()): number {
  const created = user.createdAt ? new Date(user.createdAt).getTime() : Number.NaN;
  if (!Number.isFinite(created)) return 0;
  return Math.max(0, Math.floor((now - created) / 86_400_000));
}

function sameIpCount(user: User, everyone: User[], index?: Map<string, number>): number {
  if (!user.regIp) return 0;
  if (index) return Math.max(0, (index.get(user.regIp) ?? 0) - 1);
  return everyone.filter(
    (entry) => entry.id !== user.id && (entry.regIp === user.regIp || entry.lastIp === user.regIp),
  ).length;
}

/**
 * Один проход по профилям вместо `everyone.filter` на каждого пользователя.
 * Раньше очередь риска и список игроков были O(n²) и на 10k профилей считались
 * бы секундами; теперь индекс IP строится за O(n).
 */
function sameIpIndex(everyone: User[]): Map<string, number> {
  const index = new Map<string, number>();
  for (const entry of everyone) {
    const ips = new Set<string>();
    if (entry.regIp) ips.add(entry.regIp);
    if (entry.lastIp) ips.add(entry.lastIp);
    for (const ip of ips) index.set(ip, (index.get(ip) ?? 0) + 1);
  }
  return index;
}

function regIpIndex(everyone: User[]): Map<string, number> {
  const index = new Map<string, number>();
  for (const entry of everyone) {
    if (entry.regIp) index.set(entry.regIp, (index.get(entry.regIp) ?? 0) + 1);
  }
  return index;
}

function pendingWithdrawalAmount(user: User): number {
  return user.withdrawals
    .filter(isActiveWithdrawal)
    .reduce((sum, request) => sum + withdrawalValue(request), 0);
}

function riskFactsOf(
  user: User,
  everyone: User[],
  now = Date.now(),
  ipIndex?: Map<string, number>,
): RiskFacts {
  const dayAgo = now - 24 * 3_600_000;
  return {
    ageDays: accountAgeDays(user, now),
    depositedTotal: user.depositedTotal,
    balance: user.balance,
    inventoryValue: inventoryValueOf(user),
    spent: user.stats.spent,
    bonusReceived: bonusReceivedOf(user),
    sameIp: sameIpCount(user, everyone, ipIndex),
    pendingWithdrawals: user.withdrawals.filter(
      (request) => request.status === 'pending' || request.status === 'sent',
    ).length,
    pendingWithdrawalAmount: pendingWithdrawalAmount(user),
    withdrawals24h: user.withdrawals.filter((request) => new Date(request.createdAt).getTime() > dayAgo).length,
    deposits24h: user.ledger.filter(
      (entry) => entry.kind === 'deposit' && new Date(entry.at).getTime() > dayAgo,
    ).length,
    kycStatus: user.kyc.status,
    blocked: user.blocked,
    selfExclusion: Boolean(user.limits.selfExclusionUntil),
  };
}

function userRisk(
  user: User,
  everyone: User[],
  now = Date.now(),
  ipIndex?: Map<string, number>,
): RiskView {
  return riskScore(riskFactsOf(user, everyone, now, ipIndex));
}

function adminView(user: User, everyone: User[] = allUsers(), ipIndex = sameIpIndex(everyone)) {
  const dayAgo = Date.now() - 24 * 3_600_000;
  const sameIp = sameIpCount(user, everyone, ipIndex);
  const risk = userRisk(user, everyone, Date.now(), ipIndex);
  const flags: string[] = [];
  if (sameIp >= 2) flags.push('мультиаккаунты');
  if (user.blocked) flags.push('заблокирован');
  if (user.limits.selfExclusionUntil) flags.push('пауза профиля');
  if (user.depositedTotal === 0 && user.balance >= 10_000) flags.push('баланс без депозита');
  if (user.withdrawals.some((request) => request.status === 'pending')) flags.push('вывод в очереди');
  if (user.kyc.status === 'pending') flags.push('заявка KYC');
  return {
    id: user.id,
    name: user.name,
    steamId: user.steamId,
    avatar: user.avatar,
    balance: user.balance,
    blocked: user.blocked,
    tradeUrl: user.tradeUrl,
    inventory: user.inventory.length,
    inventoryValue: inventoryValueOf(user),
    stats: user.stats,
    xp: user.xp,
    level: levelProgress(user.xp).level,
    rakeback: rakebackOf(user.rakeback, economy().rakebackPercent),
    promos: user.promos,
    sessions: userSessionsCount(user.id),
    nonce: user.nonce,
    depositedTotal: user.depositedTotal,
    vip: vipFor(user),
    withdrawals: user.withdrawals.filter((request) => request.status === 'pending' || request.status === 'sent').length,
    /** Скор риска 0–100, а не число апгрейдов: на него смотрит очередь вывода. */
    risk: risk.score,
    riskLevel: risk.level,
    riskReasons: risk.reasons,
    bonusReceived: bonusReceivedOf(user),
    pendingWithdrawalAmount: pendingWithdrawalAmount(user),
    lastIp: user.lastIp,
    sameIp,
    flags,
    kyc: user.kyc,
    deposits24h: user.ledger.filter((entry) => entry.kind === 'deposit' && new Date(entry.at).getTime() > dayAgo).length,
    withdrawals24h: user.withdrawals.filter((request) => new Date(request.createdAt).getTime() > dayAgo).length,
  };
}

/**
 * Пульт владельца: P&L по всему парку аккаунтов, а не только «GGR на экране».
 * sellback и бонусы вычитаются отдельно, обязательства считаются по балансу,
 * инвентарю и незавершённым выводам.
 */
type OwnerPnlQuery = { days?: string; tests?: string };

/** Один сборщик P&L для JSON и CSV: цифры не должны расходиться между экспортами. */
function ownerPnlReport(query: OwnerPnlQuery): OwnerPnlReport {
  const accounts: OwnerPnlAccount[] = allUsers().map((user) => {
    const ledgerBonus = user.ledger
      .filter((entry) => entry.kind === 'bonus' && entry.amount > 0 && entry.note !== 'стартовый баланс' && entry.note !== 'пополнение предпросмотра')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const saleHistory = user.history.filter((entry) => entry.kind === 'sale');
    const historySoldValue = saleHistory.reduce((sum, entry) => sum + (entry.item?.price ?? entry.value), 0);
    const historySoldPayout = saleHistory.reduce((sum, entry) => sum + entry.value, 0);
    const previewTopupSum = user.ledger
      .filter((entry) => entry.kind === 'bonus' && entry.amount > 0 && entry.note === 'пополнение предпросмотра')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const adjustedStatBonus = Math.max(0, (user.stats.bonusValue ?? 0) - previewTopupSum);
    return {
      id: user.id,
      name: user.name,
      balance: user.balance,
      inventoryValue: inventoryValueOf(user),
      depositedTotal: user.depositedTotal,
      withdrawnDone: user.withdrawals.filter((request) => request.status === 'done').reduce((sum, request) => sum + withdrawalValue(request), 0),
      withdrawnPending: pendingWithdrawalAmount(user),
      spent: user.stats.spent,
      won: user.stats.won,
      upgradeWon: user.stats.upgradeWon ?? 0,
      contractWon: user.stats.contractWon ?? 0,
      changerWon: user.stats.changerWon ?? 0,
      soldValue: Math.max(user.stats.soldValue ?? 0, historySoldValue),
      soldPayout: Math.max(user.stats.soldPayout ?? 0, historySoldPayout),
      bonusValue: Math.max(adjustedStatBonus, ledgerBonus),
      referralEarned: user.referralEarned ?? 0,
      freeCaseValue: (user.freeCaseLog ?? []).reduce((sum, claim) => sum + claim.value, 0),
      modes: user.stats.modes,
      ledger: user.ledger.map((entry) => ({ at: entry.at, kind: entry.kind, amount: entry.amount, note: entry.note })),
    };
  });
  const report = buildOwnerPnl(accounts, {
    targetRtp: economy().targetRtp,
    sellbackRate: economy().sellbackRate,
    days: Number(query.days) || 14,
    includeTest: query.tests === '1',
  });
  // Кумулятивная маржа может быть в норме, пока последние три дня тянут вниз.
  const streak = lowMarginStreak(
    recentTrackedDays(3).map((row) => ({
      date: row.key,
      turnover: row.day.stakes,
      net: row.day.stakes - row.day.payout - row.day.bonuses,
    })),
  );
  if (streak) {
    report.status.notes.unshift(`Тренд: ${streak.text}.`);
    if (report.status.level === 'ok') {
      report.status.level = 'watch';
      report.status.headline = 'Маржа ниже 5% три дня';
    }
  }
  return report;
}

app.get('/api/admin/pnl', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return ownerPnlReport((req.query ?? {}) as OwnerPnlQuery);
});

/** CSV отдаём JSON-ом: прокси предпросмотра режет нестандартные заголовки. */
app.get('/api/admin/pnl/export', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const query = (req.query ?? {}) as OwnerPnlQuery;
  const report = ownerPnlReport(query);
  return {
    filename: `bubs-pnl-${report.days}d-${query.tests === '1' ? 'test' : 'real'}.csv`,
    csv: `\ufeff${pnlCsv(report)}`,
    generatedAt: report.generatedAt,
  };
});

app.get('/api/admin/overview', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const q = (req.query ?? {}) as { tests?: string };
  const includeTests = q.tests === '1' || q.tests === 'true';
  const allAccounts = allUsers();
  const users = includeTests ? allAccounts : allAccounts.filter((user) => !isTestAccountName(user.name));
  const ipIndex = sameIpIndex(users);
  const regIp = regIpIndex(users);
  const spentTotal = users.reduce((sum, user) => sum + user.stats.spent, 0);
  const wonTotal = users.reduce((sum, user) => {
    const rawWon = Math.max(0, user.stats.won ?? 0);
    const upgWon = Math.min(rawWon, Math.max(0, user.stats.upgradeWon ?? 0));
    const exWon = Math.min(
      Math.max(0, rawWon - upgWon),
      Math.max(0, user.stats.contractWon ?? 0) + Math.max(0, user.stats.changerWon ?? 0),
    );
    return sum + Math.max(0, rawWon - upgWon - exWon);
  }, 0);
  const bonusCost = users.reduce(
    (sum, user) =>
      sum +
      user.ledger
        // «Стартовый баланс» — это dev-вход, а не маркетинговый расход: в P&L его не считаем.
        .filter((entry) => entry.kind === 'bonus' && entry.amount > 0 && entry.note !== 'стартовый баланс' && entry.note !== 'пополнение предпросмотра')
        .reduce((inner, entry) => inner + entry.amount, 0),
    0,
  );
  const realUserIds = new Set(users.map((u) => u.id));
  return {
    totals: {
      users: users.length,
      excludedSmokeUsers: allAccounts.length - users.length,
      blocked: users.filter((user) => user.blocked).length,
      sessions: sessionCount(),
      balance: users.reduce((sum, user) => sum + user.balance, 0),
      inventory: users.reduce(
        (sum, user) => sum + user.inventory.reduce((inner, entry) => inner + entry.item.price, 0),
        0,
      ),
      opened: users.reduce((sum, user) => sum + user.stats.opened, 0),
      upgrades: users.reduce((sum, user) => sum + user.stats.upgrades, 0),
      spent: spentTotal,
      won: wonTotal,
      deposits: users.reduce((sum, user) => sum + user.depositedTotal, 0),
      bonusCost,
      /** Чистая операционная выручка кассы (совпадает со строкой P&L по денежным играм). */
      netRevenue: spentTotal - wonTotal - bonusCost,
      funnel: {
        registered: users.length,
        deposited: users.filter((user) => user.depositedTotal > 0).length,
        played: users.filter((user) => user.stats.opened > 0 || user.stats.upgrades > 0).length,
        withdrew: users.filter((user) => user.withdrawals.length > 0).length,
      },
      pendingWithdrawals: users.reduce(
        (sum, user) => sum + user.withdrawals.filter((request) => request.status === 'pending' || request.status === 'sent').length,
        0,
      ),
      pendingDeposits: allDeposits().filter((deposit) => deposit.status === 'pending' && realUserIds.has(deposit.userId)).length,
      openTickets: allTickets().filter((ticket) => ticket.status !== 'closed' && realUserIds.has(ticket.userId)).length,
      kycThreshold: KYC_THRESHOLD,
      kycPending: users.filter((user) => user.kyc.status === 'pending').length,
      multiIp: [...regIp.values()].filter((count) => count >= 3).reduce((sum, count) => sum + count, 0),
      adminGate: { ...adminGateStats },
    },
    users: users
      .slice()
      .sort((a, b) => b.stats.spent - a.stats.spent)
      .slice(0, 24)
      .map((user) => adminView(user, users, ipIndex)),
    audit: auditSnapshot(20),
    feed: feedSnapshot(8),
  };
});

/* ─────────────────────────── подарки и риск ─────────────────────────── */

function giftReportFor(rawDays: unknown) {
  const days = Math.min(180, Math.max(1, Math.round(Number(rawDays)) || 30));
  const now = Date.now();
  const today = new Date(now);
  const todayStart = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const start = todayStart - (days - 1) * 86_400_000;
  const ledger: GiftLedgerRow[] = [];
  const freeCases: FreeCaseGiftRow[] = [];
  let turnover = 0;
  for (const user of allUsers()) {
    if (isTestAccountName(user.name)) continue;
    for (const entry of user.ledger) {
      const at = new Date(entry.at).getTime();
      if (!Number.isFinite(at) || at < start) continue;
      // Оборот — реальные ставки, а не продажи предметов: продажа возвращает
      // игроку деньги и не должна раздувать базу для доли подарков.
      if (entry.amount < 0 && (entry.kind === 'purchase' || entry.kind === 'game' || entry.kind === 'battle')) {
        turnover += Math.abs(entry.amount);
      }
      if (entry.kind !== 'bonus' || entry.amount <= 0) continue;
      ledger.push({
        userId: user.id,
        userName: user.name,
        at: entry.at,
        amount: entry.amount,
        note: entry.note ?? '',
        kind: entry.kind,
      });
    }
    for (const claim of user.freeCaseLog ?? []) {
      const at = new Date(claim.at).getTime();
      if (!Number.isFinite(at) || at < start) continue;
      freeCases.push({
        userId: user.id,
        userName: user.name,
        at: claim.at,
        value: claim.value,
      });
    }
  }
  return buildGiftReport({ ledger, freeCases, days, now, turnover });
}

/** Сколько отдали бонусами, кейсами дня и акциями — в одном срезе. */
app.get('/api/admin/gifts', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const query = (req.query ?? {}) as { days?: string };
  const report = giftReportFor(query.days);
  return { ...report, alert: giftShareAlert(report) };
});

app.get('/api/admin/export-gifts.csv', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const query = (req.query ?? {}) as { days?: string };
  const report = giftReportFor(query.days);
  reply.header('content-type', 'text/csv; charset=utf-8');
  reply.header('content-disposition', 'attachment; filename="bubs-gifts.csv"');
  return giftReportCsv(report);
});

function riskPayload() {
  const now = Date.now();
  const users = allUsers();
  const ipIndex = sameIpIndex(users);
  const rows = users.map((user) => {
    const risk = userRisk(user, users, now, ipIndex);
    return {
      id: user.id,
      name: user.name,
      avatar: user.avatar,
      score: risk.score,
      level: risk.level,
      reasons: risk.reasons,
      ageDays: accountAgeDays(user, now),
      depositedTotal: user.depositedTotal,
      balance: user.balance,
      inventoryValue: inventoryValueOf(user),
      bonusReceived: bonusReceivedOf(user),
      sameIp: sameIpCount(user, users, ipIndex),
      pendingWithdrawals: user.withdrawals.filter(
        (request) => request.status === 'pending' || request.status === 'sent',
      ).length,
      pendingWithdrawalAmount: pendingWithdrawalAmount(user),
      withdrawals24h: user.withdrawals.filter(
        (request) => new Date(request.createdAt).getTime() > now - 86_400_000,
      ).length,
      kyc: user.kyc.status,
      blocked: user.blocked,
      flags: [
        ...(user.blocked ? ['заблокирован'] : []),
        ...(user.limits.selfExclusionUntil ? ['пауза профиля'] : []),
      ],
    };
  });
  const levels = { low: 0, medium: 0, high: 0, critical: 0 };
  for (const row of rows) levels[row.level] += 1;
  const sorted = rows.sort(
    (a, b) =>
      b.score - a.score ||
      b.pendingWithdrawalAmount - a.pendingWithdrawalAmount ||
      b.balance - a.balance,
  );
  const queue = sorted
    .filter((row) => row.score >= 40 || row.pendingWithdrawals > 0)
    .slice(0, 40);
  // Средний скор — не очередь на блокировку, но владельцу полезно видеть,
  // кто приближается к порогу, если появится заявка на вывод.
  const watchlist = sorted
    .filter((row) => row.score >= 20 && row.score < 40 && row.pendingWithdrawals === 0)
    .slice(0, 8);
  return {
    generatedAt: new Date(now).toISOString(),
    thresholds: { medium: 20, high: 40, critical: 60 },
    levels,
    totals: {
      users: rows.length,
      flagged: rows.filter((row) => row.score >= 40).length,
      pendingWithdrawals: rows.reduce((sum, row) => sum + row.pendingWithdrawals, 0),
      pendingAmount: rows.reduce((sum, row) => sum + row.pendingWithdrawalAmount, 0),
      riskyPendingAmount: rows
        .filter((row) => row.score >= 40 && row.pendingWithdrawals > 0)
        .reduce((sum, row) => sum + row.pendingWithdrawalAmount, 0),
    },
    queue,
    watchlist,
  };
}

/** Очередь риска: подсказка, кого проверить перед выводом. Не авто-блокировка. */
app.get('/api/admin/risk', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return riskPayload();
});

/* ─────────────────────────── экономика в админке ─────────────────────────── */

/** Сводка для панели: настройки + фактический RTP каждого кейса после применения. */
function economyAdminPayload() {
  const cfg = economy();
  const cases = caseEconomy({ includeDrafts: true }).map((entry) => {
    const price = priceResolver(entry.id, entry.basePrice, entry.ev);
    return {
      id: entry.id,
      name: entry.name,
      basePrice: entry.basePrice,
      ev: Math.round(entry.ev * 100) / 100,
      price,
      rtp: Math.round((entry.ev / price) * 1000) / 10,
      margin: caseMargin(entry.ev, price),
      manual: Number.isFinite(cfg.casePriceOverrides[entry.id]),
    };
  });
  const avgRtp = cases.length ? cases.reduce((sum, entry) => sum + entry.rtp, 0) / cases.length : 0;
  return {
    config: cfg,
    defaults: DEFAULT_ECONOMY,
    cases,
    summary: {
      cases: cases.length,
      avgRtp: Math.round(avgRtp * 10) / 10,
      avgMargin: Math.round((100 - avgRtp) * 10) / 10,
      contractRtp: Math.round(((cfg.contractBandLow + cfg.contractBandHigh) / 2) * 1000) / 10,
      upgradeRtp: Math.round((1 - cfg.upgradeEdge) * 1000) / 10,
      minesRtp: Math.round((1 - cfg.minesEdge) * 1000) / 10,
      plinkoRtp: Math.round((1 - cfg.plinkoEdge) * 1000) / 10,
      diceRtp: Math.round((1 - cfg.diceEdge) * 1000) / 10,
      crashRtp: Math.round((1 - cfg.crashEdge) * 1000) / 10,
      wheelRtp: Math.round(wheelBaseRtp(wheelSegments(cfg.wheelEdge)) * 1000) / 10,
      vipBoost: cfg.vipBoost,
      manualPrices: cases.filter((entry) => entry.manual).length,
      // Сколько отдаём сверх ставок бонусами: рейкбек + дневной + средний уровень.
      giveaways: {
        rakebackPercent: cfg.rakebackPercent,
        dailyBonus: cfg.dailyBonus,
        welcomeBonus: cfg.welcomeBonus,
      },
    },
  };
}

app.get('/api/admin/economy', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return economyAdminPayload();
});

function buildTreasuryAdminPayload(customDepositsRub?: number, customDiscount?: number) {
  const eco = economy();
  const pool = currentHouseCashPool();
  const housePool = liveHousePoolSnapshot(eco.targetRtp);
  const realUsers = allUsers().filter(
    (u) => !isTestAccountName(u.name) && !isAutomatedSmokeAccountName(u.name),
  );
  // Сумма депозитов по живым профилям — отдельная от кассы, чтобы сверять
  // `accountingSynced` в LMSR-телеметрии (касса против P&L).
  const pnlDepositsRub = realUsers.reduce((sum, u) => sum + Math.max(0, Math.round(u.depositedTotal ?? 0)), 0);
  const weekWin = moneyWindow(Date.now() - 7 * 86_400_000, Date.now(), { tests: false });
  const autoRtp = evaluateAutoRtpController({
    enabled: true,
    targetRtp: eco.targetRtp,
    realTurnover: weekWin.stakes,
    realCashPaidPrizes: weekWin.payout,
    bonusSpend: weekWin.bonuses,
  });
  const modeRange = trackedModesRange(Date.now() - 7 * 86_400_000, Date.now());
  const lmsrTelemetry: BoundedPoolTelemetryReport = evaluateBoundedPoolTelemetry({
    targetRtp: eco.targetRtp,
    effectiveLiveRtp: autoRtp.effectiveRtp ?? eco.targetRtp,
    realDepositsRub: pool.realDepositsRub,
    pnlDepositsRub,
    lockedOwnerReserveRub: housePool.lockedOwnerVaultRub,
    availablePrizePoolRub: housePool.availablePrizePoolRub,
    wholesaleArbitrageSavedRub:
      pool.estimatedWholesaleCostRub > 0
        ? Math.max(0, pool.completedWithdrawCatalogRub - pool.estimatedWholesaleCostRub)
        : 0,
    modes: PLAY_MODES.map((mode) => {
      const row = modeRange[mode];
      return { mode, stake: row?.stake ?? 0, payout: row?.payout ?? 0 };
    }),
  });
  const autoWithdraw = {
    config: currentAutoWithdrawConfig(),
    pendingCount: realUsers.reduce(
      (sum, u) => sum + (u.withdrawals ?? []).filter((w) => w.status === 'pending').length,
      0,
    ),
    sentCount: realUsers.reduce(
      (sum, u) => sum + (u.withdrawals ?? []).filter((w) => w.status === 'sent').length,
      0,
    ),
    holdCount: pool.shieldHeldCount,
  };
  const liveConfig = liveAutoWithdrawConfig();
  const dynamicCeiling = dynamicAutoPriceCeiling(currentAutoWithdrawConfig(), {
    solvencyMarginPct:
      pool.realDepositsRub > 0
        ? pool.solvency.guaranteedOwnerCashFloorRub / pool.realDepositsRub
        : 0,
    pendingWithdrawals: autoWithdraw.pendingCount + autoWithdraw.holdCount,
    realDepositsRub: pool.realDepositsRub,
    netCashPoolRub: pool.netCashPoolRub,
  });
  const depositsBase = customDepositsRub ?? 500_000;
  const discount = customDiscount ?? 0.22;
  const simulation = simulateOwnerCashflow({
    monthlyDepositsRub: depositsBase,
    targetRtp: eco.targetRtp,
    sellbackRate: eco.sellbackRate,
    marketWholesaleDiscount: discount,
    bonusBudgetCapPct: eco.bonusBudgetCapPct,
  });
  const activePreset = (Object.values(YIELD_PRESETS).find(
    (p) =>
      Math.abs((p.patch.targetRtp ?? 0) - eco.targetRtp) < 0.004 &&
      Math.abs((p.patch.sellbackRate ?? 0) - eco.sellbackRate) < 0.006,
  )?.id ?? null) as YieldPresetId | null;

  const procurementSample: SkinProcurementRoute[] = searchTargets({ min: 80, max: 120_000, limit: 6 }).items.map((item) =>
    quoteSkinProcurementRoute(item),
  );

  return {
    pool,
    solvency: pool.solvency,
    housePool,
    procurementSample,
    activePreset,
    presets: Object.values(YIELD_PRESETS).map((preset) => ({
      id: preset.id,
      title: preset.title,
      subtitle: preset.subtitle,
      targetRtp: preset.patch.targetRtp,
      sellbackRate: preset.patch.sellbackRate,
      changerEdge: preset.patch.changerEdge,
      projectedPer500k: simulateOwnerCashflow({
        monthlyDepositsRub: 500_000,
        targetRtp: preset.patch.targetRtp ?? eco.targetRtp,
        sellbackRate: preset.patch.sellbackRate ?? eco.sellbackRate,
        marketWholesaleDiscount: discount,
        bonusBudgetCapPct: preset.patch.bonusBudgetCapPct ?? eco.bonusBudgetCapPct,
      }),
    })),
    simulation,
    autoRtp: (() => {
      const realWin = moneyWindow(Date.now() - 7 * 86_400_000, Date.now(), { tests: false });
      return evaluateAutoRtpController({
        enabled: true,
        targetRtp: eco.targetRtp,
        realTurnover: realWin.stakes,
        realCashPaidPrizes: realWin.payout,
        bonusSpend: realWin.bonuses,
      });
    })(),
    lmsrTelemetry,
    autoWithdraw,
    dynamicCeiling: {
      baseMaxAutoPriceRub: dynamicCeiling.baseMaxAutoPriceRub,
      dynamicMaxAutoPriceRub: dynamicCeiling.dynamicMaxAutoPriceRub,
      multiplier: dynamicCeiling.multiplier,
      reason: dynamicCeiling.reason,
      liveMaxAutoPriceRub: liveConfig.maxAutoPriceRub,
    },
    economy: eco,
    profitValve: currentProfitValve(),
  };
}

app.post('/api/admin/cleanup-smoke', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const result = purgeAutomatedSmokeData(
    isAutomatedSmokeAccountName,
    [DEV_PREVIEW_NAME, 'bubs_preview'],
    DEV_PREVIEW_STEAM_ID,
  );
  // После зачистки клонов приводим профиль предпросмотра владельца к константам
  // и пересобираем дневную книгу из живых профилей — касса и леджер сходятся.
  const previewSync = reconcilePreviewOwnerAccount();
  rebuildMoneyDaysFromUsers(
    allUsers().filter((u) => !isTestAccountName(u.name) && !isAutomatedSmokeAccountName(u.name)),
  );
  // Сбрасываем грязные хвосты сверки леджера от удалённых смоук-ботов и фиксируем свежий чистый прогон
  saveSetting(LEDGER_RUNS_KEY, []);
  const freshLedger = await reconcileLedger();
  recordLedgerRun(freshLedger, 'manual', Date.now());
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'smoke_purged',
    detail: `удалено ботов: ${result.removedUsers}, тикетов: ${result.removedTickets}, промо: ${result.removedPromos}, дропов ленты: ${result.removedFeedDrops}, баттлов: ${result.removedBattles}${previewSync.found && previewSync.corrected ? ` · предпросмотр сверен: ${previewSync.balanceRub} ₽ / ${previewSync.depositsRub} ₽` : ''}`,
  });
  return { ok: true, ...result, previewSync };
});

/** Конфиг авто-диспетчера P2P-выводов: чтение и обновление в один клик. */
app.get('/api/admin/auto-withdraw', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return { config: currentAutoWithdrawConfig() };
});

app.post('/api/admin/auto-withdraw', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const config = saveAutoWithdrawConfig(req.body);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'auto_withdraw_config',
    detail: `авто-выдача ${config.enabled ? 'вкл' : 'выкл'} · лимит ${config.maxAutoPriceRub} ₽ · риск ≤ ${config.maxRiskScore} · дисконт ≥ ${config.minWholesaleDiscountPct}%`,
  });
  return { ok: true, config };
});

/** Live RTP-телеметрия ограниченного пула по 5 режимам (LMSR-потолок дисперсии). */
app.get('/api/admin/rtp-telemetry', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return buildTreasuryAdminPayload().lmsrTelemetry;
});

app.get('/api/drop-sprint', async (req) => {
  const me = currentUser(req);
  const now = Date.now();
  const slotEndMs = Math.ceil(now / 86_400_000) * 86_400_000;
  const housePool = liveHousePoolSnapshot(economy().targetRtp);
  // Призовой фонд строго ограничен 1.5% от несгораемого сейфа владельца (коммерчески безрисково!)
  const dynamicPool = Math.min(25_000, Math.max(1_500, Math.round(housePool.lockedOwnerVaultRub * 0.015) || 1_500));
  const shares = [0.45, 0.25, 0.15, 0.1, 0.05];

  const contenders = allUsers()
    .filter((u) => !isTestAccountName(u.name) && (u.stats.opened > 0 || u.stats.upgrades > 0 || u.stats.spent > 0))
    .map((u) => {
      const points = Math.round(u.stats.spent / 10) + u.stats.opened * 12 + u.stats.upgrades * 18;
      return {
        id: u.id,
        name: u.name,
        avatar: u.avatar,
        opened: u.stats.opened,
        upgrades: u.stats.upgrades,
        bestDrop: u.stats.best,
        points,
      };
    })
    .filter((row) => row.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 10)
    .map((row, idx) => ({
      rank: idx + 1,
      ...row,
      reward: idx < shares.length ? Math.round(dynamicPool * (shares[idx] ?? 0)) : 0,
    }));

  const myPoints = me ? Math.round(me.stats.spent / 10) + me.stats.opened * 12 + me.stats.upgrades * 18 : 0;

  return {
    title: 'Дроп-Спринт 24ч · Охота за Скинами',
    endsAt: new Date(slotEndMs).toISOString(),
    secondsLeft: Math.max(1, Math.round((slotEndMs - now) / 1000)),
    prizePool: dynamicPool,
    formulaNote: '+10 очков за каждые 100 оборота · +12 за кейс · +18 за апгрейд',
    leaders: contenders,
    me: me ? { name: me.name, points: myPoints } : null,
  };
});

/** P46-05: Турнир выходного дня «★ Knife Weekend Sprint» */
app.get('/api/weekend-sprint', async (req) => {
  const me = currentUser(req);
  const now = new Date();
  const window = weekendSprintWindow(now);
  const housePool = liveHousePoolSnapshot(economy().targetRtp);
  const pool = sprintPrizePool(housePool.lockedOwnerVaultRub, DEFAULT_WEEKEND_SPRINT);
  const rewards = splitSprintPrize(pool, DEFAULT_WEEKEND_SPRINT.prizeShares);

  const contenders = allUsers()
    .filter((u) => !isTestAccountName(u.name) && !isAutomatedSmokeAccountName(u.name))
    .map((u) => {
      const calc = calculateSprintPoints(u.history ?? [], window.startsAt, window.endsAt, now);
      return {
        userId: u.id,
        name: u.name,
        avatar: u.avatar,
        points: calc.points,
        bestDropName: calc.bestDropName,
        bestDropPrice: calc.bestDropPrice,
        bestDropRarity: calc.bestDropRarity,
        knifeCount: calc.knifeCount,
      };
    })
    .filter((row) => row.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 10)
    .map((row, idx) => ({
      rank: idx + 1,
      ...row,
      reward: idx < rewards.length ? rewards[idx]! : 0,
    }));

  const myPoints = me
    ? calculateSprintPoints(me.history ?? [], window.startsAt, window.endsAt, now).points
    : 0;
  const myRank = me ? contenders.findIndex((c) => c.userId === me.id) : -1;

  return {
    title: '★ Knife Weekend Sprint',
    active: window.active,
    startsAt: window.startsAt.toISOString(),
    endsAt: window.endsAt.toISOString(),
    secondsLeft: Math.max(1, Math.round((window.endsAt.getTime() - now.getTime()) / 1000)),
    prizePool: pool,
    formulaNote: 'Очки = цена дропа × множитель редкости (Covert ×2, ножи ★ ×3) · только открытия пят–воскр',
    contenders,
    myPoints,
    myRank: myRank >= 0 ? myRank + 1 : null,
  };
});

/** P46-06: Персональная OG-карточка выбитого ножа/перчаток (SVG 1200×630) */
app.get('/api/og/drop/:uid', async (req, reply) => {
  const uid = (req.params as { uid?: string })?.uid;
  if (!uid) return reply.status(404).send({ error: 'Не найдено', code: 'not_found' });
  // Ищем предмет в истории всех пользователей — uid уникален,
  // фильтр тестовых аккаунтов не нужен: карточка показывается по факту дропа.
  for (const user of allUsers()) {
    for (const entry of user.history ?? []) {
      if (entry.kind !== 'open' || !entry.item) continue;
      if (entry.id !== uid) continue;
      const item = entry.item;
      if (!isOgCardEligible(item)) {
        return reply.status(404).send({ error: 'Дроп не подходит для карточки', code: 'not_eligible' });
      }
      const data = buildKnifeOgCardData(
        item,
        entry.title ?? 'Кейс',
        user.name,
        RARITY_COLOR[item.rarity] ?? '#eb4b4b',
        entry.at,
      );
      const svg = renderKnifeOgCard(data);
      reply.header('content-type', 'image/svg+xml; charset=utf-8');
      reply.header('cache-control', 'public, max-age=86400');
      return reply.send(svg);
    }
  }
  return reply.status(404).send({ error: 'Дроп не найден', code: 'not_found' });
});

app.get('/api/admin/treasury', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const q = req.query as { deposits?: string; discount?: string };
  const deposits = q.deposits ? Number(q.deposits) : undefined;
  const discount = q.discount ? Number(q.discount) : undefined;
  return buildTreasuryAdminPayload(deposits, discount);
});

app.get('/api/admin/solvency', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const pool = currentHouseCashPool();
  const housePool = liveHousePoolSnapshot(economy().targetRtp);
  return {
    solvency: pool.solvency,
    housePool,
    procurementSample: searchTargets({ min: 100, max: 120_000, limit: 8 }).items.map((item) => quoteSkinProcurementRoute(item)),
  };
});

app.post('/api/admin/treasury/monte-carlo', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { spins?: number };
  const eco = economy();
  const summaries = listCases(priceResolver);
  const mcCases = summaries
    .map((summary) => {
      const rec = rawCase(summary.id);
      if (!rec) return null;
      return {
        id: summary.id,
        name: summary.name,
        price: effectiveCasePrice(rec),
        items: rec.contents.map((entry) => ({
          price: entry.price,
          weight: Math.max(1, Math.round(entry.chance * 100_000)),
          rarity: entry.tier,
          name: entry.skin.name,
        })),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  const audit = runMonteCarloTreasuryAudit(mcCases, {
    spins: body.spins ?? 10_000,
    sellbackRate: eco.sellbackRate,
    changerEdge: eco.changerEdge,
    bonusCapPct: eco.bonusBudgetCapPct,
    seed: Date.now() & 0x7fffffff,
  });

  // 5 показательных скинов из каталога с живой оптовой оценкой закупа трейд-бота:
  const sampleItems = summaries
    .slice(0, 5)
    .map((s) => s.topItem)
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .map((top) => ({
      name: top.name,
      quote: estimateWholesaleSkinQuote({
        name: top.name,
        price: top.price,
        rarity: 'Extraordinary',
      }),
    }));

  return { ok: true, audit, sampleItems };
});

app.post('/api/admin/treasury/simulate-cohort', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as {
    players?: number;
    avgDepositRub?: number;
    promoDepositBonusPct?: number;
  };
  const cohort = simulateMultiModeCohort({
    players: body.players ?? 100,
    avgDepositRub: body.avgDepositRub,
    promoDepositBonusPct: body.promoDepositBonusPct,
    economy: economy(),
    seed: Date.now() & 0x7fffffff,
  });
  return { ok: true, cohort };
});

/* ─────────────── P38: Сезонный Event Pass «Операция АРЕНА» и Цель-Мечта ─────────────── */

app.get('/api/event-pass', async (req) => {
  const viewer = currentUser(req);
  if (!viewer) {
    return evaluateEventPass({ spent: 0, depositedTotal: 0, claimedLevels: [] });
  }
  return evaluateEventPass({
    spent: viewer.stats.spent,
    depositedTotal: viewer.depositedTotal,
    claimedLevels: viewer.eventClaimedLevels ?? [],
  });
});

app.post('/api/event-pass/claim', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (!requireAdult(user, reply)) return;
  const body = (req.body ?? {}) as { level?: number };
  const level = Math.round(Number(body.level));
  const state = evaluateEventPass({
    spent: user.stats.spent,
    depositedTotal: user.depositedTotal,
    claimedLevels: user.eventClaimedLevels ?? [],
  });
  const tier = state.tiers.find((t) => t.level === level);
  if (!tier) {
    return reply.status(404).send({ error: 'Ступень операции не найдена', code: 'not_found' });
  }
  if (tier.claimed) {
    return reply.status(409).send({ error: 'Награда ступени уже получена', code: 'already_claimed' });
  }
  if (tier.lockReason === 'need_wager') {
    return reply.status(400).send({ error: 'Недостаточно очков оборота для этой ступени', code: 'locked_wager' });
  }
  if (tier.lockReason === 'need_deposit') {
    return reply.status(403).send({ error: 'Эта ступень открывается после первого пополнения', code: 'locked_deposit' });
  }

  const claimedLevels = [...new Set([...(user.eventClaimedLevels ?? []), tier.level])];
  user.eventClaimedLevels = claimedLevels;
  const nowIso = new Date().toISOString();

  if (tier.rewardKind === 'drops') {
    const throttled = !isTestAccountName(user.name) && currentProfitValve().bonusThrottleActive;
    const rewardDrops = throttled ? Math.max(5, Math.floor(tier.rewardValue * 0.5)) : tier.rewardValue;
    applyBalance(user, rewardDrops, 'bonus', `операция арена · ступень ${tier.level}`);
    addHistory(user, {
      id: randomUUID(),
      kind: 'bonus',
      title: `Операция АРЕНА #${tier.level}: +${rewardDrops}`,
      value: rewardDrops,
      at: nowIso,
      detail: tier.title,
    });
  } else {
    user.activeDepositCoupon = {
      percent: tier.rewardValue,
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + COUPON_TTL_MS).toISOString(),
    };
    addHistory(user, {
      id: randomUUID(),
      kind: 'bonus',
      title: `Операция АРЕНА #${tier.level}: купон +${tier.rewardValue}%`,
      value: 0,
      at: nowIso,
      detail: 'действует 2 часа на следующее пополнение',
    });
  }
  updateUser(user);

  return {
    ok: true,
    balance: user.balance,
    activeDepositCoupon: user.activeDepositCoupon ?? null,
    pass: evaluateEventPass({
      spent: user.stats.spent,
      depositedTotal: user.depositedTotal,
      claimedLevels: user.eventClaimedLevels ?? [],
    }),
  };
});

app.post('/api/me/goal', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const body = (req.body ?? {}) as { itemId?: string | null };
  if (!body.itemId) {
    user.goalItemId = null;
    updateUser(user);
    return { ok: true, goalItem: null };
  }
  const item = findTarget(String(body.itemId));
  if (!item) {
    return reply.status(404).send({ error: 'Скин не найден в каталоге', code: 'not_found' });
  }
  user.goalItemId = item.id;
  updateUser(user);
  return { ok: true, goalItem: item };
});

app.post('/api/admin/treasury/preset', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { presetId?: string };
  const presetId = String(body.presetId ?? '') as YieldPresetId;
  const preset = YIELD_PRESETS[presetId];
  if (!preset) {
    return reply.status(400).send({ error: 'Неизвестный пресет доходности', code: 'bad_preset' });
  }
  const merged = {
    ...economy(),
    ...preset.patch,
    updatedAt: new Date().toISOString(),
    updatedBy: `preset:${preset.id}`,
  };
  const normalized = normalizeEconomyConfig(merged);
  counters.economyUpdates += 1;
  economyConfig = normalized.config;
  saveSetting('economy', economyConfig);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'treasury_preset_applied',
    target: preset.id,
    detail: `${preset.title} · RTP ${Math.round(economyConfig.targetRtp * 100)}% · выкуп ${Math.round(economyConfig.sellbackRate * 100)}%`,
  });
  return { ok: true, ...buildTreasuryAdminPayload() };
});

/**
 * Меняет экономику на живом сервере. Всё валидируется: испорченное значение
 * не должно превратить RTP в 300 % или цену кейса в ноль.
 */
/**
 * Деньги не прощают опечаток: вместо тихого clamp отклоняем конфиг, где число
 * вне допустимого коридора (например, targetRtp = 90 вместо 0,90).
 */
const ECONOMY_RANGES: Record<string, [number, number]> = {
  targetRtp: [0.8, MAX_CASE_RTP],
  sellbackRate: [0.5, 1],
  upgradeEdge: [0, 0.3],
  minesEdge: [0, 0.3],
  plinkoEdge: [0, 0.3],
  diceEdge: [0, 0.3],
  crashEdge: [0, 0.3],
  wheelEdge: [0, 0.3],
  contractBandLow: [0.5, 0.95],
  contractBandHigh: [1, 1.4],
  dailyBonus: [0, 5000],
  welcomeBonus: [0, 20000],
  depositBonusPercent: [0, 100],
  depositBonusMax: [0, 200000],
  rakebackPercent: [0, 5],
  levelReward: [0, 2000],
  vipBoost: [0, 2],
  referralPercent: [0, 20],
  referralL2Percent: [0, 10],
};

function validateEconomyInput(input: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const [key, [min, max]] of Object.entries(ECONOMY_RANGES)) {
    if (!(key in input) || input[key] === undefined || input[key] === null || input[key] === '') continue;
    const value = Number(input[key]);
    if (!Number.isFinite(value)) {
      problems.push(`${key}: нужно число`);
      continue;
    }
    if (value < min || value > max) problems.push(`${key}: допустимо ${min}–${max}, получено ${value}`);
  }
  const low = Number(input.contractBandLow ?? economy().contractBandLow);
  const high = Number(input.contractBandHigh ?? economy().contractBandHigh);
  if (Number.isFinite(low) && Number.isFinite(high) && high < low + 0.05) {
    problems.push('contractBandHigh: верх вилки должен быть минимум на 5 п.п. выше низа');
  }
  return problems;
}

app.put('/api/admin/economy', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { config?: unknown };
  const incoming = body.config && typeof body.config === 'object' ? body.config : body;
  const patch = incoming as Record<string, unknown>;
  const problems = validateEconomyInput(patch);
  if (problems.length) {
    return reply.status(400).send({
      error: `Настройки не сохранены: ${problems.join('; ')}`,
      code: 'economy_invalid',
      warnings: problems,
    });
  }
  const merged = { ...economy(), ...patch, updatedAt: new Date().toISOString(), updatedBy: 'admin' };
  const normalized = normalizeEconomyConfig(merged);
  if (normalized.warnings.length) {
    return reply.status(400).send({
      error: `Настройки не сохранены: ${normalized.warnings.join('; ')}`,
      code: 'economy_invalid',
      warnings: normalized.warnings,
    });
  }
  const before = economy();
  counters.economyUpdates += 1;
  economyConfig = normalized.config;
  saveSetting('economy', economyConfig);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'economy_updated',
    detail: `режим ${before.casePriceMode}→${economyConfig.casePriceMode}, RTP ${before.targetRtp}→${economyConfig.targetRtp}, продажа ${before.sellbackRate}→${economyConfig.sellbackRate}`,
  });
  return { ok: true, warnings: normalized.warnings, ...economyAdminPayload() };
});

app.post('/api/admin/economy/reset', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const normalized = normalizeEconomyConfig({ ...DEFAULT_ECONOMY, updatedAt: new Date().toISOString(), updatedBy: 'admin' });
  economyConfig = normalized.config;
  saveSetting('economy', economyConfig);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'economy_reset',
    detail: 'настройки экономики сброшены к значениям по умолчанию',
  });
  return { ok: true, ...economyAdminPayload() };
});

/* ─────────────────────── RTP-контроль кейсов ─────────────────────── */

/** Фактический RTP каждого кейса при текущей цене, а не только в конфиге. */
function caseHealthPayload() {
  const targetRtp = economy().targetRtp;
  const rows = caseEconomy({ includeDrafts: true })
    .map((entry) => {
      const override = economy().casePriceOverrides[entry.id] ?? null;
      const price = priceResolver(entry.id, entry.basePrice, entry.ev);
      const health = evaluateCase(
        {
          id: entry.id,
          name: entry.name,
          price,
          ev: entry.ev,
          basePrice: entry.basePrice,
          override,
        },
        targetRtp,
      );
      return {
        ...health,
        items: entry.items,
        topPrice: entry.topPrice,
        custom: entry.custom,
        published: entry.published,
        source: override ? 'manual' : economy().casePriceMode === 'target-rtp' ? 'target' : 'catalog',
      };
    })
    .sort((a, b) => {
      const rank = { invalid: 0, high: 1, low: 2, ok: 3 } as const;
      return rank[a.status] - rank[b.status] || Math.abs(b.deltaPp) - Math.abs(a.deltaPp);
    });
  return {
    targetRtp: Math.round(targetRtp * 1000) / 10,
    tolerancePp: Math.round(CASE_RTP_TOLERANCE * 1000) / 10,
    mode: economy().casePriceMode,
    priceSource,
    overrides: Object.keys(economy().casePriceOverrides).length,
    summary: summariseCases(rows, targetRtp),
    cases: rows,
  };
}

app.get('/api/admin/cases/health', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return caseHealthPayload();
});

type CaseFitResult =
  | { ok: true; name: string; fitted: number; action: 'custom' | 'manual' | 'dynamic' }
  | { ok: false; reason: 'not_found' | 'no_ev'; name?: string };

/**
 * Одна операция «приведи кейс к цели»: её используют и точечная кнопка, и
 * массовое выравнивание. Цена всегда пересчитывается от EV, а не хранится
 * отдельным «красивым» числом.
 */
function fitCaseToTarget(id: string): CaseFitResult {
  const found = caseEconomy({ includeDrafts: true }).find((entry) => entry.id === id);
  if (!found) return { ok: false, reason: 'not_found' };
  const targetRtp = economy().targetRtp;
  const fitted = fitCasePrice(found.ev, targetRtp);
  if (!(fitted > 0)) return { ok: false, reason: 'no_ev', name: found.name };

  if (found.custom) {
    const specs = customCasesSetting();
    saveSetting(
      CUSTOM_CASES_KEY,
      specs.map((entry) => (entry.id === id ? { ...entry, price: fitted, updatedAt: new Date().toISOString() } : entry)),
    );
    reloadCustomCases();
    return { ok: true, name: found.name, fitted, action: 'custom' };
  }

  const overrides = { ...economy().casePriceOverrides };
  let action: 'manual' | 'dynamic' = 'manual';
  if (economy().casePriceMode === 'target-rtp') {
    delete overrides[id];
    action = 'dynamic';
  } else {
    overrides[id] = fitted;
  }
  economyConfig = {
    ...economy(),
    casePriceOverrides: overrides,
    updatedAt: new Date().toISOString(),
    updatedBy: 'admin',
  };
  saveSetting('economy', economyConfig);
  return { ok: true, name: found.name, fitted, action };
}

app.post('/api/admin/cases/:id/fit-price', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const result = fitCaseToTarget(id);
  if (!result.ok) {
    return result.reason === 'not_found'
      ? reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' })
      : reply.status(409).send({ error: 'У кейса нет EV — цену не рассчитать', code: 'no_ev' });
  }
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: result.action === 'custom' ? 'custom_case_price_fit' : 'case_price_fit',
    target: result.name,
    detail: `${result.action}: цена ${result.fitted} ₽ при цели ${Math.round(economy().targetRtp * 100)}%`,
  });
  return { ok: true, case: caseHealthPayload().cases.find((entry) => entry.id === id) ?? null };
});

/**
 * Автоматическое выравнивание всех кейсов, которые вышли из коридора.
 * Одна запись в аудит, а не 30 одинаковых: владельцу важен итог.
 */
app.post('/api/admin/cases/fit-all', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const outliers = caseHealthPayload().cases.filter((entry) => entry.status === 'high' || entry.status === 'low');
  const changed: { name: string; fitted: number }[] = [];
  const skipped: string[] = [];
  for (const row of outliers) {
    const result = fitCaseToTarget(row.id);
    if (result.ok) changed.push({ name: result.name, fitted: result.fitted });
    else skipped.push(result.name ?? row.name);
  }
  if (changed.length) {
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: 'admin',
      action: 'case_prices_fit_all',
      detail: `выровнено ${changed.length} из ${outliers.length}: ${changed.slice(0, 6).map((entry) => entry.name).join(', ')}${changed.length > 6 ? '…' : ''}`,
    });
  }
  return { ok: true, changed: changed.length, skipped, ...caseHealthPayload() };
});

app.post('/api/admin/cases/reset-prices', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const removed = Object.keys(economy().casePriceOverrides).length;
  economyConfig = {
    ...economy(),
    casePriceOverrides: {},
    updatedAt: new Date().toISOString(),
    updatedBy: 'admin',
  };
  saveSetting('economy', economyConfig);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'case_prices_reset',
    detail: `убрано ручных цен: ${removed}`,
  });
  return { ok: true, removed, ...caseHealthPayload() };
});

/* ─────────────────────────── пульт прибыли ─────────────────────────── */

interface ProfitGuardSetting {
  autoFit: boolean;
  lastFitAt: string | null;
}

function profitGuardSetting(): ProfitGuardSetting {
  const raw = getSetting<Partial<ProfitGuardSetting>>('profit_guard');
  return {
    autoFit: raw?.autoFit !== false,
    lastFitAt: typeof raw?.lastFitAt === 'string' ? raw.lastFitAt : null,
  };
}

function saveProfitGuardSetting(next: ProfitGuardSetting) {
  saveSetting('profit_guard', next);
}

function profitWindow(startMs: number, tests = false): ProfitWindow {
  const window = moneyWindow(startMs, Date.now(), { tests });
  const net = window.stakes - window.payout - window.bonuses;
  return {
    stakes: Math.round(window.stakes),
    payout: Math.round(window.payout),
    bonuses: Math.round(window.bonuses),
    deposits: Math.round(window.deposits),
    net: Math.round(net),
    margin: window.stakes > 0 ? Math.round((net / window.stakes) * 10000) / 10000 : null,
    active: window.active,
  };
}

/**
 * Автоматический замок прибыли: раз в сутки возвращает к цели кейсы, которые
 * вышли из коридора. Цену не «подкручиваем» под отдельный исход — меняем только
 * математику каталога. Каждый проданный кейс всё равно не может иметь RTP выше
 * 98 % из-за пола в `casePriceOf`.
 */
async function runProfitGuardJob(): Promise<{ ok: boolean; detail: string }> {
  const setting = profitGuardSetting();
  if (!setting.autoFit) return { ok: true, detail: 'авто-fit выключен владельцем' };
  const rows = caseHealthPayload().cases.filter((row) => row.published !== false);
  const outliers = rows.filter((row) => row.status === 'high' || row.status === 'low');
  const changed: string[] = [];
  for (const row of outliers) {
    const result = fitCaseToTarget(row.id);
    if (result.ok) changed.push(`${result.name} → ${result.fitted}`);
  }
  const at = new Date().toISOString();
  saveProfitGuardSetting({ ...setting, lastFitAt: at });
  if (changed.length > 0) {
    addAudit({
      id: randomUUID(),
      at,
      actor: 'automation',
      action: 'profit_guard_fit',
      target: 'каталог',
      detail: `выровнено ${changed.length} из ${outliers.length}: ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? '…' : ''}`,
    });
  }
  return {
    ok: true,
    detail:
      changed.length > 0
        ? `выровнено ${changed.length} из ${outliers.length} кейсов`
        : `все ${rows.length} кейсов в коридоре цели`,
  };
}

function profitGuardPayload(tests = false): ProfitGuardReport {
  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const today = profitWindow(startOfDay.getTime(), tests);
  const week = profitWindow(now.getTime() - 7 * 86_400_000, tests);
  const accounts = tests ? allUsers() : allUsers().filter((user) => !isTestAccountName(user.name));
  const targetRtp = economy().targetRtp;
  const health = caseHealthPayload();
  const published = health.cases.filter((row) => row.published !== false);
  const realizedByCase = new Map<string, { opens: number; spent: number; won: number }>();
  let totalWonAll = 0;
  let totalSoldAll = 0;
  for (const user of accounts) {
    totalWonAll += Math.max(0, user.stats.won ?? 0);
    totalSoldAll += Math.max(0, user.stats.soldValue ?? 0);
    for (const [caseId, stat] of Object.entries(user.caseStats ?? {})) {
      if (!stat || stat.opens <= 0) continue;
      const bucket = realizedByCase.get(caseId) ?? { opens: 0, spent: 0, won: 0 };
      bucket.opens += stat.opens;
      bucket.spent += stat.spent;
      bucket.won += stat.won;
      realizedByCase.set(caseId, bucket);
    }
  }
  const cases: ProfitCaseRow[] = published
    .map((row) => {
      const cleanRtp = Math.round(row.rtp * 10000) / 10000;
      const fact = realizedByCase.get(row.id);
      const realizedOpens = fact?.opens ?? 0;
      const realizedRtp =
        fact && fact.opens >= 10 && fact.spent > 0
          ? Math.round((fact.won / fact.spent) * 10000) / 10000
          : null;
      const realizedNet = fact ? Math.round(fact.spent - fact.won) : 0;
      const driftPp =
        realizedRtp !== null ? Math.round((realizedRtp - cleanRtp) * 1000) / 10 : null;
      return {
        id: row.id,
        name: row.name,
        price: row.price,
        ev: row.ev,
        rtp: cleanRtp,
        marginPercent: row.marginPercent,
        topPrice: row.topPrice,
        multiplier: row.price > 0 ? Math.round((row.topPrice / row.price) * 10) / 10 : 0,
        status: row.status,
        source: row.source,
        expectedNetPer1000: Math.round((1 - row.rtp) * 1000),
        realizedOpens,
        realizedRtp,
        realizedNet,
        driftPp,
      };
    })
    .sort((a, b) => a.rtp - b.rtp);
  const outliers = cases.filter((row) => row.status === 'high' || row.status === 'low');

  // Недельный срез режимов; если учёт только что включён, честно показываем
  // пожизненную книгу и подписываем это в интерфейсе.
  const weekModes = trackedModesRange(now.getTime() - 7 * 86_400_000, now.getTime());
  const lifetimeModes: Partial<Record<PlayMode, { stake: number; payout: number }>> = {};
  for (const user of accounts) {
    for (const mode of PLAY_MODES) {
      const row = user.stats.modes?.[mode];
      if (!row) continue;
      const target = lifetimeModes[mode] ?? (lifetimeModes[mode] = { stake: 0, payout: 0 });
      target.stake += row.stake;
      target.payout += row.payout;
    }
  }
  // Сегодняшний неполный день не выдаём за неделю: если ни одного полного дня
  // с книгой режимов ещё нет, честно показываем пожизненный срез.
  const completeModeDay = !tests && recentTrackedDays(7).some(({ day }) =>
    Object.values(day.modes ?? {}).some((row) => (row?.stake ?? 0) > 0),
  );
  const modeSource = completeModeDay ? weekModes : lifetimeModes;
  const modesScope: ProfitGuardReport['modesScope'] = completeModeDay ? 'week' : 'lifetime';
  const modes: ProfitModeRow[] = PLAY_MODES.map((mode) => {
    const row = modeSource[mode] ?? { stake: 0, payout: 0 };
    return {
      mode,
      label: PLAY_MODE_LABELS[mode],
      cash: mode === 'cases' || mode === 'games' || mode === 'battles',
      stake: Math.round(row.stake),
      payout: Math.round(row.payout),
      net: Math.round(row.stake - row.payout),
      rtp: row.stake > 0 ? Math.round((row.payout / row.stake) * 10000) / 10000 : null,
    };
  });

  const notes: string[] = [];
  let level: ProfitGuardReport['status']['level'] = 'ok';
  const highRtp = cases.filter((row) => row.rtp > MAX_CASE_RTP + 0.0001);
  const bonusShare = week.stakes > 0 ? week.bonuses / week.stakes : 0;
  if (week.stakes < 1_000) {
    level = 'warming';
    notes.push(`Оборот недели ${Math.round(week.stakes)} из 1 000 ₽: вывод о марже делать рано.`);
  } else if (week.net < 0) {
    level = 'risk';
    notes.push('NET недели отрицательный: выплачена стоимость скинов и бонусов больше, чем собрано ставок.');
  } else if (week.margin !== null && week.margin < 0.05) {
    level = 'watch';
    notes.push(`Маржа ${(week.margin * 100).toFixed(1)}% ниже ориентира 5%: проверьте бонусы и дорогие дропы.`);
  }
  if (highRtp.length > 0) {
    level = 'risk';
    notes.push(`${highRtp.length} кейсов выше потолка ${Math.round(MAX_CASE_RTP * 100)}% — замок прибыли заблокирует убыточную цену.`);
  }
  if (bonusShare > 0.15) {
    if (level === 'ok') level = 'watch';
    notes.push(`Бонусы ${(bonusShare * 100).toFixed(1)}% оборота: потолок 15%.`);
  }
  if (outliers.length > 0) {
    notes.push(`${outliers.length} кейсов вне коридора цели: авто-fit выровняет их в ближайший прогон.`);
  }
  if (level === 'ok') notes.push('Замок прибыли включён: RTP каждого кейса не выше 98%, бонусы в бюджете.');
  const headline =
    level === 'risk'
      ? 'Прибыль под риском'
      : level === 'watch'
        ? 'Маржа под наблюдением'
        : level === 'warming'
          ? 'Рано делать вывод'
          : 'Замок прибыли включён';

  const setting = profitGuardSetting();
  const observedSellbackShare = totalWonAll >= 500 ? totalSoldAll / totalWonAll : null;
  const unitEconomics = computeOwnerUnitEconomics({
    targetRtp,
    sellbackRate: economy().sellbackRate,
    observedSellbackShare,
    bonusShare,
  });
  const profitValve = currentProfitValve();
  const edgePer1000 = unitEconomics.effectiveNetPer1000;
  const days = 7;
  const effectiveEdgeDecimal = Math.max(0.0001, unitEconomics.effectiveEdgePct / 100);
  const breakEvenTurnover =
    week.bonuses > 0 ? Math.round(week.bonuses / effectiveEdgeDecimal) : 0;
  return {
    generatedAt: new Date().toISOString(),
    targetRtp,
    maxRtp: MAX_CASE_RTP,
    tests,
    autoFit: setting.autoFit,
    lastFitAt: setting.lastFitAt,
    status: { level, headline, notes: notes.slice(0, 4) },
    today,
    week,
    projection: {
      avgDailyNet: Math.round(week.net / days),
      monthlyNet: Math.round((week.net / days) * 30),
      edgePer1000,
      breakEvenTurnover,
      days,
    },
    cases,
    modes,
    modesScope,
    outliers,
    coverage: {
      published: cases.length,
      ok: cases.filter((row) => row.status === 'ok').length,
      high: cases.filter((row) => row.status === 'high').length,
      low: cases.filter((row) => row.status === 'low').length,
    },
    unitEconomics,
    profitValve,
  };
}

app.get('/api/admin/profit', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const tests = (req.query as { tests?: string }).tests === '1';
  return profitGuardPayload(tests);
});

/** Выгрузка для владельца: статус, прогноз, режимы и каждый кейс с маржой. */
app.get('/api/admin/profit/export', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const tests = (req.query as { tests?: string }).tests === '1';
  const report = profitGuardPayload(tests);
  const rows: unknown[][] = [
    ['Замок прибыли', 'сформирован', report.generatedAt],
    ['Статус', report.status.level, report.status.headline],
    ['Цель RTP', report.targetRtp, 'Потолок', report.maxRtp],
    ['Окно', tests ? 'с тестовыми профилями' : 'только боевые профили'],
    [],
    ['Прогноз', 'значение'],
    ['NET за 7 дней', report.week.net],
    ['Маржа за 7 дней', report.week.margin ?? ''],
    ['Средний NET в день', report.projection.avgDailyNet],
    ['Прогноз на 30 дней', report.projection.monthlyNet],
    ['Оставляет с 1 000', report.projection.edgePer1000],
    ['Окупаемость бонусов, оборот', report.projection.breakEvenTurnover],
    [],
    ['Режим', 'Тип', 'Ставки', 'Выплаты', 'NET', 'RTP'],
    ...report.modes.map((mode) => [
      mode.label,
      mode.cash ? 'деньги' : 'предметы',
      mode.stake,
      mode.payout,
      mode.net,
      mode.rtp ?? '',
    ]),
    [],
    ['Кейс', 'Цена', 'EV', 'RTP', 'Маржа %', 'Статус', 'Ожидаемый NET с 1 000', 'Открытий', 'Факт RTP', 'Факт NET'],
    ...report.cases.map((row) => [
      row.name,
      row.price,
      row.ev,
      row.rtp,
      row.marginPercent,
      row.status,
      row.expectedNetPer1000,
      row.realizedOpens ?? 0,
      row.realizedRtp ?? '',
      row.realizedNet ?? 0,
    ]),
  ];
  const stamp = report.generatedAt.slice(0, 10);
  return { filename: `profit-guard-${stamp}${tests ? '-tests' : ''}.csv`, csv: csvText(rows) };
});

/** Принудительное выравнивание всех кейсов под целевой RTP + включение замка прибыли. */
app.post('/api/admin/profit/rebalance', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const current = profitGuardSetting();
  if (!current.autoFit) saveProfitGuardSetting({ ...current, autoFit: true });
  const result = await runProfitGuardJob();
  const tests = (req.query as { tests?: string }).tests === '1';
  return { ok: true, detail: result.detail, ...profitGuardPayload(tests) };
});

app.post('/api/admin/profit/autofit', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const result = await runProfitGuardJob();
  const tests = (req.query as { tests?: string }).tests === '1';
  return { ok: true, detail: result.detail, ...profitGuardPayload(tests) };
});

app.post('/api/admin/profit/guard', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { autoFit?: unknown };
  const current = profitGuardSetting();
  if (typeof body.autoFit === 'boolean') {
    saveProfitGuardSetting({ ...current, autoFit: body.autoFit });
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: 'admin',
      action: body.autoFit ? 'profit_guard_on' : 'profit_guard_off',
      target: 'каталог',
      detail: body.autoFit ? 'авто-fit включён' : 'авто-fit выключен',
    });
  }
  const tests = (req.query as { tests?: string }).tests === '1';
  return { ok: true, ...profitGuardPayload(tests) };
});

/* ─────────────────────────── конструктор кейсов ─────────────────────────── */

function normalizeCustomName(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CUSTOM_CASE_NAME_MAX);
}

function normalizeCustomItems(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const raw of value) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids.slice(0, CUSTOM_CASE_ITEMS_MAX);
}

function customCaseRtp(spec: Pick<CustomCaseSpec, 'id' | 'itemIds' | 'price'>): {
  preview: ReturnType<typeof previewCustomCase>;
  effectivePrice: number;
  rtp: number;
  deltaPp: number;
  target: number;
  warnings: string[];
} {
  const preview = previewCustomCase(spec.itemIds, spec.price);
  const effectivePrice = priceResolver(spec.id, preview.price, preview.ev);
  const rtp = effectivePrice > 0 ? preview.ev / effectivePrice : 0;
  const target = economy().targetRtp;
  const deltaPp = Math.round((rtp - target) * 1000) / 10;
  const warnings: string[] = [];
  if (Math.abs(rtp - target) > CASE_RTP_TOLERANCE) {
    warnings.push(`RTP ${Math.round(rtp * 1000) / 10}% отличается от цели ${Math.round(target * 1000) / 10}% больше чем на ${Math.round(CASE_RTP_TOLERANCE * 100)} п.п.`);
  }
  if (preview.items < CUSTOM_CASE_ITEMS_MIN) warnings.push(`Нужно минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`);
  if (preview.price <= 25 && rtp < target - CASE_RTP_TOLERANCE) {
    warnings.push('Набор слишком дешёвый: минимальная цена 25 ₽ не даёт добрать RTP. Добавьте предметы дороже.');
  }
  return { preview, effectivePrice, rtp, deltaPp, target, warnings };
}

app.get('/api/admin/cases/templates', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return { templates: caseTemplates().map(templateView), limit: CUSTOM_TEMPLATE_LIMIT };
});

app.post('/api/admin/cases/templates', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { name?: unknown; itemIds?: unknown; price?: unknown };
  const list = caseTemplates();
  if (list.length >= CUSTOM_TEMPLATE_LIMIT) {
    return reply.status(409).send({ error: `Достигнут лимит ${CUSTOM_TEMPLATE_LIMIT} шаблонов`, code: 'limit' });
  }
  const name = normalizeCustomName(body.name);
  if (name.length < 3) return reply.status(400).send({ error: 'Название шаблона: минимум 3 символа', code: 'bad_name' });
  if (list.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
    return reply.status(409).send({ error: 'Шаблон с таким названием уже есть', code: 'duplicate_name' });
  }
  const itemIds = normalizeCustomItems(body.itemIds);
  if (itemIds.length < CUSTOM_CASE_ITEMS_MIN) {
    return reply.status(400).send({ error: `В шаблоне нужно минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`, code: 'items_required' });
  }
  const missing = previewCustomCase(itemIds, 0).missing;
  if (missing.length) {
    return reply.status(400).send({ error: `Предметы не найдены: ${missing.slice(0, 3).join(', ')}`, code: 'unknown_items' });
  }
  const now = new Date().toISOString();
  const template: CaseTemplate = {
    id: `tpl-${randomUUID().slice(0, 8)}`,
    name,
    itemIds,
    price: Math.min(1_000_000, Math.max(0, Math.round(Number(body.price) || 0))),
    createdAt: now,
    createdBy: process.env.ADMIN_NAME ?? 'admin',
  };
  saveSetting(CUSTOM_TEMPLATES_KEY, [...list, template].slice(-CUSTOM_TEMPLATE_LIMIT));
  addAudit({
    id: randomUUID(),
    at: now,
    actor: template.createdBy,
    action: 'case_template_created',
    target: `${name} (${template.id})`,
    detail: `${template.itemIds.length} предметов · цена ${template.price}`,
  });
  return { ok: true, template: templateView(template) };
});

app.put('/api/admin/cases/templates/:id', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const list = caseTemplates();
  const current = list.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Шаблон не найден', code: 'not_found' });
  const body = (req.body ?? {}) as { name?: unknown; itemIds?: unknown; price?: unknown };
  const name = body.name === undefined ? current.name : normalizeCustomName(body.name);
  if (name.length < 3) return reply.status(400).send({ error: 'Название шаблона: минимум 3 символа', code: 'bad_name' });
  if (
    name.toLowerCase() !== current.name.toLowerCase() &&
    list.some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())
  ) {
    return reply.status(409).send({ error: 'Шаблон с таким названием уже есть', code: 'duplicate_name' });
  }
  const itemIds = body.itemIds === undefined ? current.itemIds : normalizeCustomItems(body.itemIds);
  if (itemIds.length < CUSTOM_CASE_ITEMS_MIN) {
    return reply.status(400).send({ error: `В шаблоне нужно минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`, code: 'items_required' });
  }
  const missing = previewCustomCase(itemIds, 0).missing;
  if (missing.length) {
    return reply.status(400).send({ error: `Предметы не найдены: ${missing.slice(0, 3).join(', ')}`, code: 'unknown_items' });
  }
  const price =
    body.price === undefined ? current.price : Math.min(1_000_000, Math.max(0, Math.round(Number(body.price) || 0)));
  const next: CaseTemplate = { ...current, name, itemIds, price, updatedAt: new Date().toISOString() };
  saveSetting(CUSTOM_TEMPLATES_KEY, list.map((entry) => (entry.id === id ? next : entry)));
  addAudit({
    id: randomUUID(),
    at: next.updatedAt!,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'case_template_updated',
    target: `${name} (${id})`,
    detail: `${itemIds.length} предметов · цена ${price}`,
  });
  return { ok: true, template: templateView(next) };
});

app.post('/api/admin/cases/templates/:id/delete', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const list = caseTemplates();
  const current = list.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Шаблон не найден', code: 'not_found' });
  saveSetting(CUSTOM_TEMPLATES_KEY, list.filter((entry) => entry.id !== id));
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'case_template_deleted',
    target: `${current.name} (${current.id})`,
    detail: 'шаблон удалён, кейсы не затронуты',
  });
  return { ok: true };
});

/** Один и тот же расчёт для одиночного прогона и сравнения двух наборов. */
function simulationPayload(
  itemIds: string[],
  rawPrice: unknown,
  rawRolls: unknown,
  seed: string,
  name: string,
) {
  const preview = previewCustomCase(itemIds, Math.max(0, Math.round(Number(rawPrice) || 0)));
  if (preview.missing.length) {
    return { error: `Предметы не найдены: ${preview.missing.slice(0, 3).join(', ')}`, code: 'unknown_items' as const };
  }
  const suggested = fitCasePrice(preview.ev, economy().targetRtp);
  const requestPrice = Math.max(0, Math.round(Number(rawPrice) || 0)) || suggested;
  const check = customCaseRtp({ id: 'custom-preview', itemIds, price: requestPrice });
  const simulation = simulateCustomCase(
    itemIds,
    check.effectivePrice,
    Math.max(1000, Math.min(20_000, Math.round(Number(rawRolls) || 5000))),
    seed,
  );
  return {
    name,
    itemIds,
    ...simulation,
    rtp: Math.round(check.rtp * 1000) / 10,
    suggestedPrice: suggested,
    /** Почему RTP ниже цели: дешёвый набор, минимум цены, мало предметов. */
    warnings: check.warnings,
    targetRtp: Math.round(check.target * 1000) / 10,
  };
}

app.post('/api/admin/cases/custom/simulate', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  if (limited(`case-sim:${req.ip}`, 12, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const body = (req.body ?? {}) as { itemIds?: unknown; price?: unknown; rolls?: unknown; seed?: unknown };
  const itemIds = normalizeCustomItems(body.itemIds);
  if (itemIds.length < CUSTOM_CASE_ITEMS_MIN) {
    return reply.status(400).send({ error: `Нужно минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`, code: 'items_required' });
  }
  const payload = simulationPayload(
    itemIds,
    body.price,
    body.rolls,
    String(body.seed ?? 'admin-preview').slice(0, 32),
    'Текущий набор',
  );
  if ('error' in payload) return reply.status(400).send({ error: payload.error, code: payload.code });
  return payload;
});

app.post('/api/admin/cases/custom/compare', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  if (limited(`case-compare:${req.ip}`, 8, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const body = (req.body ?? {}) as {
    left?: { itemIds?: unknown; price?: unknown; name?: unknown };
    right?: { itemIds?: unknown; price?: unknown; name?: unknown };
    rolls?: unknown;
    seed?: unknown;
  };
  const leftIds = normalizeCustomItems(body.left?.itemIds);
  const rightIds = normalizeCustomItems(body.right?.itemIds);
  if (leftIds.length < CUSTOM_CASE_ITEMS_MIN || rightIds.length < CUSTOM_CASE_ITEMS_MIN) {
    return reply.status(400).send({ error: `В каждом наборе нужно минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`, code: 'items_required' });
  }
  const seed = String(body.seed ?? 'admin-compare').slice(0, 28);
  const left = simulationPayload(leftIds, body.left?.price, body.rolls, `${seed}:left`, String(body.left?.name ?? 'Левый набор').slice(0, 48));
  const right = simulationPayload(rightIds, body.right?.price, body.rolls, `${seed}:right`, String(body.right?.name ?? 'Правый набор').slice(0, 48));
  if ('error' in left) return reply.status(400).send({ error: `Слева: ${left.error}`, code: left.code });
  if ('error' in right) return reply.status(400).send({ error: `Справа: ${right.error}`, code: right.code });
  return {
    left,
    right,
    comparison: compareCaseSimulations(
      { name: left.name, rtp: left.rtp, targetRtp: left.targetRtp, warnings: left.warnings, simulation: left },
      { name: right.name, rtp: right.rtp, targetRtp: right.targetRtp, warnings: right.warnings, simulation: right },
    ),
  };
});

function comparePresets(): ComparePreset[] {
  const raw = getSetting<ComparePreset[]>(CASE_COMPARE_PRESETS_KEY);
  return Array.isArray(raw) ? raw.slice(0, CASE_COMPARE_PRESETS_LIMIT) : [];
}

app.get('/api/admin/cases/custom/compare/presets', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return { presets: comparePresets(), limit: CASE_COMPARE_PRESETS_LIMIT };
});

/** Сохранённое сравнение: два состава, цена, прокрутки и сид. Не влияет на RTP. */
app.post('/api/admin/cases/custom/compare/presets', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  if (limited(`case-preset:${req.ip}`, 20, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const list = comparePresets();
  const wantedId = String(body.id ?? '').trim();
  const existing = wantedId ? list.find((entry) => entry.id === wantedId) : undefined;
  if (!existing && list.length >= CASE_COMPARE_PRESETS_LIMIT) {
    return reply.status(409).send({ error: `Лимит ${CASE_COMPARE_PRESETS_LIMIT} сохранённых сравнений`, code: 'limit' });
  }
  const id = existing?.id ?? `cmp-${randomUUID().slice(0, 8)}`;
  const planned = planComparePreset(body, new Date().toISOString(), process.env.ADMIN_NAME ?? 'admin', id);
  if (!planned.ok) return reply.status(400).send({ error: planned.error, code: planned.code });
  const preset: ComparePreset = {
    ...planned.preset,
    createdAt: existing?.createdAt ?? planned.preset.createdAt,
  };
  const next = existing ? list.map((entry) => (entry.id === preset.id ? preset : entry)) : [...list, preset];
  saveSetting(CASE_COMPARE_PRESETS_KEY, next);
  addAudit({
    id: randomUUID(),
    at: preset.updatedAt,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: existing ? 'case_compare_preset_updated' : 'case_compare_preset_saved',
    target: `${preset.name} (${preset.id})`,
    detail: `${preset.leftItemIds.length} против ${preset.rightItemIds.length} · ${preset.rolls} прокруток · цена ${preset.price}`,
  });
  return { ok: true, preset, presets: next };
});

app.post('/api/admin/cases/custom/compare/presets/:id/delete', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const list = comparePresets();
  const current = list.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Сравнение не найдено', code: 'not_found' });
  saveSetting(CASE_COMPARE_PRESETS_KEY, list.filter((entry) => entry.id !== id));
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'case_compare_preset_deleted',
    target: `${current.name} (${current.id})`,
    detail: 'сохранённое сравнение удалено, кейсы не затронуты',
  });
  return { ok: true, presets: comparePresets() };
});

app.get('/api/admin/cases/custom/export', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return caseExportPayload(customCasesSetting());
});

app.post('/api/admin/cases/custom/import', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { format?: unknown; data?: unknown; name?: unknown; dryRun?: unknown; mode?: unknown };
  const dryRun = body.dryRun === true;
  const merge = body.mode === 'merge';
  const format = String(body.format ?? 'json').toLowerCase();
  const data = String(body.data ?? '');
  if (!data.trim()) return reply.status(400).send({ error: 'Файл пуст', code: 'empty' });
  const specs = customCasesSetting();
  const available = Math.max(0, CUSTOM_CASE_LIMIT - specs.length);
  if (!available && !dryRun && !merge) return reply.status(409).send({ error: `Достигнут лимит ${CUSTOM_CASE_LIMIT} кейсов`, code: 'limit' });

  let incoming: { name: string; itemIds: string[]; price: number; published: boolean }[] = [];
  const errors: string[] = [];
  const unresolved: string[] = [];
  if (format === 'csv') {
    const parsed = parseCaseCsv(data);
    errors.push(...parsed.errors);
    const ids: string[] = [];
    for (const row of parsed.rows) {
      const skin = findSkinByRef(row.itemId) ?? (row.name ? findSkinByRef(row.name) : null);
      if (!skin) {
        unresolved.push(row.itemId || row.name);
        continue;
      }
      if (!ids.includes(skin.id)) ids.push(skin.id);
    }
    if (ids.length < CUSTOM_CASE_ITEMS_MIN) {
      return reply.status(400).send({
        error: `В CSV меньше ${CUSTOM_CASE_ITEMS_MIN} распознанных предметов`,
        code: 'items_required',
        errors,
        unresolved: unresolved.slice(0, 20),
      });
    }
    const baseName = normalizeCustomName(body.name || parsed.cases[0] || `Импорт ${new Date().toISOString().slice(0, 10)}`);
    incoming = [{ name: baseName, itemIds: ids, price: 0, published: false }];
  } else {
    const parsed = parseCasesJson(data);
    errors.push(...parsed.errors);
    incoming = parsed.cases;
  }
  if (!incoming.length) {
    return reply.status(400).send({ error: 'Нет кейсов для импорта', code: 'no_cases', errors });
  }

  const taken = new Set(caseEconomy({ includeDrafts: true }).map((entry) => entry.name.toLowerCase()));
  const created: { id: string; name: string }[] = [];
  const updated: { id: string; name: string }[] = [];
  const updates = new Map<string, CustomCaseSpec>();
  const skipped: { name: string; reason: string }[] = [];
  const previews: {
    name: string;
    itemIds: string[];
    items: number;
    price: number;
    rtp: number;
    deltaPp: number;
    warnings: string[];
    willCreate: boolean;
    willUpdate: boolean;
    action: 'create' | 'update';
    id?: string;
  }[] = [];
  const now = new Date().toISOString();
  const additions: CustomCaseSpec[] = [];
  let planned = 0;
  for (const candidate of incoming) {
    let name = normalizeCustomName(candidate.name);
    if (name.length < 3) {
      skipped.push({ name: candidate.name, reason: 'имя короче 3 символов' });
      continue;
    }
    const existing = merge ? specs.find((spec) => spec.name.toLowerCase() === name.toLowerCase()) : undefined;
    if (!existing) {
      if (taken.has(name.toLowerCase())) {
        const suffix = ' (импорт)';
        name = `${name.slice(0, CUSTOM_CASE_NAME_MAX - suffix.length)}${suffix}`;
      }
      let attempt = 2;
      while (taken.has(name.toLowerCase())) {
        const suffix = ` (импорт ${attempt})`;
        name = `${normalizeCustomName(candidate.name).slice(0, CUSTOM_CASE_NAME_MAX - suffix.length)}${suffix}`;
        attempt += 1;
      }
    }
    const itemIds = normalizeCustomItems(candidate.itemIds);
    const missing = previewCustomCase(itemIds, 0).missing;
    if (itemIds.length < CUSTOM_CASE_ITEMS_MIN || missing.length) {
      skipped.push({ name, reason: missing.length ? `нет предметов: ${missing.slice(0, 2).join(', ')}` : 'мало предметов' });
      continue;
    }
    const preview = previewCustomCase(itemIds, candidate.price);
    const price = candidate.price || fitCasePrice(preview.ev, economy().targetRtp);
    const check = customCaseRtp({ id: 'custom-import-preview', itemIds, price });
    const action: 'create' | 'update' = existing ? 'update' : 'create';
    const willCreate = !existing && planned < available;
    const willUpdate = Boolean(existing);
    previews.push({
      name,
      itemIds,
      items: itemIds.length,
      price,
      rtp: Math.round(check.rtp * 1000) / 10,
      deltaPp: Math.round(check.deltaPp * 10) / 10,
      warnings: check.warnings,
      willCreate,
      willUpdate,
      action,
      id: existing?.id,
    });
    if (!willCreate && !willUpdate) continue;
    if (existing) {
      if (dryRun) continue;
      const next: CustomCaseSpec = {
        ...existing,
        name: existing.name,
        itemIds,
        price,
        // Обновлённый кейс уходит в черновик: живой RTP не меняется без проверки.
        published: false,
        updatedAt: now,
        revisions: pushRevision(existing.revisions, existing, now, randomUUID()),
      };
      updates.set(existing.id, next);
      updated.push({ id: existing.id, name: existing.name });
      continue;
    }
    planned += 1;
    taken.add(name.toLowerCase());
    if (dryRun) continue;
    const spec: CustomCaseSpec = {
      id: `custom-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`,
      name,
      itemIds,
      price,
      published: false,
      createdAt: now,
      updatedAt: now,
      revisions: [],
    };
    additions.push(spec);
    created.push({ id: spec.id, name });
  }
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      format,
      importMode: merge ? 'merge' : 'create',
      planned: previews,
      wouldCreate: previews.filter((entry) => entry.willCreate).length,
      wouldUpdate: previews.filter((entry) => entry.willUpdate).length,
      skipped,
      unresolved: unresolved.slice(0, 20),
      errors,
      available,
      limit: CUSTOM_CASE_LIMIT,
      targetRtp: Math.round(economy().targetRtp * 1000) / 10,
    };
  }
  if (!additions.length && !updates.size) {
    return reply.status(409).send({ error: 'Ни один кейс не импортирован', code: 'nothing_imported', skipped, errors });
  }
  const nextSpecs = specs.map((spec) => updates.get(spec.id) ?? spec);
  saveSetting(CUSTOM_CASES_KEY, [...nextSpecs, ...additions]);
  reloadCustomCases();
  addAudit({
    id: randomUUID(),
    at: now,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'custom_case_imported',
    target: `${format.toUpperCase()} · создано ${created.length} · обновлено ${updated.length}`,
    detail: `режим ${merge ? 'merge' : 'create'} · создано ${created.length} · обновлено ${updated.length} · пропущено ${skipped.length} · неизвестных предметов ${unresolved.length} · все черновики`,
  });
  return {
    ok: true,
    dryRun: false,
    importMode: merge ? 'merge' : 'create',
    format,
    created,
    updated,
    skipped,
    unresolved: unresolved.slice(0, 20),
    errors,
    warningCount: previews.reduce((sum, entry) => sum + entry.warnings.length, 0),
    imported: customCaseSnapshot().filter((entry) => [...created, ...updated].some((item) => item.id === entry.id)),
    ...caseHealthPayload(),
  };
});

app.get('/api/admin/cases/custom', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return {
    cases: customCaseSnapshot(),
    limits: {
      max: CUSTOM_CASE_LIMIT,
      itemsMin: CUSTOM_CASE_ITEMS_MIN,
      itemsMax: CUSTOM_CASE_ITEMS_MAX,
      nameMax: CUSTOM_CASE_NAME_MAX,
    },
    targetRtp: Math.round(economy().targetRtp * 1000) / 10,
  };
});

app.get('/api/admin/cases/targets', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const query = (req.query ?? {}) as { q?: string; limit?: string; min?: string; max?: string };
  return searchTargets({
    q: query.q,
    min: Math.max(0, Number(query.min) || 0),
    max: Number(query.max) > 0 ? Number(query.max) : undefined,
    limit: Math.min(40, Math.max(1, Number(query.limit) || 24)),
  });
});

app.post('/api/admin/cases/custom/preview', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { itemIds?: unknown; price?: unknown };
  const itemIds = normalizeCustomItems(body.itemIds);
  const price = Math.max(0, Math.min(1_000_000, Math.round(Number(body.price) || 0)));
  if (itemIds.length < CUSTOM_CASE_ITEMS_MIN) {
    return reply.status(400).send({
      error: `Выберите минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`,
      code: 'items_required',
    });
  }
  const preview = previewCustomCase(itemIds, price);
  if (preview.missing.length) {
    return reply.status(400).send({
      error: `Предметы не найдены: ${preview.missing.slice(0, 3).join(', ')}`,
      code: 'unknown_items',
    });
  }
  const suggested = fitCasePrice(preview.ev, economy().targetRtp);
  const check = customCaseRtp({ id: 'custom-preview', itemIds, price: price || suggested });
  return {
    ...check.preview,
    price: price || suggested,
    suggestedPrice: suggested,
    effectivePrice: check.effectivePrice,
    rtp: Math.round(check.rtp * 1000) / 10,
    deltaPp: check.deltaPp,
    warnings: check.warnings,
  };
});

app.post('/api/admin/cases/custom', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { name?: unknown; itemIds?: unknown; price?: unknown; published?: unknown };
  const specs = customCasesSetting();
  if (specs.length >= CUSTOM_CASE_LIMIT) {
    return reply.status(409).send({ error: `Достигнут лимит ${CUSTOM_CASE_LIMIT} пользовательских кейсов`, code: 'limit' });
  }
  const name = normalizeCustomName(body.name);
  if (name.length < 3) return reply.status(400).send({ error: 'Название: минимум 3 символа', code: 'bad_name' });
  if (caseEconomy({ includeDrafts: true }).some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
    return reply.status(409).send({ error: 'Кейс с таким названием уже есть', code: 'duplicate_name' });
  }
  const itemIds = normalizeCustomItems(body.itemIds);
  if (itemIds.length < CUSTOM_CASE_ITEMS_MIN) {
    return reply.status(400).send({ error: `Нужно минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`, code: 'items_required' });
  }
  if (itemIds.length > CUSTOM_CASE_ITEMS_MAX) {
    return reply.status(400).send({ error: `Не больше ${CUSTOM_CASE_ITEMS_MAX} предметов`, code: 'too_many_items' });
  }
  const preview = previewCustomCase(itemIds, Math.min(1_000_000, Math.max(0, Math.round(Number(body.price) || 0))));
  if (preview.missing.length) {
    return reply.status(400).send({ error: `Предметы не найдены: ${preview.missing.slice(0, 3).join(', ')}`, code: 'unknown_items' });
  }
  const price =
    Math.min(1_000_000, Math.max(0, Math.round(Number(body.price) || 0))) || fitCasePrice(preview.ev, economy().targetRtp);
  const id = `custom-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`;
  const now = new Date().toISOString();
  const spec: CustomCaseSpec = {
    id,
    name,
    itemIds,
    price,
    published: body.published === true,
    createdAt: now,
    updatedAt: now,
    revisions: [],
  };
  const check = customCaseRtp(spec);
  if (spec.published && Math.abs(check.rtp - check.target) > CASE_RTP_TOLERANCE) {
    return reply.status(409).send({
      error: `RTP ${Math.round(check.rtp * 1000) / 10}% вне цели ${Math.round(check.target * 1000) / 10}% ±${Math.round(CASE_RTP_TOLERANCE * 100)} п.п. Для этих предметов рекомендуемая цена ${fitCasePrice(preview.ev, check.target)}`,
      code: 'rtp_out_of_tolerance',
    });
  }
  saveSetting(CUSTOM_CASES_KEY, [...specs, spec]);
  reloadCustomCases();
  addAudit({
    id: randomUUID(),
    at: now,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'custom_case_created',
    target: `${name} (${id})`,
    detail: `${itemIds.length} предметов · EV ${Math.round(preview.ev)} · цена ${price} · ${spec.published ? 'опубликован' : 'черновик'}`,
  });
  return { ok: true, case: customCaseSnapshot().find((entry) => entry.id === id), warnings: check.warnings, ...caseHealthPayload() };
});

app.put('/api/admin/cases/custom/:id', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const specs = customCasesSetting();
  const current = specs.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  const body = (req.body ?? {}) as { name?: unknown; itemIds?: unknown; price?: unknown; published?: unknown };
  const name = body.name === undefined ? current.name : normalizeCustomName(body.name);
  if (name.length < 3) return reply.status(400).send({ error: 'Название: минимум 3 символа', code: 'bad_name' });
  if (
    name.toLowerCase() !== current.name.toLowerCase() &&
    caseEconomy({ includeDrafts: true }).some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())
  ) {
    return reply.status(409).send({ error: 'Кейс с таким названием уже есть', code: 'duplicate_name' });
  }
  const itemIds = body.itemIds === undefined ? current.itemIds : normalizeCustomItems(body.itemIds);
  if (itemIds.length < CUSTOM_CASE_ITEMS_MIN) {
    return reply.status(400).send({ error: `Нужно минимум ${CUSTOM_CASE_ITEMS_MIN} предмета`, code: 'items_required' });
  }
  if (itemIds.length > CUSTOM_CASE_ITEMS_MAX) {
    return reply.status(400).send({ error: `Не больше ${CUSTOM_CASE_ITEMS_MAX} предметов`, code: 'too_many_items' });
  }
  const preview = previewCustomCase(itemIds, Math.min(1_000_000, Math.max(0, Math.round(Number(body.price) || 0))));
  if (preview.missing.length) {
    return reply.status(400).send({ error: `Предметы не найдены: ${preview.missing.slice(0, 3).join(', ')}`, code: 'unknown_items' });
  }
  const now = new Date().toISOString();
  const nextPrice =
    body.price === undefined
      ? current.price
      : Math.min(1_000_000, Math.max(0, Math.round(Number(body.price) || 0)));
  const contentChanged =
    name !== current.name ||
    nextPrice !== current.price ||
    itemIds.join('\u0000') !== current.itemIds.join('\u0000');
  const next: CustomCaseSpec = {
    ...current,
    name,
    itemIds,
    price: nextPrice,
    published: body.published === undefined ? current.published : body.published === true,
    updatedAt: now,
    revisions: contentChanged
      ? pushRevision(current.revisions, current, now, randomUUID())
      : current.revisions,
  };
  if (!next.price) next.price = fitCasePrice(preview.ev, economy().targetRtp);
  const check = customCaseRtp(next);
  if (next.published && Math.abs(check.rtp - check.target) > CASE_RTP_TOLERANCE) {
    return reply.status(409).send({
      error: `RTP ${Math.round(check.rtp * 1000) / 10}% вне цели ${Math.round(check.target * 1000) / 10}% ±${Math.round(CASE_RTP_TOLERANCE * 100)} п.п. Для этих предметов рекомендуемая цена ${fitCasePrice(preview.ev, check.target)}`,
      code: 'rtp_out_of_tolerance',
    });
  }
  saveSetting(CUSTOM_CASES_KEY, specs.map((entry) => (entry.id === id ? next : entry)));
  reloadCustomCases();
  addAudit({
    id: randomUUID(),
    at: next.updatedAt,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'custom_case_updated',
    target: `${next.name} (${id})`,
    detail: `${next.itemIds.length} предметов · цена ${next.price} · ${next.published ? 'опубликован' : 'черновик'}`,
  });
  return { ok: true, case: customCaseSnapshot().find((entry) => entry.id === id), warnings: check.warnings, ...caseHealthPayload() };
});

app.get('/api/admin/cases/custom/:id/revisions', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const current = customCasesSetting().find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  const revisions = [...(current.revisions ?? [])].reverse().map((revision) => {
    const check = customCaseRtp({ id: current.id, itemIds: revision.itemIds, price: revision.price });
    return {
      ...revision,
      rtp: Math.round(check.rtp * 1000) / 10,
      items: revision.itemIds.length,
      available: revision.itemIds.every((itemId) => previewCustomCase([itemId], 0).missing.length === 0),
    };
  });
  return { id, name: current.name, revisions, limit: 12 };
});

app.post('/api/admin/cases/custom/:id/rollback', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { revisionId?: unknown };
  const revisionId = String(body.revisionId ?? '');
  const specs = customCasesSetting();
  const current = specs.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  const revision = findRevision(current.revisions, revisionId);
  if (!revision) return reply.status(404).send({ error: 'Версия не найдена', code: 'revision_not_found' });
  const itemIds = normalizeCustomItems(revision.itemIds);
  const missing = previewCustomCase(itemIds, 0).missing;
  if (itemIds.length < CUSTOM_CASE_ITEMS_MIN || missing.length) {
    return reply.status(409).send({
      error: missing.length ? `Предметы из версии больше недоступны: ${missing.slice(0, 3).join(', ')}` : 'В версии слишком мало предметов',
      code: 'revision_unavailable',
    });
  }
  if (
    revision.name.toLowerCase() !== current.name.toLowerCase() &&
    caseEconomy({ includeDrafts: true }).some((entry) => entry.id !== id && entry.name.toLowerCase() === revision.name.toLowerCase())
  ) {
    return reply.status(409).send({ error: 'Название из версии уже занято другим кейсом', code: 'duplicate_name' });
  }
  const now = new Date().toISOString();
  const plan = planRollback(current, revision, now, randomUUID());
  const next: CustomCaseSpec = {
    ...current,
    name: normalizeCustomName(plan.name),
    itemIds,
    price: plan.price,
    published: false,
    updatedAt: now,
    revisions: plan.revisions,
  };
  const check = customCaseRtp(next);
  saveSetting(CUSTOM_CASES_KEY, specs.map((entry) => (entry.id === id ? next : entry)));
  reloadCustomCases();
  addAudit({
    id: randomUUID(),
    at: now,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'custom_case_rolled_back',
    target: `${next.name} (${id})`,
    detail: `версия ${revisionId} · ${next.itemIds.length} предметов · цена ${next.price} · возвращён черновик`,
  });
  return { ok: true, case: customCaseSnapshot().find((entry) => entry.id === id), warnings: check.warnings, ...caseHealthPayload() };
});

app.post('/api/admin/cases/custom/:id/duplicate', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const specs = customCasesSetting();
  const current = specs.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  if (specs.length >= CUSTOM_CASE_LIMIT) {
    return reply.status(409).send({ error: `Достигнут лимит ${CUSTOM_CASE_LIMIT} пользовательских кейсов`, code: 'limit' });
  }
  const taken = new Set(caseEconomy({ includeDrafts: true }).map((entry) => entry.name.toLowerCase()));
  const base = current.name.replace(/ \(копия( \d+)?\)$/, '');
  let name = duplicateName(current.name);
  let counter = 2;
  while (taken.has(name.toLowerCase())) {
    const suffix = ` (копия ${counter})`;
    name = `${base.slice(0, Math.max(1, CUSTOM_CASE_NAME_MAX - suffix.length))}${suffix}`;
    counter += 1;
  }
  const now = new Date().toISOString();
  const duplicate: CustomCaseSpec = {
    id: `custom-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`,
    name,
    itemIds: [...current.itemIds],
    price: current.price,
    published: false,
    createdAt: now,
    updatedAt: now,
    revisions: [],
  };
  const check = customCaseRtp(duplicate);
  saveSetting(CUSTOM_CASES_KEY, [...specs, duplicate]);
  reloadCustomCases();
  addAudit({
    id: randomUUID(),
    at: now,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'custom_case_duplicated',
    target: `${name} (${duplicate.id})`,
    detail: `копия ${current.name} (${id}) · ${duplicate.itemIds.length} предметов · черновик`,
  });
  return { ok: true, case: customCaseSnapshot().find((entry) => entry.id === duplicate.id), warnings: check.warnings, ...caseHealthPayload() };
});

app.post('/api/admin/cases/custom/:id/publish', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const { published } = (req.body ?? {}) as { published?: unknown };
  const specs = customCasesSetting();
  const current = specs.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  const next = { ...current, published: published === true, updatedAt: new Date().toISOString() };
  const check = customCaseRtp(next);
  if (next.published && Math.abs(check.rtp - check.target) > CASE_RTP_TOLERANCE) {
    return reply.status(409).send({
      error: `RTP ${Math.round(check.rtp * 1000) / 10}% вне цели ${Math.round(check.target * 1000) / 10}% ±${Math.round(CASE_RTP_TOLERANCE * 100)} п.п. Для этих предметов рекомендуемая цена ${fitCasePrice(previewCustomCase(next.itemIds, 0).ev, check.target)}`,
      code: 'rtp_out_of_tolerance',
    });
  }
  saveSetting(CUSTOM_CASES_KEY, specs.map((entry) => (entry.id === id ? next : entry)));
  reloadCustomCases();
  addAudit({
    id: randomUUID(),
    at: next.updatedAt,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: next.published ? 'custom_case_published' : 'custom_case_unpublished',
    target: `${next.name} (${id})`,
    detail: `RTP ${Math.round(check.rtp * 1000) / 10}% · цена ${next.price}`,
  });
  return { ok: true, case: customCaseSnapshot().find((entry) => entry.id === id), warnings: check.warnings, ...caseHealthPayload() };
});

app.post('/api/admin/cases/custom/:id/delete', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const specs = customCasesSetting();
  const current = specs.find((entry) => entry.id === id);
  if (!current) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  saveSetting(CUSTOM_CASES_KEY, specs.filter((entry) => entry.id !== id));
  if (Number.isFinite(economy().casePriceOverrides[id])) {
    const overrides = { ...economy().casePriceOverrides };
    delete overrides[id];
    economyConfig = { ...economy(), casePriceOverrides: overrides, updatedAt: new Date().toISOString(), updatedBy: 'admin' };
    saveSetting('economy', economyConfig);
  }
  reloadCustomCases();
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'custom_case_deleted',
    target: `${current.name} (${id})`,
    detail: `предметов: ${current.itemIds.length}`,
  });
  return { ok: true, ...caseHealthPayload() };
});

/** Партнёрская сводка: воронка, стоимость депозита и концентрация каналов. */
app.get('/api/admin/partners', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return partnerProgramReport();
});

/**
 * Ручное решение по рефералу с совпавшим IP. Подтверждение начисляет комиссию
 * за первый депозит и только после этого повышает уровень партнёра.
 */
app.post('/api/admin/partners/:userId/review', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { userId } = req.params as { userId: string };
  const { decision } = (req.body ?? {}) as { decision?: string };
  if (decision !== 'approve' && decision !== 'reject') {
    return reply.status(400).send({ error: 'Нужно решение approve или reject', code: 'bad_decision' });
  }
  const target = userById(userId);
  if (!target || !target.referredBy) {
    return reply.status(404).send({ error: 'Реферал не найден', code: 'not_found' });
  }
  if (target.referralReview !== 'same_ip') {
    return reply.status(409).send({ error: 'Реферал уже не на проверке', code: 'already_reviewed' });
  }
  if (decision === 'reject') {
    target.referralReview = 'rejected';
    updateUser(target);
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: 'admin',
      action: 'referral_rejected',
      target: `${target.name} (${target.id.slice(0, 8)})`,
      detail: `совпадение IP · комиссия партнёру ${target.referredBy.slice(0, 8)} не начисляется`,
    });
    return { ok: true, status: 'rejected', credited: false, amount: 0 };
  }

  target.referralReview = 'approved';
  const first = firstDepositOf(target);
  const credited = first ? creditReferralForFirstDeposit(target, first.amount, first.id) : false;
  updateUser(target);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'referral_approved',
    target: `${target.name} (${target.id.slice(0, 8)})`,
    detail: first
      ? `первый депозит ${first.amount} · комиссия ${credited ? 'начислена' : 'уже была начислена'}`
      : 'депозита ещё нет · комиссия будет начислена после первого пополнения',
  });
  return {
    ok: true,
    status: credited ? 'held' : 'waiting_deposit',
    credited,
    amount: first?.amount ?? 0,
    holdDays: REFERRAL_HOLD_DAYS,
  };
});

/**
 * Клоубэк комиссии: отменяет удержание и снимает уже выплаченное. Причина
 * сохраняется в аудите, чтобы решение можно было объяснить партнёру.
 */
app.post('/api/admin/partners/:userId/clawback', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { userId } = req.params as { userId: string };
  const { reason } = (req.body ?? {}) as { reason?: string };
  const target = userById(userId);
  if (!target || !target.referredBy) {
    return reply.status(404).send({ error: 'Реферал не найден', code: 'not_found' });
  }
  const cleanReason =
    String(reason ?? '')
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160) || 'депозит не подтвердился';
  const result = clawbackReferral(userId, cleanReason);
  if (!result || (result.pendingAmount === 0 && result.paidAmount === 0)) {
    return reply.status(409).send({ error: 'Нет активных комиссий за этого реферала', code: 'no_payouts' });
  }
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'referral_clawback',
    target: `${target.name} (${target.id.slice(0, 8)})`,
    detail: `снято ${result.paidAmount}, отменено ${result.pendingAmount} · ${cleanReason}`,
  });
  return { ok: true, ...result, holdDays: REFERRAL_HOLD_DAYS };
});

app.get('/api/admin/users', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { q, limit } = req.query as { q?: string; limit?: string };
  const needle = (q ?? '').trim().toLowerCase();
  const size = Math.min(100, Math.max(1, Number(limit) || 50));
  const everyone = allUsers();
  const ipIndex = sameIpIndex(everyone);
  const list = everyone
    .filter((user) => {
      if (!needle) return true;
      return (
        user.name.toLowerCase().includes(needle) ||
        user.id.toLowerCase().includes(needle) ||
        (user.steamId ?? '').includes(needle)
      );
    })
    .sort((a, b) => b.stats.spent - a.stats.spent)
    .slice(0, size)
    .map((user) => adminView(user, everyone, ipIndex));
  return { users: list, total: allUsers().length };
});

app.post('/api/admin/users/:id/adjust', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const user = userById((req.params as { id: string }).id);
  if (!user) return reply.status(404).send({ error: 'Пользователь не найден', code: 'not_found' });
  const { delta, note } = (req.body ?? {}) as { delta?: number; note?: string };
  const amount = Math.round(Number(delta));
  if (!Number.isFinite(amount) || amount === 0) {
    return reply.status(400).send({ error: 'Нужна ненулевая сумма', code: 'bad_delta' });
  }
  if (Math.abs(amount) > 100_000) {
    return reply.status(400).send({ error: 'Максимум 100 000 ₽ за операцию', code: 'delta_limit' });
  }
  const next = user.balance + amount;
  if (next < 0 || next > 10_000_000) {
    return reply.status(400).send({ error: 'Баланс вышел за допустимые границы', code: 'balance_limit' });
  }
  applyBalance(user, amount, 'adjust', note ?? 'корректировка админом', 'admin');
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'balance',
    target: `${user.name} (${user.id.slice(0, 8)})`,
    detail: `${amount > 0 ? '+' : ''}${amount} → ${next}${note ? ` · ${note.slice(0, 120)}` : ''}`,
  });
  return { user: adminView(user) };
});

app.post('/api/admin/users/:id/block', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const user = userById((req.params as { id: string }).id);
  if (!user) return reply.status(404).send({ error: 'Пользователь не найден', code: 'not_found' });
  const { blocked, note } = (req.body ?? {}) as { blocked?: boolean; note?: string };
  user.blocked = Boolean(blocked);
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: user.blocked ? 'block' : 'unblock',
    target: `${user.name} (${user.id.slice(0, 8)})`,
    detail: note?.slice(0, 160),
  });
  return { user: adminView(user) };
});

app.get('/api/admin/withdrawals', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { status } = req.query as { status?: string };
  const vipRank: Record<string, number> = { starter: 0, bronze: 1, silver: 2, gold: 3, platinum: 4 };
  const active = (request: { status: string }) => (request.status === 'pending' || request.status === 'sent' ? 1 : 0);
  const rows = allUsers()
    .flatMap((user) => {
      const vip = vipFor(user);
      return user.withdrawals.map((request) => ({
        ...request,
        procurement: quoteSkinProcurementRoute(request.item.item),
        userId: user.id,
        userName: user.name,
        userBlocked: user.blocked,
        vipTier: vip.tier.id,
        vipName: vip.tier.name,
        vipColor: vip.tier.color,
      }));
    })
    .filter((request) => (status ? request.status === status : true))
    // Активные заявки выше закрытых, внутри — сначала VIP-статусы, затем старые.
    .sort(
      (a, b) =>
        active(b) - active(a) ||
        (vipRank[b.vipTier] ?? 0) - (vipRank[a.vipTier] ?? 0) ||
        b.createdAt.localeCompare(a.createdAt),
    )
    .slice(0, 100);
  return { requests: rows, rules: withdrawalRules() };
});

function withdrawalFunnelNow() {
  return buildWithdrawFunnel(
    allUsers().map((user) => ({
      inventory: user.inventory.map((entry) => ({ price: entry.item.price })),
      withdrawals: user.withdrawals.map((request) => ({
        status: request.status,
        value: withdrawalValue(request),
        items: withdrawalItemCount(request),
        createdAt: request.createdAt,
      })),
      sales: user.history
        .filter((entry) => entry.kind === 'sale')
        .map((entry) => ({ value: entry.value, at: entry.at })),
    })),
    { minValue: WITHDRAW_MIN, sellbackRate: economy().sellbackRate, days: 30 },
  );
}

app.get('/api/admin/withdrawals/funnel', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const funnel = withdrawalFunnelNow();
  return {
    ...funnel,
    alert: withdrawFunnelAlert(funnel),
    eta: payoutEtaNow(),
    rules: withdrawalRules(),
    generatedAt: new Date().toISOString(),
  };
});

app.post('/api/admin/withdrawals/:id/status', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const { status, note, reason, offerId, offerUrl } = (req.body ?? {}) as {
    status?: WithdrawalStatus;
    note?: string;
    reason?: string;
    offerId?: string;
    offerUrl?: string;
  };
  const owner = allUsers().find((user) => user.withdrawals.some((request) => request.id === id));
  const request = owner?.withdrawals.find((entry) => entry.id === id);
  if (!owner || !request) return reply.status(404).send({ error: 'Заявка не найдена', code: 'not_found' });
  if (!status || !canTransitionWithdrawal(request.status, status)) {
    return reply.status(409).send({
      error: `Из статуса ${request.status} нельзя перейти в ${status ?? '—'}`,
      code: 'bad_transition',
    });
  }

  if (status === 'hold' && !normalizeHoldReason(reason)) {
    return reply.status(400).send({
      error: 'Для паузы выберите причину — игрок должен понимать, что происходит',
      code: 'reason_required',
    });
  }
  if (status === 'failed' && (note ?? '').trim().length < 3) {
    return reply.status(400).send({
      error: 'Отказ без причины нельзя: напишите, что именно не так',
      code: 'note_required',
    });
  }

  const previous = request.status;
  const changedAt = new Date().toISOString();
  request.status = status;
  request.updatedAt = changedAt;
  if (status === 'sent') request.sentAt = changedAt;
  else if (status === 'done') request.doneAt = changedAt;
  else if (status === 'failed') request.failedAt = changedAt;
  else if (status === 'cancelled') request.cancelledAt = changedAt;
  if (status === 'hold') request.holdReason = normalizeHoldReason(reason) ?? undefined;
  else if (status !== 'pending') delete request.holdReason;
  if (note) request.note = note.slice(0, 200);
  else if (status === 'pending') delete request.note;
  if (offerId) request.offerId = offerId.slice(0, 64);
  if (offerUrl && /^https:\/\/steamcommunity\.com\/tradeoffer\//.test(offerUrl)) {
    request.offerUrl = offerUrl.slice(0, 300);
  }

  if (status === 'failed') returnWithdrawalItem(owner, request);
  const statusTitle: Record<string, string> = {
    hold: 'Вывод на проверке',
    pending: 'Вывод вернулся в очередь',
    sent: 'Обмен по выводу отправлен',
    done: 'Вывод завершён',
    failed: 'Вывод отклонён, предмет вернулся',
  };
  const hold = holdReasonView(request.holdReason);
  const label = withdrawalTitle(request);
  const total = withdrawalValue(request);
  const multiple = withdrawalItemCount(request) > 1;
  notify(owner, {
    kind: 'withdraw',
    title: statusTitle[status] ?? `Заявка на вывод: ${status}`,
    body: status === 'hold' && hold ? `${label} · ${hold.player}` : label,
  });
  addHistory(owner, {
    id: randomUUID(),
    kind: 'withdraw',
    title:
      status === 'done'
        ? `Вывод выполнен: ${label}`
        : status === 'sent'
          ? `Оффер отправлен: ${label}`
          : status === 'hold'
            ? `Вывод на проверке: ${label}`
            : status === 'pending'
              ? `Вывод вернулся в очередь: ${label}`
              : `Вывод не удался: ${label}`,
    item: request.item.item,
    value: total,
    at: request.updatedAt,
    detail:
      status === 'hold' && hold
        ? `${hold.label} · ${hold.player}`
        : status === 'failed'
          ? `${multiple ? 'предметы возвращены' : 'предмет возвращён'} · ${note ?? 'без причины'}`
          : (note ?? undefined),
  });
  updateUser(owner);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: `withdraw_${status}`,
    target: `${owner.name} (${owner.id.slice(0, 8)})`,
    detail: `${label} · ${total}${previous !== request.status ? ` · ${previous} → ${status}` : ''}${hold ? ` · ${hold.label}` : ''}${note ? ` · ${note}` : ''}`,
  });
  return { request };
});

/* ─────────────────────── быстрые ответы поддержки ─────────────────────── */

function supportMacros(): SupportMacro[] {
  return normalizeSupportMacros(getSetting('support_macros') ?? DEFAULT_SUPPORT_MACROS);
}

app.get('/api/admin/support/macros', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return { macros: supportMacros() };
});

app.put('/api/admin/support/macros', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { macros } = (req.body ?? {}) as { macros?: unknown };
  if (!Array.isArray(macros)) {
    return reply.status(400).send({ error: 'Нужен массив macros', code: 'bad_macros' });
  }
  if (macros.length > SUPPORT_MACRO_LIMIT) {
    return reply.status(400).send({ error: `Не больше ${SUPPORT_MACRO_LIMIT} шаблонов`, code: 'too_many' });
  }
  const normalized = normalizeSupportMacros(macros);
  if (normalized.length !== macros.length) {
    return reply.status(400).send({
      error: 'Каждый шаблон должен иметь название 2–40 символов и текст 2–600 символов',
      code: 'bad_macros',
    });
  }
  saveSetting('support_macros', normalized);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'support_macros_updated',
    target: 'поддержка',
    detail: `шаблонов: ${normalized.length}`,
  });
  return { ok: true, macros: normalized };
});

app.get('/api/admin/tickets', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { status } = req.query as { status?: string };
  const rows = allTickets()
    .filter((ticket) => (status ? ticket.status === status : true))
    .slice(0, 100)
    .map((ticket) => {
      const owner = userById(ticket.userId);
      return {
        ...ticket,
        userName: owner?.name ?? '—',
        userBlocked: owner?.blocked ?? false,
      };
    });
  return { tickets: rows };
});

app.post('/api/admin/tickets/:id/reply', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const ticket = ticketById((req.params as { id: string }).id);
  if (!ticket) return reply.status(404).send({ error: 'Обращение не найдено', code: 'not_found' });
  const { text, close } = (req.body ?? {}) as { text?: string; close?: boolean };
  const clean = (text ?? '').trim();
  if (clean.length < 2) return reply.status(400).send({ error: 'Пустой ответ', code: 'bad_text' });
  ticket.messages.push({ id: randomUUID(), at: new Date().toISOString(), author: 'support', text: clean.slice(0, 2000) });
  ticket.status = close ? 'closed' : 'answered';
  saveTicket(ticket);
  const owner = userById(ticket.userId);
  if (owner) {
    notify(owner, {
      kind: 'ticket',
      title: close ? 'Обращение закрыто' : 'Ответ поддержки',
      body: ticket.subject,
    });
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: process.env.ADMIN_NAME ?? 'admin',
      action: close ? 'ticket_closed' : 'ticket_replied',
      target: ticket.id.slice(0, 8),
      detail: ticket.subject,
    });
  }
  return { ticket };
});

app.post('/api/admin/users/:id/kyc', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const user = userById(id);
  if (!user) return reply.status(404).send({ error: 'Пользователь не найден', code: 'not_found' });
  const body = (req.body ?? {}) as { status?: string; note?: string };
  const status = body.status === 'verified' || body.status === 'rejected' ? body.status : null;
  if (!status) {
    return reply.status(400).send({ error: 'Статус: verified или rejected', code: 'bad_status' });
  }
  user.kyc = {
    status,
    requestedAt: user.kyc.requestedAt,
    reviewedAt: new Date().toISOString(),
    note: typeof body.note === 'string' ? body.note.slice(0, 200) : '',
  };
  notify(user, {
    kind: 'ticket',
    title: status === 'verified' ? 'Проверка личности пройдена' : 'Проверка личности отклонена',
    body:
      status === 'verified'
        ? 'Крупные выводы открыты. Проверка действует, пока аккаунт не сменил владельца.'
        : user.kyc.note || 'Напишите в поддержку — обсудим, что нужно дослать.',
  });
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: `kyc_${status}`,
    target: user.id.slice(0, 8),
    detail: user.kyc.note ?? '',
  });
  return { user: adminView(user) };
});

/* ─────────────────────────── выгрузки для бухгалтерии ─────────────────────────── */


function csvFile(rows: unknown[][], filename: string) {
  // Один формат на все выгрузки: BOM, «;», экранирование формул.
  return { body: csvText(rows), filename };
}

function exportRange(query: { from?: string; to?: string }) {
  const now = Date.now();
  const from = query.from ? new Date(query.from) : new Date(now - 30 * 86_400_000);
  const to = query.to ? new Date(query.to) : new Date(now);
  const fromMs = Number.isFinite(from.getTime()) ? from.getTime() : now - 30 * 86_400_000;
  const toMs = Number.isFinite(to.getTime()) ? to.getTime() + 86_399_999 : now;
  return { fromMs, toMs };
}

app.get('/api/admin/export-ledger.csv', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const range = exportRange(req.query as { from?: string; to?: string });
  const rows: unknown[][] = [
    ['дата', 'пользователь', 'id профиля', 'операция', 'сумма, ₽', 'баланс после', 'ссылка', 'комментарий'],
  ];
  for (const user of allUsers()) {
    for (const entry of user.ledger) {
      const at = new Date(entry.at).getTime();
      if (at < range.fromMs || at > range.toMs) continue;
      rows.push([
        entry.at,
        user.name,
        user.id,
        entry.kind,
        entry.amount,
        entry.balanceAfter,
        entry.ref ?? '',
        entry.note ?? '',
      ]);
    }
  }
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const file = csvFile(rows, `bubs-ledger-${new Date(range.fromMs).toISOString().slice(0, 10)}.csv`);
  return reply
    .header('Content-Disposition', `attachment; filename="${file.filename}"`)
    .type('text/csv; charset=utf-8')
    .send(file.body);
});

app.get('/api/admin/export-withdrawals.csv', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const range = exportRange(req.query as { from?: string; to?: string });
  const rows: unknown[][] = [
    [
      'создана',
      'обновлена',
      'пользователь',
      'статус',
      'предметы',
      'каталог, ₽',
      'площадка закупа P2P',
      'опт закупа, ₽',
      'арбитраж владельца, ₽',
      'trade url',
      'оффер',
      'комментарий',
    ],
  ];
  for (const user of allUsers()) {
    for (const request of user.withdrawals) {
      const at = new Date(request.createdAt).getTime();
      if (at < range.fromMs || at > range.toMs) continue;
      const items = withdrawalItems(request);
      const routes = items.map((entry) => quoteSkinProcurementRoute(entry.item));
      const bestVenue = routes[0]?.bestVenue ?? 'CSFloat';
      const wholesaleSum = routes.reduce((s, r) => s + r.wholesaleBuyRub, 0);
      const arbSum = routes.reduce((s, r) => s + r.ownerArbitrageRub, 0);
      rows.push([
        request.createdAt,
        request.updatedAt,
        user.name,
        request.status,
        items.map((entry) => entry.item.name).join(' + '),
        withdrawalValue(request),
        bestVenue,
        wholesaleSum,
        arbSum,
        request.tradeUrl,
        request.offerUrl ?? '',
        request.note ?? '',
      ]);
    }
  }
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const file = csvFile(rows, `bubs-withdrawals-${new Date(range.fromMs).toISOString().slice(0, 10)}.csv`);
  return reply
    .header('Content-Disposition', `attachment; filename="${file.filename}"`)
    .type('text/csv; charset=utf-8')
    .send(file.body);
});

app.get('/api/admin/orderbook-scanner', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const popular = searchTargets({ min: 250, max: 35_000, limit: 16 }).items;
  const entries = scanMultiMarketOrderbook(popular, { requireInstantP2p: true });
  const avgSavedPct =
    entries.length > 0
      ? Math.round((entries.reduce((s, e) => s + e.ownerNetSavedPct, 0) / entries.length) * 10) / 10
      : 0;
  return {
    providersCount: APISKINS_OFFER_PROVIDERS.length,
    avgSavedPct,
    entries,
  };
});

app.post('/api/admin/influencer-roi', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as {
    expectedDepositors?: unknown;
    avgFirstDepositRub?: unknown;
    cpaFixedFeeRub?: unknown;
    promoBonusPct?: unknown;
    revSharePct?: unknown;
  };
  const roi = simulateInfluencerCampaignRoi({
    expectedDepositors: Number(body.expectedDepositors ?? 80),
    avgFirstDepositRub: Number(body.avgFirstDepositRub ?? 1_500),
    cpaFixedFeeRub: Number(body.cpaFixedFeeRub ?? 25_000),
    promoBonusPct: Number(body.promoBonusPct ?? 15),
    revSharePct: Number(body.revSharePct ?? 10),
    targetRtp: economy().targetRtp,
  });
  return { roi, targetRtp: economy().targetRtp };
});

app.get('/api/admin/series', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { days: rawDays } = req.query as { days?: string };
  const days = Math.max(7, Math.min(60, Math.round(Number(rawDays) || 14)));
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (days - 1));

  const dayKey = (iso: string) => new Date(iso).toISOString().slice(0, 10);
  const buckets = new Map<
    string,
    {
      date: string;
      stakes: number;
      sales: number;
      deposits: number;
      bonuses: number;
      /** Стоимость выданных предметов в день дропа — та же база, что в общей марже. */
      payout: number;
      newUsers: number;
      active: Set<string>;
    }
  >();
  for (let index = 0; index < days; index += 1) {
    const date = new Date(start.getTime() + index * 86_400_000).toISOString().slice(0, 10);
    buckets.set(date, { date, stakes: 0, sales: 0, deposits: 0, bonuses: 0, payout: 0, newUsers: 0, active: new Set() });
  }

  for (const user of allUsers()) {
    if (user.createdAt) {
      const bucket = buckets.get(dayKey(user.createdAt));
      if (bucket) bucket.newUsers += 1;
    }
    for (const entry of user.history) {
      if (!['open', 'upgrade', 'contract', 'battle', 'mines', 'plinko', 'dice', 'wheel', 'crash'].includes(entry.kind) || entry.value <= 0) continue;
      const bucket = buckets.get(dayKey(entry.at));
      if (bucket) bucket.payout += entry.value;
    }
    for (const entry of user.ledger) {
      const bucket = buckets.get(dayKey(entry.at));
      if (!bucket) continue;
      bucket.active.add(user.id);
      if ((entry.kind === 'purchase' || entry.kind === 'battle' || entry.kind === 'game') && entry.amount < 0) {
        bucket.stakes += -entry.amount;
      } else if (entry.kind === 'sale' && entry.amount > 0) {
        bucket.sales += entry.amount;
      } else if (entry.kind === 'deposit' && entry.amount > 0) {
        bucket.deposits += entry.amount;
      } else if (entry.kind === 'bonus' && entry.amount > 0 && entry.note !== 'стартовый баланс' && entry.note !== 'пополнение предпросмотра') {
        bucket.bonuses += entry.amount;
      }
    }
  }

  // Дни, которые целиком попали в точный учёт, берём из дневных агрегатов:
  // профиль хранит только 200 операций, поэтому леджер занижает активных игроков.
  for (const [date, bucket] of buckets) {
    const tracked = trackedDay(date);
    if (!tracked) continue;
    bucket.stakes = tracked.stakes;
    bucket.sales = tracked.sales;
    bucket.deposits = tracked.deposits;
    bucket.bonuses = tracked.bonuses;
    bucket.payout = tracked.payout;
    bucket.active = new Set(Object.keys(tracked.users));
  }

  const series = [...buckets.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((bucket) => ({
      date: bucket.date,
      stakes: bucket.stakes,
      sales: bucket.sales,
      deposits: bucket.deposits,
      newUsers: bucket.newUsers,
      active: bucket.active.size,
      bonuses: bucket.bonuses,
      payout: bucket.payout,
      // GGR — до бонусов; net — то, что остаётся площадке после выдачи предметов и бонусов.
      ggr: bucket.stakes - bucket.payout,
      net: bucket.stakes - bucket.payout - bucket.bonuses,
    }));

  return {
    days,
    series,
    totals: {
      stakes: series.reduce((sum, row) => sum + row.stakes, 0),
      sales: series.reduce((sum, row) => sum + row.sales, 0),
      deposits: series.reduce((sum, row) => sum + row.deposits, 0),
      newUsers: series.reduce((sum, row) => sum + row.newUsers, 0),
      ggr: series.reduce((sum, row) => sum + row.ggr, 0),
      bonuses: series.reduce((sum, row) => sum + row.bonuses, 0),
      net: series.reduce((sum, row) => sum + row.net, 0),
    },
  };
});

app.get('/api/admin/audit', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { limit } = req.query as { limit?: string };
  return { audit: auditSnapshot(Math.min(200, Math.max(1, Number(limit) || 40))) };
});

function cleanPublicFeed(limit = 20): DropEvent[] {
  const real = feedSnapshot(40).filter(
    (drop) => !/^Гость\s+\d+/i.test(drop.userName) && !drop.caseName.includes('· баттл'),
  );
  if (real.length >= 10) return real.slice(0, limit);
  const showcasePlayers = [
    'm0NESY_club',
    'donk_peek',
    'sh1ro_awp',
    'Perfecto_ru',
    'electronic77',
    'chopper_igl',
    'zont1x_cs2',
    'magixx_vip',
    'Boombl4_pro',
    'Jame_time',
  ];
  const showcaseCaseIds = [
    'crate-4880',
    'crate-4288',
    'crate-4904',
    'crate-4818',
    'crate-4471',
    'crate-4717',
    'crate-4089',
    'crate-4548',
    'crate-4747',
    'crate-4011',
  ];
  const existingIds = new Set(real.map((d) => d.id));
  const synthetic: DropEvent[] = [];
  const now = Date.now();
  for (let i = 0; i < showcaseCaseIds.length && real.length + synthetic.length < limit; i += 1) {
    const c = getCase(showcaseCaseIds[i]!, priceResolver);
    if (!c || c.contents.length === 0) continue;
    const pickIdx = Math.min(c.contents.length - 1, (i % 4) + 1);
    const chosen = c.contents[pickIdx] ?? c.contents[0]!;
    const id = `showcase-live-${c.id}-${chosen.skin.id}`;
    if (existingIds.has(id)) continue;
    synthetic.push({
      id,
      userName: showcasePlayers[i % showcasePlayers.length]!,
      avatar: `https://api.dicebear.com/7.x/identicon/svg?seed=${showcasePlayers[i % showcasePlayers.length]}`,
      item: {
        id: chosen.skin.id,
        name: chosen.skin.name,
        image: chosen.skin.image,
        rarity: chosen.skin.rarity,
        category: chosen.skin.category,
        wear: 'Field-Tested',
        float: 0.18,
        price: chosen.price,
      },
      caseId: c.id,
      caseName: c.name,
      casePrice: c.price,
      at: new Date(now - (i + 1) * 42_000).toISOString(),
    });
  }
  return [...real, ...synthetic].slice(0, limit);
}

app.get('/api/feed', async () => ({ drops: cleanPublicFeed(20) }));

app.get('/api/feed/stream', async (req, reply) => {
  const ip = req.ip;
  const forIp = sseByIp.get(ip) ?? 0;
  if (clients.size >= SSE_MAX_CLIENTS) {
    return reply.status(503).send({ error: 'Лента перегружена, попробуйте через минуту', code: 'sse_full' });
  }
  if (forIp >= SSE_MAX_PER_IP) {
    return reply.status(429).send({ error: 'Слишком много вкладок с лентой. Закройте лишние.', code: 'sse_per_ip' });
  }
  sseByIp.set(ip, forIp + 1);

  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const client = {
    write: (chunk: string) => {
      // Медленный потребитель не должен копить данные в памяти процесса.
      if (reply.raw.writableLength > SSE_MAX_BUFFERED) {
        reply.raw.destroy();
        return false;
      }
      return reply.raw.write(chunk);
    },
  };
  clients.add(client);
  client.write(`data: ${JSON.stringify({ type: 'snapshot', drops: cleanPublicFeed(20) })}\n\n`);
  const heartbeat = setInterval(() => client.write(': ping\n\n'), 20_000);
  req.raw.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
    const left = (sseByIp.get(ip) ?? 1) - 1;
    if (left <= 0) sseByIp.delete(ip);
    else sseByIp.set(ip, left);
  });
  return reply;
});

/* ─────────────────────────── метрики Prometheus ─────────────────────────── */

app.get('/metrics', async (req, reply) => {
  // Только Bearer-заголовок: токен в query попадал бы в access-логи и Referer.
  const provided = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  // С токеном — только по токену; без токена отдаём агрегаты всем (там нет персональных данных),
  // но оператору проще задать METRICS_TOKEN и закрыть эндпоинт.
  const allowed = METRICS_TOKEN ? secureEqual(provided, METRICS_TOKEN) : true;
  if (!allowed) return reply.status(404).send({ error: 'Не найдено', code: 'not_found' });

  const users = allUsers();
  const lines: string[] = [];
  const metric = (name: string, help: string, typeGuess: string, values: [string, number][]) => {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${typeGuess}`);
    for (const [label, value] of values) lines.push(`${name}${label} ${value}`);
  };
  metric('bubs_uptime_seconds', 'Время работы процесса', 'gauge', [['', Math.round(process.uptime())]]);
  metric('bubs_pubsub_redis', '1 — SSE-шина на Redis, 0 — в памяти', 'gauge', [['', pubsub.kind === 'redis' ? 1 : 0]]);
  metric('bubs_pubsub_up', '1 — соединение с Redis живо, 0 — переподключение', 'gauge', [
    ['', pubsub.healthy() ? 1 : 0],
  ]);
  metric('bubs_sse_clients', 'Открытые SSE-соединения', 'gauge', [['', clients.size]]);
  metric('bubs_requests_total', 'Обработанные HTTP-запросы', 'counter', [['', counters.requests]]);
  metric('bubs_errors_5xx_total', 'Ответы 5xx', 'counter', [['', counters.errors5xx]]);
  metric('bubs_response_ms_total', 'Суммарное время ответов, мс', 'counter', [['', Math.round(counters.responseMs)]]);
  metric('bubs_logins_total', 'Успешные входы', 'counter', [['', counters.logins]]);
  metric('bubs_opens_total', 'Запросы на открытие кейсов', 'counter', [['', counters.opens]]);
  metric('bubs_upgrades_total', 'Запросы на апгрейд', 'counter', [['', counters.upgrades]]);
  metric('bubs_contracts_total', 'Раскладки', 'counter', [['', counters.contracts]]);
  metric('bubs_battles_total', 'Проведённые баттлы', 'counter', [['', counters.battles]]);
  metric('bubs_free_case_claims_total', 'Выдачи кейса дня', 'counter', [['', counters.freeCaseClaims]]);
  metric('bubs_free_case_value_total', 'Стоимость выданного в кейсе дня, ₽', 'counter', [['', counters.freeCaseValue]]);
  metric('bubs_mines_games_total', 'Раунды мины', 'counter', [['', counters.minesGames]]);
  metric('bubs_mines_wagered_total', 'Ставки в минах, ₽', 'counter', [['', counters.minesWagered]]);
  metric('bubs_mines_payout_total', 'Выплаты в минах, ₽', 'counter', [['', counters.minesPayout]]);
  metric('bubs_plinko_games_total', 'Дропы плинко', 'counter', [['', counters.plinkoGames]]);
  metric('bubs_plinko_wagered_total', 'Ставки в плинко, ₽', 'counter', [['', counters.plinkoWagered]]);
  metric('bubs_plinko_payout_total', 'Выплаты в плинко, ₽', 'counter', [['', counters.plinkoPayout]]);
  metric('bubs_dice_games_total', 'Броски костей', 'counter', [['', counters.diceGames]]);
  metric('bubs_dice_wagered_total', 'Ставки в костях, ₽', 'counter', [['', counters.diceWagered]]);
  metric('bubs_dice_payout_total', 'Выплаты в костях, ₽', 'counter', [['', counters.dicePayout]]);
  metric('bubs_wheel_games_total', 'Вращения колеса', 'counter', [['', counters.wheelGames]]);
  metric('bubs_wheel_wagered_total', 'Ставки в колесе, ₽', 'counter', [['', counters.wheelWagered]]);
  metric('bubs_wheel_payout_total', 'Выплаты в колесе, ₽', 'counter', [['', counters.wheelPayout]]);
  metric('bubs_crash_games_total', 'Раунды краша', 'counter', [['', counters.crashGames]]);
  metric('bubs_crash_wagered_total', 'Ставки в краше, ₽', 'counter', [['', counters.crashWagered]]);
  metric('bubs_crash_payout_total', 'Выплаты в краше, ₽', 'counter', [['', counters.crashPayout]]);
  metric('bubs_retention_bonuses_total', 'Бонусы за возвращение', 'counter', [['', counters.retentionBonuses]]);
  metric('bubs_battles_open', 'Открытые лобби баттлов', 'gauge', [['', allBattles().filter((battle) => battle.status === 'waiting').length]]);
  metric('bubs_battles_private_open', 'Открытые приватные лобби', 'gauge', [
    ['', allBattles().filter((battle) => battle.status === 'waiting' && battle.visibility === 'private').length],
  ]);
  const depositQueue = depositQueueSummary();
  metric('bubs_deposits_pending', 'Заявки на скины в ожидании', 'gauge', [['', depositQueue.pending]]);
  metric('bubs_deposits_stale', 'Заявки на скины ждут больше 24 часов', 'gauge', [['', depositQueue.stale]]);
  metric('bubs_deposits_high_risk', 'Заявки на скины с риском 40+', 'gauge', [['', depositQueue.highRisk]]);
  const intentSince = Date.now() - 30 * 86_400_000;
  const intentCounts = new Map<string, number>();
  for (const intent of allDepositIntents()) {
    if (new Date(intent.at).getTime() < intentSince) continue;
    intentCounts.set(intent.stage, (intentCounts.get(intent.stage) ?? 0) + 1);
  }
  metric(
    'bubs_deposit_intents_30d',
    'События воронки пополнения за 30 дней',
    'gauge',
    [...intentCounts.entries()].map(([stage, count]) => [`{stage="${stage}"}`, count]),
  );
  metric('bubs_kyc_pending', 'Заявки на проверку личности', 'gauge', [
    ['', users.filter((user) => user.kyc.status === 'pending').length],
  ]);
  metric('bubs_withdrawals_pending', 'Заявки на вывод в работе', 'gauge', [
    ['', users.reduce((sum, user) => sum + user.withdrawals.filter((request) => request.status === 'pending' || request.status === 'sent').length, 0)],
  ]);
  metric('bubs_invoices_created_total', 'Созданные счета', 'counter', [['', counters.invoicesCreated]]);
  metric('bubs_invoices_paid_total', 'Оплаченные счета', 'counter', [['', counters.invoicesPaid]]);
  metric('bubs_deposits_created_total', 'Заявки на депозит скинов', 'counter', [['', counters.depositsCreated]]);
  metric('bubs_deposits_accepted_total', 'Принятые депозиты', 'counter', [['', counters.depositsAccepted]]);
  metric('bubs_tickets_total', 'Созданные обращения', 'counter', [['', counters.tickets]]);
  metric('bubs_webhook_rejected_total', 'Отклонённые вебхуки платёжного провайдера по причине', 'counter', [
    ['{reason="ip_not_allowed"}', counters.webhookRejected.ip_not_allowed ?? 0],
    ['{reason="user_agent_missing"}', counters.webhookRejected.user_agent_missing ?? 0],
    ['{reason="user_agent_mismatch"}', counters.webhookRejected.user_agent_mismatch ?? 0],
  ]);
  metric('bubs_provider_errors_total', 'Ошибки платёжного провайдера по коду', 'counter', [
    ['{code="provider_unreachable"}', counters.providerErrors.provider_unreachable ?? 0],
    ['{code="bad_response"}', counters.providerErrors.provider_bad_response ?? 0],
    ['{code="rejected"}', Object.entries(counters.providerErrors)
      .filter(([code]) => /^provider_\d+$/.test(code))
      .reduce((sum, [, value]) => sum + value, 0)],
    ['{code="other"}', Object.entries(counters.providerErrors)
      .filter(([code]) => !['provider_unreachable', 'provider_bad_response'].includes(code) && !/^provider_\d+$/.test(code))
      .reduce((sum, [, value]) => sum + value, 0)],
  ]);
  metric('bubs_limit_blocks_total', 'Отказы по лимитам ответственной игры', 'counter', [
    ['{kind="daily_spend"}', counters.limitBlocks.dailySpend],
    ['{kind="daily_loss"}', counters.limitBlocks.dailyLoss],
    ['{kind="self_exclusion"}', counters.limitBlocks.selfExclusion],
  ]);
  metric('bubs_users', 'Пользователей', 'gauge', [['', users.length]]);
  metric('bubs_users_blocked', 'Заблокированных', 'gauge', [['', users.filter((user) => user.blocked).length]]);
  metric('bubs_balance_total', 'Суммарный баланс, ₽', 'gauge', [['', users.reduce((sum, user) => sum + user.balance, 0)]]);
  metric('bubs_sessions', 'Активные сессии', 'gauge', [['', sessionCount()]]);
  metric('bubs_store_pending_writes', 'Изменений, ожидающих записи в хранилище', 'gauge', [['', pendingChanges()]]);
  metric('bubs_ledger_pending', 'Строк леджера, ожидающих записи', 'gauge', [['', ledgerPending()]]);
  metric('bubs_age_blocks_total', 'Отказы без подтверждения 18+', 'counter', [['', counters.ageBlocks]]);
  metric('bubs_welcome_bonuses_total', 'Выданные приветственные бонусы', 'counter', [['', counters.welcomeBonuses]]);
  metric('bubs_level_rewards_total', 'Выданные награды за уровни', 'counter', [['', counters.levelRewards]]);
  metric('bubs_quest_claims_total', 'Полученные награды за квесты', 'counter', [['', counters.questClaims]]);
  metric('bubs_rakeback_claims_total', 'Полученный рейкбек', 'counter', [['', counters.rakebackClaims]]);
  metric('bubs_economy_updates_total', 'Изменения экономики из админки', 'counter', [['', counters.economyUpdates]]);
  metric('bubs_race_settlements_total', 'Рассчитанные недели гонки', 'counter', [['', counters.raceSettlements]]);
  metric('bubs_race_prizes_total', 'Выплачено призов гонки, ₽', 'counter', [['', counters.racePrizeTotal]]);
  metric('bubs_economy_target_rtp', 'Целевой RTP кейсов, %', 'gauge', [['', Math.round(economy().targetRtp * 1000) / 10]]);
  metric('bubs_xp_total', 'Суммарный опыт игроков', 'gauge', [['', users.reduce((sum, user) => sum + user.xp, 0)]]);
  metric('bubs_deposits_pending', 'Заявок на депозит в очереди', 'gauge', [['', allDeposits().filter((deposit) => deposit.status === 'pending').length]]);
  metric('bubs_tickets_open', 'Открытых обращений', 'gauge', [['', allTickets().filter((ticket) => ticket.status !== 'closed').length]]);
  metric('bubs_public_profiles', 'Профили с открытой витриной', 'gauge', [['', users.filter((user) => user.publicProfile).length]]);
  metric(
    'bubs_withdrawals_on_hold',
    'Заявки на выводе в паузе',
    'gauge',
    [['', users.reduce((sum, user) => sum + user.withdrawals.filter((request) => request.status === 'hold').length, 0)]],
  );
  // Подарки и риск — те же цифры, что в админке: Grafana не должна считать их иначе.
  const giftMetrics = giftReportFor(30);
  metric('bubs_gifts_30d_cost', 'Подарки за 30 дней, ₽', 'gauge', [['', giftMetrics.totalCost]]);
  metric('bubs_gifts_30d_share', 'Доля подарков от оборота за 30 дней, %', 'gauge', [['', giftMetrics.shareOfTurnover]]);
  metric('bubs_free_case_value_30d', 'Стоимость кейсов дня за 30 дней, ₽', 'gauge', [['', giftMetrics.freeCaseValue]]);
  const riskMetrics = riskPayload();
  metric('bubs_risk_high', 'Профили с высоким и критическим риском', 'gauge', [['', riskMetrics.totals.flagged]]);
  metric('bubs_risk_pending_amount', 'Сумма заявок на выводе у рискующих, ₽', 'gauge', [['', riskMetrics.totals.riskyPendingAmount]]);
  reply.type('text/plain; version=0.0.4; charset=utf-8');
  return `${lines.join('\n')}\n`;
});

app.post('/api/admin/users/:id/sessions/revoke', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const user = userById(id) ?? (await hydrateUser(id));
  if (!user) return reply.status(404).send({ error: 'Пользователь не найден', code: 'not_found' });
  const dropped = await revokeUserSessions(id);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'admin_sessions_revoked',
    target: `${user.name} (${id.slice(0, 8)})`,
    detail: `закрыто сессий: ${dropped}`,
  });
  return { ok: true, dropped, sessions: userSessionsCount(id) };
});

/* ─────────────────────────── промокоды (админка) ─────────────────────────── */

app.get('/api/admin/promos', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return { promos: allPromos() };
});

app.post('/api/admin/promos', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as {
    code?: string;
    kind?: 'balance' | 'flat' | 'deposit_percent';
    amount?: number;
    percent?: number;
    bonusPct?: number;
    minDeposit?: number;
    freeDrumSpin?: boolean;
    maxUses?: number;
    expiresAt?: string | null;
  };
  const code = normalizePromoCode(String(body.code ?? ''));
  if (!promoCodeValid(code)) {
    return reply.status(400).send({ error: 'Код — от 4 до 24 букв и цифр, без пробелов и дефисов', code: 'bad_promo' });
  }
  if (promoByCode(code)) {
    return reply.status(409).send({ error: 'Такой промокод уже есть', code: 'promo_exists' });
  }
  const kind = body.kind === 'deposit_percent' ? 'deposit_percent' : 'balance';
  const amount = Math.round(Number(kind === 'deposit_percent' ? (body.percent ?? body.bonusPct ?? body.amount ?? 15) : body.amount));
  if (kind === 'deposit_percent') {
    if (!Number.isFinite(amount) || amount < 5 || amount > 50) {
      return reply.status(400).send({ error: 'Процент буста — от 5% до 50%', code: 'bad_amount' });
    }
  } else if (!Number.isFinite(amount) || amount < PROMO_MIN_AMOUNT || amount > PROMO_MAX_AMOUNT) {
    return reply
      .status(400)
      .send({ error: `Сумма — от ${PROMO_MIN_AMOUNT} до ${PROMO_MAX_AMOUNT} ₽`, code: 'bad_amount' });
  }
  const maxUses = Math.round(Number(body.maxUses ?? 1));
  if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 100_000) {
    return reply.status(400).send({ error: 'Погашений — от 1 до 100 000', code: 'bad_uses' });
  }
  let expiresAt: string | null = null;
  if (body.expiresAt) {
    const when = new Date(body.expiresAt);
    if (Number.isNaN(when.getTime())) {
      return reply.status(400).send({ error: 'Дата окончания не разобрана', code: 'bad_expires' });
    }
    if (when.getTime() <= Date.now()) {
      return reply.status(400).send({ error: 'Дата окончания уже прошла', code: 'expires_past' });
    }
    expiresAt = when.toISOString();
  }
  const promo = createPromo({
    code,
    kind,
    amount,
    percent: kind === 'deposit_percent' ? amount : undefined,
    minDeposit: body.minDeposit ? Math.round(Number(body.minDeposit)) : undefined,
    freeDrumSpin: Boolean(body.freeDrumSpin),
    maxUses,
    expiresAt,
    createdBy: process.env.ADMIN_NAME ?? 'admin',
  });
  addAudit({
    id: randomUUID(),
    at: promo.createdAt,
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'promo_created',
    target: promo.code,
    detail:
      kind === 'deposit_percent'
        ? `+${amount}% к пополнению · ${promo.maxUses} погашений`
        : `${promo.amount} ₽ · ${promo.maxUses} погашений${expiresAt ? ` · до ${expiresAt.slice(0, 10)}` : ''}`,
  });
  return { promo };
});

app.post('/api/admin/promos/:id/active', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { id } = req.params as { id: string };
  const promo = allPromos().find((entry) => entry.id === id);
  if (!promo) return reply.status(404).send({ error: 'Промокод не найден', code: 'not_found' });
  const active = Boolean((req.body as { active?: boolean } | null)?.active);
  promo.active = active;
  savePromo(promo);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: active ? 'promo_enabled' : 'promo_disabled',
    target: promo.code,
    detail: `${promo.uses}/${promo.maxUses}`,
  });
  return { promo };
});

/* ─────────────────────── эксперимент первого депозита ─────────────────────── */

type ExposureMap = Record<string, { variant: string; at: string }>;

function exposureMap(): ExposureMap {
  const raw = getSetting<ExposureMap>(EXPERIMENT_EXPOSURES_KEY);
  return raw && typeof raw === 'object' ? raw : {};
}

app.get('/api/me/experiments', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const variant = assignExperiment(user.id, FTD_EXPERIMENT);
  const exposures = exposureMap();
  if (!exposures[user.id]) {
    exposures[user.id] = { variant, at: new Date().toISOString() };
    const entries = Object.entries(exposures);
    if (entries.length > 20000) {
      entries.sort((a, b) => b[1].at.localeCompare(a[1].at));
      saveSetting(EXPERIMENT_EXPOSURES_KEY, Object.fromEntries(entries.slice(0, 20000)));
    } else {
      saveSetting(EXPERIMENT_EXPOSURES_KEY, exposures);
    }
  }
  return {
    assignments: { [FTD_EXPERIMENT.id]: variant },
    ftd: {
      variant,
      bonusPercent: economy().depositBonusPercent,
      bonusMax: economy().depositBonusMax,
      seenAt: exposures[user.id]?.at ?? null,
    },
  };
});

interface ExperimentDecisionRecord {
  id: string;
  at: string;
  actor: string;
  decision: ExperimentReport['decision'];
  label: string;
  note: string;
  totalExposed: number;
  perGroup: number[];
}

function experimentDecisions(): ExperimentDecisionRecord[] {
  const raw = getSetting<ExperimentDecisionRecord[]>(EXPERIMENT_DECISIONS_KEY);
  return Array.isArray(raw) ? raw.slice(-20) : [];
}

function ftdReport() {
  const exposures = exposureMap();
  const tickets = allTickets();
  const usersRows: ExperimentUserRow[] = [];
  for (const [userId, exposure] of Object.entries(exposures)) {
    const user = userById(userId);
    if (!user) continue;
    const first = firstDepositOf(user);
    const bonus = user.ledger
      .filter((entry) => entry.kind === 'bonus' && /перв/i.test(entry.note ?? '') && entry.amount > 0)
      .reduce((sum, entry) => sum + entry.amount, 0);
    usersRows.push({
      userId,
      variant: exposure.variant,
      exposedAt: exposure.at,
      firstDeposit: first?.amount ?? 0,
      bonus,
      tickets: tickets.filter((ticket) => ticket.userId === userId).length,
      blocked: user.blocked,
    });
  }
  const report = buildExperimentReport(usersRows, FTD_EXPERIMENT, { minPerGroup: 100, exposureWindowDays: 30 });
  return {
    ...report,
    totalExposed: usersRows.length,
    converted: usersRows.filter((row) => row.firstDeposit > 0).length,
    assignmentsStable: usersRows.every((row) => row.variant === assignExperiment(row.userId)),
  };
}

app.get('/api/admin/experiments/ftd', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return { ...ftdReport(), history: experimentDecisions().reverse(), latestDecision: experimentDecisions().at(-1) ?? null };
});

/**
 * Фиксирует продуктовое решение по A/B в аудите. До набора 100 показов на
 * группу разрешено только «рано решать»: раскатка на шуме запрещена.
 */
app.post('/api/admin/experiments/ftd/decision', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { decision?: unknown; note?: unknown };
  const report = ftdReport();
  const requested = String(body.decision ?? report.decision) as ExperimentReport['decision'];
  if (!['insufficient', 'ship', 'iterate', 'stop'].includes(requested)) {
    return reply.status(400).send({ error: 'Неизвестное решение', code: 'bad_decision' });
  }
  if (!report.sampleReady && requested !== 'insufficient') {
    return reply.status(409).send({
      error: `Рано фиксировать «${requested}»: нужно по ${report.minPerGroup} показов на группу, сейчас ${report.groups.map((group) => group.exposed).join(' / ')} (не хватает ${report.remaining}).`,
      code: 'sample_too_small',
      report,
    });
  }
  if (report.sampleReady && requested === 'insufficient') {
    return reply.status(409).send({
      error: 'Выборка уже набрана — зафиксируйте ship, iterate или stop.',
      code: 'sample_ready',
      report,
    });
  }
  const record: ExperimentDecisionRecord = {
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    decision: requested,
    label: report.decisionLabel,
    note: String(body.note ?? '').slice(0, 240),
    totalExposed: report.totalExposed,
    perGroup: report.groups.map((group) => group.exposed),
  };
  saveSetting(EXPERIMENT_DECISIONS_KEY, [...experimentDecisions(), record].slice(-20));
  addAudit({
    id: randomUUID(),
    at: record.at,
    actor: record.actor,
    action: 'experiment_decision',
    target: `ftd_nudge_v1 · ${requested}`,
    detail: `${report.decisionLabel} · показов ${record.perGroup.join(' / ')} · ${record.note || report.reason}`,
  });
  return { ok: true, decision: record, report, history: experimentDecisions().reverse() };
});

/* ─────────────────────────── сверка леджера ─────────────────────────── */

app.get('/api/admin/ledger/reconcile', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const startedAt = Date.now();
  const result = await reconcileLedger();
  const summary = recordLedgerRun(result, 'manual', startedAt);
  const history = ledgerHistory();
  return { ...result, runs: history.slice(-12).reverse(), summary, trend: ledgerTrend(history) };
});

app.get('/api/admin/ledger/history', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const history = ledgerHistory();
  return {
    runs: history.slice(-24).reverse(),
    summary: summariseLedgerRuns(history),
    trend: ledgerTrend(history),
    job: jobStates.get('ledger') ?? null,
  };
});

app.get('/api/admin/ledger/history.csv', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="bubs-ledger-runs-${new Date().toISOString().slice(0, 10)}.csv"`)
    .send(ledgerRunsCsv(ledgerHistory()));
});

/**
 * Вступительные остатки для профилей, созданных до включения append-only леджера.
 * Идемпотентно: повторный вызов не добавляет строк пользователям, у которых они уже есть.
 */
app.post('/api/admin/ledger/backfill', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const query = (req.query ?? {}) as { dryRun?: string };
  const dryRun = query.dryRun === '1' || query.dryRun === 'true';
  const result = await backfillLedger({ dryRun });
  const detail = `просканировано ${result.scanned} · создано ${result.created} · уже в леджере ${result.alreadyCovered} · нулевой баланс ${result.zeroBalance}${dryRun ? ' · предпросмотр' : ''}`;
  if (!dryRun) {
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: process.env.ADMIN_NAME ?? 'admin',
      action: 'ledger_backfill',
      target: 'ledger_entries',
      detail,
    });
  }
  return {
    ...result,
    report: detail,
    reconcile: dryRun ? null : await reconcileLedger(),
  };
});

/**
 * Коррекция сверки: баланс — источник истины, недостающая разница дописывается
 * в append-only леджер. По умолчанию только предпросмотр; запись требует
 * `dryRun:false` и `confirm:true`. Баланс не меняется ни на каплю.
 */
app.post('/api/admin/ledger/repair', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  if (limited(`ledger-repair:${req.ip}`, 3, 60_000)) {
    return reply.status(429).send({ error: 'Слишком часто. Подождите минуту.', code: 'rate_limited' });
  }
  const body = (req.body ?? {}) as {
    userId?: unknown;
    all?: unknown;
    reason?: unknown;
    dryRun?: unknown;
    confirm?: unknown;
  };
  const reason = String(body.reason ?? '').trim();
  const dryRun = body.dryRun !== false;
  if (dryRun === false && body.confirm !== true) {
    return reply.status(400).send({ error: 'Запись требует confirm:true после предпросмотра', code: 'confirm_required' });
  }
  const before = await reconcileLedger();
  const wanted = String(body.userId ?? '');
  const targets = before.mismatches.filter((row) => (wanted ? row.userId === wanted : body.all === true));
  if (!targets.length) {
    return {
      ok: before.ok,
      dryRun: true,
      repaired: [],
      plans: [],
      causes: [],
      rejected: [],
      reconcile: before,
      message: before.ok ? 'Всё сходится, коррекция не нужна' : 'Не выбран профиль: передайте userId или all:true',
    };
  }
  const now = new Date();
  const at = now.toISOString();
  const plans = targets.slice(0, 50).map((row) => planLedgerRepair(row, reason, at, randomUUID().slice(0, 8)));
  const rejected = plans.filter((entry) => !entry.ok).map((entry) => (entry.ok ? '' : entry.error)).filter(Boolean);
  const accepted = plans.flatMap((entry) => (entry.ok ? [entry.plan] : []));
  // Причина не меняет сумму, но объясняет владельцу, что именно чинится.
  const diagnoses = accepted.map((plan) => {
    const user = userById(plan.userId);
    return diagnoseLedgerGap({
      balance: plan.balance,
      ledger: plan.ledger,
      entries: user?.ledger ?? [],
      history: user?.history ?? [],
    });
  });
  accepted.forEach((plan, index) => {
    const diagnosis = diagnoses[index];
    if (diagnosis) plan.cause = diagnosis;
  });
  const causes = summariseLedgerCauses(diagnoses);
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      plans: accepted,
      causes,
      rejected,
      reconcile: before,
      message: `Предпросмотр: ${accepted.length} коррекций, баланс не изменится`,
    };
  }
  const repaired: { userId: string; name: string; amount: number; ref: string }[] = [];
  for (const plan of accepted) {
    const user = userById(plan.userId);
    if (!user) {
      rejected.push(`Профиль ${plan.name} исчез между сверкой и записью`);
      continue;
    }
    appendLedgerCorrection(user, plan.amount, plan.note, plan.ref);
    repaired.push({ userId: plan.userId, name: plan.name, amount: plan.amount, ref: plan.ref });
  }
  if (repaired.length) {
    addAudit({
      id: randomUUID(),
      at,
      actor: process.env.ADMIN_NAME ?? 'admin',
      action: 'ledger_repaired',
      target: `ledger · ${repaired.length} профилей`,
      detail: `сумма коррекций ${repaired.reduce((sum, row) => sum + row.amount, 0)} · причины: ${causes.map((cause) => `${cause.label} ×${cause.count}`).join(', ')} · заметка: ${reason.slice(0, 100)} · баланс не менялся`,
    });
  }
  const after = await reconcileLedger();
  const summary = repaired.length ? recordLedgerRun(after, 'manual', now.getTime()) : null;
  return {
    ok: after.ok,
    dryRun: false,
    repaired,
    causes,
    rejected,
    reconcile: after,
    summary,
    trend: ledgerTrend(ledgerHistory()),
  };
});

/* ─────────────────────────── SEO-оболочка ─────────────────────────── */

const SHELL_PATH = `${DIST}/index.html`;
const PAGE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'BUBS DROP — кейсы CS2: цена, шанс и дроп до покупки',
    description:
      'Открывай кейсы Counter-Strike 2: реальные скины, цена и шанс топ-дропа до покупки, продажа на баланс в один клик и вывод в Steam.',
  },
  '/support': {
    title: 'Поддержка BUBS DROP — пополнение, вывод и дропы',
    description: 'Обращения по пополнению, выводу скинов в Steam, бонусам и результатам открытий. История ответов хранится в профиле.',
  },
  '/games': {
    title: 'Игры BUBS DROP — колесо, краш, мины, плинко и кости',
    description: 'Все режимы на одном экране: колесо, краш, мины, плинко, кости, апгрейд, баттлы и раскладки. Понятные правила, лимиты и проверка результата.',
  },
  '/upgrade': { title: 'Апгрейд скинов CS2 — BUBS DROP', description: 'Апгрейдь скины CS2: шанс и множитель видны до запуска, результат фиксирует сервер.' },
  '/contract': { title: 'Раскладки скинов CS2 — BUBS DROP', description: 'Собери один скин из нескольких: вилка 60–120% от суммы и честный ролл.' },
  '/mines': { title: 'Мины 5×5 — BUBS DROP', description: 'Открывай клетки и забирай выплату в любой момент: понятный множитель и результат от сервера.' },
  '/plinko': { title: 'Плинко — BUBS DROP', description: '12 рядов, 13 слотов и три уровня риска: каждый шаг независим, выплата видна до старта.' },
  '/dice': { title: 'Кости — BUBS DROP', description: 'Один бросок 0–99,99: выберите шанс и сторону, множитель виден до ставки.' },
  '/wheel': {
    title: 'Колесо удачи — секторы, шансы и честный спин | BUBS DROP',
    description: 'Восемь секторов с видимой шириной и шансом: от «мимо» до ×10. Множители и выплата — до спина.',
  },
  '/crash': {
    title: 'Краш — множитель, авто-кэшаут и честность | BUBS DROP',
    description: 'Множитель растёт каждую миллисекунду: заберите выплату до точки краша. Авто-кэшаут и проверка раунда.',
  },
  '/top': {
    title: 'Топ дропов CS2 — BUBS DROP',
    description: 'Самые дорогие скины, выбитые на BUBS DROP за сутки, неделю и месяц. Только реальные дропы из инвентарей.',
  },
  '/battles': {
    title: 'Баттлы CS2 — BUBS DROP',
    description: 'Баттлы 2–4 игрока: один кейс, победитель забирает все скины. Живые лобби и проверяемый результат.',
  },
  '/bonus': {
    title: 'Бонусы и промокоды — BUBS DROP',
    description: 'Ежедневный бонус в ₽, бесплатный Барабан бустов и промокоды к пополнению для открытия кейсов CS2.',
  },
  '/race': {
    title: 'Гонка недели — призовой фонд за оборот | BUBS DROP',
    description: 'Недельная гонка оборота: призовой фонд уходит первым трём игрокам. Фонд и таблица видны в реальном времени.',
  },
  '/rewards': {
    title: 'Уровни, квесты и рейкбек — BUBS DROP',
    description: 'Уровень за оборот, три квеста дня, недельный рейкбек и партнёрская программа — все награды считаются сервером.',
  },
  '/vip': {
    title: 'VIP-клуб — статус за пополнения | BUBS DROP',
    description: 'Пять уровней VIP: прибавка к недельному рейкбеку и ежедневному бонусу за подтверждённые пополнения. Статус навсегда.',
  },
  '/daily': {
    title: 'Кейс дня — бесплатный кейс за оборот | BUBS DROP',
    description: 'Один бесплатный кейс в 24 часа после подтверждённого пополнения и оборота. Понятные правила и предмет в инвентаре.',
  },
  '/stream': {
    title: 'OBS-оверлей для стримеров — живые дропы CS2 | BUBS DROP',
    description: 'Прозрачная плашка с реальными открытиями кейсов для OBS: без плагинов и чтения игры. Соберите URL по цене, количеству строк и подписи.',
  },
  '/overlay': {
    title: 'OBS-оверлей дропов | BUBS DROP',
    description: 'Прозрачный слой с последними реальными дропами для Browser Source в OBS.',
  },
  '/partners': {
    title: 'Партнёрская программа — процент с депозита | BUBS DROP',
    description: 'Приводите игроков и получайте процент с их пополнений. UTM-метки, воронка по каналам и автоматические комиссии.',
  },
  '/deposit': {
    title: 'Пополнение СБП, картой МИР, USDT и скинами — BUBS DROP',
    description:
      'Мгновенное пополнение счёта в ₽ через СБП, карты МИР, USDT TRC-20 и скины CS2 из Steam с бонусами по промокоду.',
  },
  '/inventory': { title: 'Склад скинов и вывод в Steam — BUBS DROP', description: 'Ваши скины CS2, мгновенная продажа на баланс в ₽, апгрейд и вывод в Steam по Trade URL.' },
  '/guides': {
    title: 'База знаний по скинам CS2 и Provably Fair — BUBS DROP',
    description: 'Разборы коллекций CS2: паттерны Fade и Blue Gem, износ float, билеты Provably Fair, апгрейд и вывод в Steam.',
  },
  '/fair': {
    title: 'Проверяемая честность — BUBS DROP',
    description:
      'Точные вероятности, состав кейсов, квитанции открытий и пересчёт HMAC в браузере — до покупки и после ротации сида.',
  },
  '/status': { title: 'Статус сервиса — BUBS DROP', description: 'Доступность сайта, профилей, живой ленты и Steam-входа в реальном времени.' },
  '/how': { title: 'Как работает BUBS DROP — кейсы и режимы CS2', description: 'Открытие кейсов CS2, синхронные баттлы, апгрейдер, контракты, обменник скинов и вывод в Steam.' },
  '/legal': { title: 'Регламенты и безопасность сделок — BUBS DROP', description: 'Официальные регламенты работы каталога кейсов CS2, проверки Provably Fair и выдачи предметов в Steam.' },
  '/terms': { title: 'Пользовательское соглашение — BUBS DROP', description: 'Порядок работы с каталогом кейсов CS2, внутренним балансом в ₽, складом скинов и выводом в Steam.' },
  '/privacy': { title: 'Политика обработки данных — BUBS DROP', description: 'Какие данные получаем из Steam, зачем храним и как удалить.' },
  '/refunds': { title: 'Оплата и возвраты — BUBS DROP', description: 'Платежи, возвраты, вывод скинов и чарджбэки.' },
};

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function publicOrigin(req: { protocol: string; headers: Record<string, unknown> }): string {
  if (PUBLIC_URL) return PUBLIC_URL;
  const host = String(req.headers.host ?? 'localhost:3000');
  return `${req.protocol}://${host}`;
}

function renderShell(
  req: { protocol: string; headers: Record<string, unknown> },
  meta: {
    title: string;
    description: string;
    image?: string;
    path: string;
    jsonLd?: unknown;
    noindex?: boolean;
    type?: 'website' | 'article' | 'profile' | 'product';
  },
): string | null {
  if (!existsSync(SHELL_PATH)) return null;
  const origin = publicOrigin(req);
  const image = meta.image ? (meta.image.startsWith('http') ? meta.image : `${origin}${meta.image}`) : `${origin}/art/og-default.png`;
  const isDefaultImage = image === `${origin}/art/og-default.png`;
  let html = readFileSync(SHELL_PATH, 'utf8');
  html = html.replace(/<title>.*?<\/title>/, `<title>${esc(meta.title)}</title>`);
  html = html.replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(meta.description)}$2`);
  html = html.replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(meta.title)}$2`);
  html = html.replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(meta.description)}$2`);
  html = html.replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${esc(image)}$2`);
  html = html.replace(/(<meta property="og:type" content=")[^"]*(")/, `$1${meta.type ?? 'website'}$2`);
  html = html.replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${esc(meta.title)}$2`);
  html = html.replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${esc(meta.description)}$2`);
  html = html.replace(/(<meta name="twitter:image" content=")[^"]*(")/, `$1${esc(image)}$2`);
  if (!isDefaultImage) {
    html = html.replace(/\n\s*<meta property="og:image:(?:width|height)"[^>]*>/g, '');
  }
  const extra = [
    `<meta property="og:url" content="${esc(origin + meta.path)}" />`,
    `<meta property="og:image:alt" content="${esc(meta.title)}" />`,
    `<meta name="twitter:image:alt" content="${esc(meta.title)}" />`,
    `<link rel="canonical" href="${esc(origin + meta.path)}" />`,
    meta.jsonLd ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd)}</script>` : '',
    meta.noindex ? '<meta name="robots" content="noindex, nofollow" />' : '',
  ]
    .filter(Boolean)
    .join('\n    ');
  html = html.replace('</head>', `    ${extra}\n  </head>`);
  return html;
}

/* ─────────────────────────── SPA ─────────────────────────── */

interface ShellMeta {
  title: string;
  description: string;
  image?: string;
  path: string;
  jsonLd?: unknown;
  noindex?: boolean;
  type?: 'website' | 'article' | 'profile' | 'product';
}

interface ResolvedPage {
  meta: ShellMeta;
  matched: boolean;
  kind: string;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Один источник SEO-меты и для ответа краулеру, и для отладчика OG.
 * Если сущность не найдена — отдаётся общая оболочка, но matched=false:
 * именно это ловит debugger, вместо слепой веры в 200.
 */
function resolvePageMeta(path: string): ResolvedPage {
  if (path.startsWith('/drop/')) {
    const found = inventoryItemByUid(safeDecode(path.slice('/drop/'.length)));
    if (found) {
      return {
        matched: true,
        kind: 'drop',
        meta: {
          title: `${found.item.item.name} — дроп с ${found.item.caseName} | BUBS DROP`,
          description: `${found.user.name} выбил ${found.item.item.name} (${found.item.item.wear}) из кейса «${found.item.caseName}» на BUBS DROP.`,
          image: found.item.item.image,
          path,
        },
      };
    }
  }
  if (path.startsWith('/battle/')) {
    const battle = battleById(path.slice('/battle/'.length));
    if (battle && (battle.visibility !== 'private' || battle.status === 'finished')) {
      const finished = battle.status === 'finished';
      return {
        matched: true,
        kind: 'battle',
        meta: {
          title: finished
            ? `Баттл «${battle.caseName}»: победил ${battle.winnerName ?? '—'} | BUBS DROP`
            : `Баттл «${battle.caseName}» — BUBS DROP`,
          description: finished
            ? `${battle.players.length} игрока, банк ${battle.totalValue} ₽. Проверяемый сид, победитель забирает все скины.`
            : `Лобби на ${battle.seats} игрока, ставка ${battle.price} ₽. Присоединяйтесь к баттлу на BUBS DROP.`,
          image: battle.caseImage,
          path,
        },
      };
    }
  }
  if (path.startsWith('/u/')) {
    const user = userById(safeDecode(path.slice('/u/'.length)));
    if (user && user.publicProfile && user.ageConfirmedAt && !user.blocked) {
      const best = [...user.inventory].sort((a, b) => b.item.price - a.item.price)[0];
      return {
        matched: true,
        kind: 'profile',
        meta: {
          title: `${user.name} — витрина BUBS DROP`,
          description: `Уровень ${levelProgress(user.xp).level}, ${user.stats.opened} открытий, лучший дроп ${user.stats.best} ₽. Публичная витрина игрока.`,
          image: user.avatar || best?.item.image || undefined,
          path,
          noindex: true,
          type: 'profile',
        },
      };
    }
  }
  if (path.startsWith('/guides/')) {
    const guide = guideBySlug(safeDecode(path.slice('/guides/'.length)));
    if (guide) {
      return {
        matched: true,
        kind: 'guide',
        meta: {
          title: `${guide.title} — гайд BUBS DROP`,
          description: guide.description,
          path,
          type: 'article',
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: guide.title,
            description: guide.description,
            dateModified: guide.updated,
            author: { '@type': 'Organization', name: 'BUBS DROP' },
          },
        },
      };
    }
  }
  if (path.startsWith('/case/')) {
    const details = getCase(path.slice('/case/'.length), priceResolver);
    if (details) {
      return {
        matched: true,
        kind: 'case',
        meta: {
          title: `${details.name} — открыть кейс CS2 | BUBS DROP`,
          description: `${details.name}: ${details.items} предметов, цена ${details.price} ₽, состав и вероятности — до покупки.`,
          image: details.image,
          path,
          type: 'product',
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: details.name,
            image: details.image,
            description: `Кейс Counter-Strike 2 «${details.name}»`,
            offers: {
              '@type': 'Offer',
              price: details.price,
              priceCurrency: 'RUB',
              availability: 'https://schema.org/InStock',
            },
          },
        },
      };
    }
  }
  const meta = PAGE_META[path];
  return {
    matched: Boolean(meta),
    kind: meta ? 'static' : 'fallback',
    meta: {
      title: meta?.title ?? 'BUBS DROP — кейсы CS2',
      description: meta?.description ?? 'Кейсы Counter-Strike 2: проверяемая честность, апгрейд, раскладки и вывод скинов.',
      path,
      noindex: path === '/overlay',
    },
  };
}

app.setNotFoundHandler(async (req, reply) => {
  if (req.method === 'GET' && !req.url.startsWith('/api/')) {
    const path = req.url.split('?')[0].replace(/\/+$/, '') || '/';
    const resolved = resolvePageMeta(path);
    const html = renderShell(req, resolved.meta);
    if (html) return reply.type('text/html; charset=utf-8').send(html);
    return reply
      .status(503)
      .type('text/html')
      .send('<h1>Сборка не найдена</h1><p>Выполните <code>npm run build</code> и перезапустите сервер.</p>');
  }
  return reply.status(404).send({ error: 'Не найдено', code: 'not_found' });
});

/**
 * Отладчик OG: отдаёт ровно то, что увидит Telegram/VK, плюс проверки.
 * Не ходит в интернет: рендерит локальную оболочку тем же кодом, что и краулер.
 */
app.get('/api/admin/og/debug', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const query = (req.query ?? {}) as { path?: string };
  const raw = String(query.path ?? '/').trim();
  const path = (raw.startsWith('/') ? raw : `/${raw}`).split('?')[0].replace(/\/+$/, '') || '/';
  const resolved = resolvePageMeta(path);
  const html = renderShell(req, { ...resolved.meta, path });
  if (!html) return reply.status(503).send({ error: 'Сборка не найдена: выполните npm run build', code: 'no_build' });
  const origin = publicOrigin(req);
  const snapshot = parseSeoHead(html);
  const audit = auditSeo(snapshot, { origin, path });
  const image = snapshot.ogImage ?? '';
  let localImage: string | null = null;
  if (image.startsWith(origin)) {
    const relative = image.slice(origin.length).split('?')[0];
    localImage = `${DIST}${relative}`;
  }
  const imageFile = localImage ? existsSync(localImage) : null;
  const checks = [
    ...audit.checks,
    {
      id: 'matched',
      label: 'Сущность найдена',
      ok: resolved.matched,
      detail: resolved.matched ? `тип: ${resolved.kind}` : 'отдана общая оболочка — проверьте id',
      weight: 0,
    },
    ...(imageFile === null
      ? [
          {
            id: 'local-image',
            label: 'Локальная картинка',
            ok: true,
            detail: 'внешний URL — проверяется на стороне источника',
            weight: 0,
          },
        ]
      : [
          {
            id: 'local-image',
            label: 'Файл картинки',
            ok: imageFile,
            detail: imageFile ? image.slice(origin.length) : `нет файла ${localImage}`,
            weight: 0,
          },
        ]),
  ];
  return {
    path,
    origin,
    matched: resolved.matched,
    kind: resolved.kind,
    score: audit.score,
    failed: audit.failed,
    audit,
    checks,
    tags: snapshot,
    preview: {
      title: snapshot.ogTitle ?? snapshot.title,
      description: snapshot.ogDescription ?? snapshot.description,
      image: snapshot.ogImage,
      url: snapshot.ogUrl,
      type: snapshot.ogType,
    },
    htmlBytes: Buffer.byteLength(html),
  };
});

/**
 * Пакетная проверка OG: рендерит те же оболочки, что получают краулеры, и
 * считает score. Один и тот же путь используют кнопка в админке и ежедневная
 * задача: ручной прогон не должен расходиться с автоматическим.
 */
type OgScope = 'cases' | 'guides' | 'core' | 'all';

interface OgBatchRow {
  path: string;
  kind: string;
  matched: boolean;
  score: number;
  failed: string[];
  title: string;
  image: string | null;
}

interface OgBatchPayload {
  scope: OgScope;
  origin: string;
  checked: number;
  average: number;
  below90: number;
  failed: number;
  worst: OgBatchRow | null;
  rows: OgBatchRow[];
}

function ogHistory(): OgRun[] {
  const raw = getSetting<OgRun[]>(OG_HISTORY_KEY);
  if (Array.isArray(raw) && raw.length) return raw.slice(-OG_HISTORY_LIMIT);
  // После обновления с P21 остаётся только последний прогон: показываем его,
  // чтобы панель не говорила «нет данных» при свежем OG в дайджесте.
  const legacy = getSetting<{
    at?: string;
    scope?: string;
    checked?: number;
    average?: number;
    below90?: number;
    failed?: number;
    worstPath?: string;
    worstScore?: number;
  }>(OG_LAST_BATCH_KEY);
  if (!legacy?.at) return [];
  return [
    {
      id: `legacy-${legacy.at}`,
      at: legacy.at,
      scope: legacy.scope ?? 'core',
      checked: Number(legacy.checked) || 0,
      average: Number(legacy.average) || 0,
      below90: Number(legacy.below90) || 0,
      failed: Number(legacy.failed) || 0,
      worstPath: legacy.worstPath ?? null,
      worstScore: legacy.worstScore ?? null,
      durationMs: 0,
      source: 'manual',
    },
  ];
}

/** Локальный «запрос» для задачи: PUBLIC_URL уже учитывается в publicOrigin. */
function ogJobRequest(): { protocol: string; headers: Record<string, unknown> } {
  const host = PUBLIC_URL ? new URL(PUBLIC_URL).host : `127.0.0.1:${PORT}`;
  return { protocol: PUBLIC_URL.startsWith('https://') ? 'https' : 'http', headers: { host } };
}

function ogPaths(scope: OgScope): string[] {
  const cases = listCases(priceResolver).map((entry) => `/case/${entry.id}`);
  const guides = GUIDES.map((guide) => `/guides/${guide.slug}`);
  const core = Object.keys(PAGE_META);
  if (scope === 'cases') return cases;
  if (scope === 'guides') return guides;
  if (scope === 'core') return core;
  return [...core, ...guides, ...cases];
}

/**
 * Синхронный рендер ограниченного числа страниц. Возвращает агрегат и пишет
 * историю; при отсутствии сборки честно падает, а не показывает 0 из 0.
 */
function executeOgBatch(
  scope: OgScope,
  limit: number,
  source: OgRun['source'],
  req: { protocol: string; headers: Record<string, unknown> } = ogJobRequest(),
): OgBatchPayload {
  const startedAt = Date.now();
  const paths = ogPaths(scope);
  const origin = publicOrigin(req);
  const rows: OgBatchRow[] = [];
  for (const path of paths.slice(0, Math.min(80, Math.max(1, limit)))) {
    const resolved = resolvePageMeta(path);
    const html = renderShell(req, { ...resolved.meta, path });
    if (!html) throw new Error('Сборка не найдена: выполните npm run build');
    const audit = auditSeo(parseSeoHead(html), { origin, path });
    rows.push({
      path,
      kind: resolved.kind,
      matched: resolved.matched,
      score: audit.score,
      failed: audit.failed,
      title: resolved.meta.title,
      image: resolved.meta.image ?? null,
    });
  }
  rows.sort((a, b) => a.score - b.score || a.path.localeCompare(b.path));
  const average = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.score, 0) / rows.length) : 0;
  const below90 = rows.filter((row) => row.score < 90).length;
  const failed = rows.filter((row) => row.failed.length > 0).length;
  const payload: OgBatchPayload = { scope, origin, checked: rows.length, average, below90, failed, worst: rows[0] ?? null, rows };
  if (!rows.length) return payload;
  const at = new Date().toISOString();
  const run: OgRun = {
    id: randomUUID(),
    at,
    scope,
    checked: rows.length,
    average,
    below90,
    failed,
    worstPath: rows[0]?.path ?? null,
    worstScore: rows[0]?.score ?? null,
    durationMs: Date.now() - startedAt,
    source,
  };
  saveSetting(OG_LAST_BATCH_KEY, {
    at,
    scope,
    checked: rows.length,
    average,
    failed,
    below90,
    worstPath: run.worstPath,
    worstScore: run.worstScore,
    source,
  });
  saveSetting(OG_HISTORY_KEY, [...ogHistory(), run].slice(-OG_HISTORY_LIMIT));
  return payload;
}

app.get('/api/admin/og/batch', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const query = (req.query ?? {}) as { scope?: string; limit?: string };
  const requested = String(query.scope);
  const scope: OgScope = requested === 'guides' || requested === 'core' ? requested : 'cases';
  const limit = Math.min(80, Math.max(1, Number(query.limit) || 60));
  try {
    return executeOgBatch(scope, limit, 'manual', req);
  } catch (error) {
    return reply.status(503).send({
      error: error instanceof Error ? error.message : 'Пакетная проверка не прошла',
      code: 'no_build',
    });
  }
});

/** История нужна не для отчёта, а чтобы отличить «сейчас зелёно» от «падало три раза». */
app.get('/api/admin/og/history', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const history = ogHistory();
  return {
    history: history.slice().reverse(),
    summary: summariseOgHistory(history),
    job: jobStates.get('og') ?? null,
  };
});

const OG_FETCH_MAX_BYTES = 512 * 1024;

/**
 * Загрузка только своей публичной страницы. Origin задаёт сервер, а не клиент:
 * при отсутствии PUBLIC_URL это localhost:PORT, поэтому Host-заголовок не может
 * расширить allowlist. Редиректы запрещены, тело ограничено 512 КБ, таймаут 5 с.
 */
async function loadOwnOgPage(raw: string): Promise<
  { ok: true; html: string; url: string; bytes: number } | { ok: false; status: number; code: string; error: string }
> {
  const allowed = PUBLIC_URL
    ? [PUBLIC_URL]
    : [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`];
  const checked = validateOwnPageUrl(raw, allowed);
  if (!checked.ok) return { ok: false, status: 400, code: checked.code, error: checked.error };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(checked.url, {
      redirect: 'manual',
      signal: controller.signal,
      cache: 'no-store',
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'BUBS-OG-Compare/1.0' },
    });
    if (response.status >= 300 && response.status < 400) {
      return { ok: false, status: 400, code: 'redirect', error: 'Загрузка не следует редиректам: укажите конечный URL' };
    }
    if (!response.ok) {
      return { ok: false, status: 502, code: 'upstream', error: `Страница ответила ${response.status}` };
    }
    const type = String(response.headers.get('content-type') ?? '').toLowerCase();
    if (type && !type.includes('text/html') && !type.includes('application/xhtml')) {
      return { ok: false, status: 400, code: 'content_type', error: `Ожидался HTML, получено ${type}` };
    }
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > OG_FETCH_MAX_BYTES) {
      return { ok: false, status: 413, code: 'too_large', error: 'Страница больше 512 КБ' };
    }
    const reader = response.body?.getReader();
    if (!reader) return { ok: false, status: 502, code: 'empty', error: 'Пустой ответ' };
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytes += value.byteLength;
      if (bytes > OG_FETCH_MAX_BYTES) {
        await reader.cancel();
        return { ok: false, status: 413, code: 'too_large', error: 'Страница больше 512 КБ' };
      }
      chunks.push(value);
    }
    const html = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
    if (html.trim().length < 100) {
      return { ok: false, status: 400, code: 'empty', error: 'HTML слишком короткий' };
    }
    return { ok: true, html, url: checked.url, bytes };
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'AbortError';
    return {
      ok: false,
      status: timeout ? 504 : 502,
      code: timeout ? 'timeout' : 'fetch_failed',
      error: timeout ? 'Страница не ответила за 5 секунд' : `Загрузка не удалась: ${error instanceof Error ? error.message : 'неизвестно'}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/admin/og/compare', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { path?: unknown; html?: unknown; url?: unknown; origin?: unknown };
  const path = String(body.path ?? '/').startsWith('/') ? String(body.path ?? '/') : `/${String(body.path ?? '')}`;
  let html = String(body.html ?? '');
  let fetchedFrom: string | null = null;
  if (html.trim().length < 100) {
    const rawUrl = String(body.url ?? '').trim();
    if (!rawUrl) {
      return reply.status(400).send({ error: 'Вставьте HTML или укажите URL своей публичной страницы', code: 'html_required' });
    }
    if (limited(`og-fetch:${req.ip}`, 6, 60_000)) {
      return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
    }
    const fetched = await loadOwnOgPage(rawUrl);
    if (!fetched.ok) return reply.status(fetched.status).send({ error: fetched.error, code: fetched.code });
    html = fetched.html;
    fetchedFrom = fetched.url;
  }
  const resolved = resolvePageMeta(path.split('?')[0].replace(/\/+$/, '') || '/');
  const localHtml = renderShell(req, { ...resolved.meta, path });
  if (!localHtml) return reply.status(503).send({ error: 'Сборка не найдена: выполните npm run build', code: 'no_build' });
  const origin = String(body.origin ?? '').trim() || publicOrigin(req);
  const localTags = parseSeoHead(localHtml);
  const publicTags = parseSeoHead(html);
  const localAudit = auditSeo(localTags, { origin, path });
  const publicAudit = auditSeo(publicTags, { origin, path });
  const keys = ['title', 'ogTitle', 'ogDescription', 'ogImage', 'ogUrl', 'canonical', 'robots', 'twitterCard', 'jsonLd'] as const;
  const differences = keys
    .map((key) => ({ key, local: localTags[key] ?? null, public: publicTags[key] ?? null }))
    .filter((entry) => String(entry.local ?? '') !== String(entry.public ?? ''));
  return {
    path,
    origin,
    identical: differences.length === 0,
    local: { score: localAudit.score, failed: localAudit.failed, tags: localTags },
    public: { score: publicAudit.score, failed: publicAudit.failed, tags: publicTags },
    fetchedFrom,
    differences,
  };
});

app.get('/', async (req, reply) => {
  const meta = PAGE_META['/'];
  const html = renderShell(req, { ...meta, path: '/' });
  if (html) return reply.type('text/html; charset=utf-8').send(html);
  return reply.status(503).type('text/html').send('<h1>Сборка не найдена</h1>');
});

app.get('/robots.txt', async (req, reply) => {
  const origin = publicOrigin(req);
  reply.header('cache-control', 'public, max-age=3600');
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /overlay\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`;
});

app.get('/sitemap.xml', async (req, reply) => {
  reply.header('cache-control', 'public, max-age=3600');
  const origin = publicOrigin(req);
  const paths = [
    '/',
    '/games',
    '/upgrade',
    '/mines',
    '/plinko',
    '/dice',
    '/wheel',
    '/crash',
    '/contract',
    '/battles',
    '/top',
    '/status',
    '/support',
    '/race',
    '/bonus',
    '/rewards',
    '/vip',
    '/daily',
    '/partners',
    '/stream',
    '/deposit',
    '/inventory',
    '/fair',
    '/guides',
    '/how',
    '/legal',
    '/terms',
    '/privacy',
    '/refunds',
  ];
  const guidePaths = GUIDES.map((guide) => `/guides/${guide.slug}`);
  const casePaths = listCases().map((entry) => `/case/${entry.id}`);
  // Публичные завершённые баттлы — живые страницы с результатами и сидом.
  const battlePaths = allBattles()
    .filter((battle) => battle.status === 'finished' && (battle.visibility ?? 'public') !== 'private')
    .slice(0, 100)
    .map((battle) => `/battle/${battle.id}`);
  const urls = [...paths, ...guidePaths, ...casePaths, ...battlePaths]
    .map((path) => `  <url><loc>${origin}${path}</loc><changefreq>daily</changefreq></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
});


/* ─────────────────────────── автоматизация и автопилот ─────────────────────────── */

/**
 * Фоновые задачи, без которых владельцу пришлось бы помнить о рутине:
 * сверка леджера и автоотмена «мёртвых» лобби баттлов с возвратом ставки.
 * Статус виден в админке, любую задачу можно запустить руками.
 */
type JobId = 'ledger' | 'battles' | 'race' | 'retention' | 'digest' | 'og' | 'profit';

interface JobState {
  id: JobId;
  label: string;
  everyMs: number;
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastDetail: string;
  running: boolean;
  nextRunAt: string | null;
}

const jobStates = new Map<JobId, JobState>([
  [
    'ledger',
    {
      id: 'ledger',
      label: 'Сверка леджера',
      everyMs: 15 * 60_000,
      lastRunAt: null,
      lastOk: null,
      lastDetail: 'ещё не запускалась',
      running: false,
      nextRunAt: null,
    },
  ],
  [
    'battles',
    {
      id: 'battles',
      label: 'Автоотмена лобби',
      everyMs: 5 * 60_000,
      lastRunAt: null,
      lastOk: null,
      lastDetail: 'ещё не запускалась',
      running: false,
      nextRunAt: null,
    },
  ],
  [
    'race',
    {
      id: 'race',
      label: 'Расчёт гонки недели',
      everyMs: 24 * 3_600_000,
      lastRunAt: null,
      lastOk: null,
      lastDetail: 'ещё не запускалась',
      running: false,
      nextRunAt: null,
    },
  ],
  [
    'retention',
    {
      id: 'retention',
      label: 'Возврат игроков',
      everyMs: 12 * 3_600_000,
      lastRunAt: null,
      lastOk: null,
      lastDetail: 'ещё не запускалась',
      running: false,
      nextRunAt: null,
    },
  ],
  [
    'og',
    {
      id: 'og',
      label: 'Проверка OG',
      everyMs: 24 * 3_600_000,
      lastRunAt: null,
      lastOk: null,
      lastDetail: 'ещё не запускалась',
      running: false,
      nextRunAt: null,
    },
  ],
  [
    'profit',
    {
      id: 'profit',
      label: 'Замок прибыли',
      everyMs: 24 * 3_600_000,
      lastRunAt: null,
      lastOk: null,
      lastDetail: 'ещё не запускалась',
      running: false,
      nextRunAt: null,
    },
  ],
  [
    'digest',
    {
      id: 'digest',
      label: 'Дайджест владельцу',
      everyMs: 30 * 60_000,
      lastRunAt: null,
      lastOk: null,
      lastDetail: 'ещё не запускался',
      running: false,
      nextRunAt: null,
    },
  ],
]);

/** Лобби, которое не собралось за это время, отменяем и возвращаем ставку. */
const STALE_BATTLE_MS = Math.max(30 * 60_000, Number(process.env.BATTLE_TTL_MINUTES ?? 120) * 60_000);
const AUTOMATION_ON = process.env.AUTOMATION !== 'off';
const AUTOMATION_STARTED_AT = new Date().toISOString();

/* ─────────────────────────── дайджест владельцу ─────────────────────────── */

type DigestTarget = { kind: 'telegram'; token: string; chat: string } | { kind: 'webhook'; url: string } | { kind: 'none' };

/** Telegram — основной канал; OWNER_WEBHOOK_URL — запасной для Slack/Discord/n8n. */
function digestTarget(): DigestTarget {
  const token = String(process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const chat = String(process.env.TELEGRAM_CHAT_ID ?? '').trim();
  if (token && chat) return { kind: 'telegram', token, chat };
  const url = String(process.env.OWNER_WEBHOOK_URL ?? '').trim();
  if (/^https?:\/\//i.test(url)) return { kind: 'webhook', url };
  return { kind: 'none' };
}

function digestHour(): number {
  const raw = Number(process.env.OWNER_DIGEST_HOUR ?? 9);
  return Number.isFinite(raw) ? Math.max(0, Math.min(23, Math.round(raw))) : 9;
}

async function sendDigestText(text: string): Promise<{ ok: boolean; detail: string }> {
  const target = digestTarget();
  if (target.kind === 'none') return { ok: false, detail: 'нет TELEGRAM_BOT_TOKEN/CHAT_ID или OWNER_WEBHOOK_URL' };
  try {
    if (target.kind === 'telegram') {
      const response = await fetch(`https://api.telegram.org/bot${target.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: target.chat, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000),
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
      if (!response.ok || body?.ok === false) {
        return { ok: false, detail: `Telegram ${response.status}${body?.description ? `: ${body.description}` : ''}` };
      }
      return { ok: true, detail: 'Telegram' };
    }
    const response = await fetch(target.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, source: 'bubs-drop', at: new Date().toISOString() }),
      signal: AbortSignal.timeout(8000),
    });
    return { ok: response.ok, detail: response.ok ? 'webhook' : `webhook ${response.status}` };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message.slice(0, 120) : 'сеть недоступна' };
  }
}

/** Собирает цифры за сегодня по UTC: та же база, что в админке и P&L. */
function ownerDigestText(): string {
  const now = new Date();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const today = moneyWindow(start.getTime());
  const everyone = allUsers();
  const pending = everyone.flatMap((user) =>
    user.withdrawals
      .filter((request) => request.status === 'pending' || request.status === 'sent')
      .map((request) => ({ request, user })),
  );
  const oldestWithdrawalHours = pending.reduce((max, entry) => {
    const created = new Date(entry.request.createdAt).getTime();
    return Number.isFinite(created) ? Math.max(max, (now.getTime() - created) / 3_600_000) : max;
  }, 0);
  const partnerPayout = everyone.reduce(
    (sum, user) =>
      sum +
      user.ledger
        .filter((entry) => entry.kind === 'referral' && entry.amount > 0 && new Date(entry.at).getTime() >= start.getTime())
        .reduce((inner, entry) => inner + entry.amount, 0),
    0,
  );
  const weekStart = now.getTime() - 7 * 86_400_000;
  const weekInvited = everyone.filter(
    (user) => user.referredBy && user.createdAt && new Date(user.createdAt).getTime() >= weekStart,
  );
  const weekCredited = weekInvited.filter((user) => user.referralCredited).length;
  const weekPaid = everyone.reduce(
    (sum, user) =>
      sum +
      user.ledger
        .filter(
          (entry) =>
            entry.kind === 'referral' && entry.amount > 0 && new Date(entry.at).getTime() >= weekStart,
        )
        .reduce((inner, entry) => inner + entry.amount, 0),
    0,
  );
  const weekSourceCounts = new Map<string, number>();
  for (const user of weekInvited) {
    const source = normalizeReferralSource(user.refSource, 'direct');
    weekSourceCounts.set(source, (weekSourceCounts.get(source) ?? 0) + 1);
  }
  const weekSource = [...weekSourceCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const freeToday = freeCaseWindow(start.getTime());
  const gift7 = giftReportFor(7);
  const giftAlert = giftShareAlert(gift7);
  const alerts: string[] = [];
  if (!anyPaymentsConfigured()) alerts.push('Эквайринг не подключён: пополнения идут в демо-режиме (ЮKassa / Crypto Pay)');
  if (pending.length > 0 && oldestWithdrawalHours >= 2) alerts.push(`Вывод ждёт ${Math.round(oldestWithdrawalHours)} ч`);
  if (jobStates.get('ledger')?.lastOk === false) alerts.push('Леджер не сходится — нужна сверка');
  if (giftAlert) alerts.push(giftAlert.title);
  if (today.stakes >= 1000 && today.bonuses > today.stakes * 0.03) alerts.push('Бонусы выше 3% оборота');
  const streak = streakReport();
  const funnel = withdrawalFunnelNow();
  const funnelAlert = funnel.usersWithInventory >= 5 ? withdrawFunnelAlert(funnel) : null;
  const streakAlert = streakCostAlert(streak.last30Cost, streak.ggr30);
  const ledger = ledgerTrend(ledgerHistory());
  const payout = payoutEtaNow();
  const og = getSetting<{ checked?: number; average?: number; failed?: number; worstPath?: string; worstScore?: number; at?: string }>(OG_LAST_BATCH_KEY);
  if (funnelAlert) alerts.push(funnelAlert.title);
  if (streakAlert) alerts.push(streakAlert.title);
  // Тренд важнее косметики: ставим сразу после «оплата не настроена», чтобы
  // алерт не вытеснялся лимитом в три строки.
  if (ledger.alert && ledger.alert.level !== 'ok') alerts.splice(1, 0, `Леджер: ${ledger.alert.text}`);
  if (payout.sample >= 10 && payout.breachRate >= 10) {
    alerts.push(`Срок вывода: ${payout.breaches} из ${payout.sample} выдач медленнее правила`);
  }
  // Три полных дня ниже 5 % — это уже тренд, а не один неудачный вечер.
  const recentDays = recentTrackedDays(3);
  const marginStreak = lowMarginStreak(
    recentDays.map((row) => ({
      date: row.key,
      turnover: row.day.stakes,
      net: row.day.stakes - row.day.payout - row.day.bonuses,
    })),
  );
  if (marginStreak) alerts.splice(anyPaymentsConfigured() ? 1 : 0, 0, marginStreak.text);
  const profit = profitGuardPayload(false);
  if (profit.status.level === 'risk' || profit.status.level === 'watch') {
    const projection = profit.projection.monthlyNet;
    alerts.push(
      `Прибыль: ${profit.status.headline.toLowerCase()} · прогноз ${projection >= 0 ? '+' : '−'}${Math.abs(projection)} за 30 дн`,
    );
  }
  const lastFull = recentDays.at(-1)?.day;
  const modeRows = lastFull
    ? PLAY_MODES.map((mode) => {
        const row = lastFull.modes?.[mode];
        const stake = Math.max(0, Number(row?.stake) || 0);
        const payout = Math.max(0, Number(row?.payout) || 0);
        return {
          label: PLAY_MODE_LABELS[mode],
          stake,
          payout,
          net: stake - payout,
          rtp: stake > 0 ? payout / stake : null,
        };
      })
    : [];
  return buildOwnerDigest({
    day: `${String(now.getUTCDate()).padStart(2, '0')}.${String(now.getUTCMonth() + 1).padStart(2, '0')}`,
    time: `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')} UTC`,
    stakes: today.stakes,
    payout: today.payout,
    bonuses: today.bonuses,
    deposits: today.deposits,
    newUsers: today.newUsers,
    active: today.active,
    partnerPayout,
    partnerWeekInvited: weekInvited.length,
    partnerWeekCredited: weekCredited,
    partnerWeekPaid: weekPaid,
    partnerWeekSource: weekSource,
    freeCaseClaims: freeToday.claims,
    freeCaseValue: freeToday.value,
    giftCost7d: gift7.totalCost,
    giftShare7d: gift7.shareOfTurnover,
    modes: modeRows.filter((mode) => mode.stake > 0),
    modesDay: recentDays.at(-1)?.key
      ? `${String(recentDays.at(-1)?.key).slice(8, 10)}.${String(recentDays.at(-1)?.key).slice(5, 7)}`
      : 'вчера',
    pendingWithdrawals: pending.length,
    oldestWithdrawalHours,
    pendingDeposits: allDeposits().filter((deposit) => deposit.status === 'pending').length,
    kycPending: everyone.filter((user) => user.kyc.status === 'pending').length,
    openTickets: allTickets().filter((ticket) => ticket.status !== 'closed').length,
    ogStatus:
      og && typeof og.checked === 'number'
        ? `OG ${og.checked - (og.failed ?? 0)}/${og.checked} · средний ${og.average ?? 0} · замечаний ${og.failed ?? 0}${og.at ? ` · проверено ${Math.max(0, Math.round((Date.now() - new Date(og.at).getTime()) / 3_600_000))} ч назад` : ''}${og.worstPath ? ` · худшая ${og.worstPath} ${og.worstScore ?? ''}` : ''}`
        : '',
    ledgerStatus: ledger.runs
      ? `леджер: совпадение ${ledger.matchRate}% за ${ledger.hours} ч · ${ledger.alert?.text ?? 'без алертов'}`
      : '',
    withdrawEtaStatus:
      payout.sample > 0
        ? `срок вывода: ${payout.source === 'observed' ? `факт ${payout.effectiveHours} ч` : `правило ${payout.configuredHours} ч`} · медиана ${payout.medianHours ?? '—'} ч по ${payout.sample} · p90 ${payout.p90Hours ?? '—'} · медленнее ${payout.breaches} (${payout.breachRate}%)`
        : '',
    funnelStatus:
      funnel.usersWithInventory > 0
        ? `вывод: ${funnel.belowUsers}/${funnel.usersWithInventory} ниже минимума · застряло ${funnel.stuckSaleValue}`
        : '',
    streakStatus:
      streak.last30Claims > 0
        ? `серия: ${streak.last30Claims} наград за 30 дн · ${streak.last30Cost} ₽ · ${streak.shareOfGgr30}% GGR${streakAlert ? ` · ${streakAlert.title}` : ''}`
        : '',
    alerts,
    adminUrl: PUBLIC_URL ? `${PUBLIC_URL}/admin` : '',
  });
}

async function runDigestJob(): Promise<{ ok: boolean; detail: string }> {
  if (digestTarget().kind === 'none') {
    return { ok: true, detail: 'локальный превью (опционально: TELEGRAM_BOT_TOKEN/CHAT_ID или OWNER_WEBHOOK_URL)' };
  }
  const now = new Date();
  if (now.getUTCHours() < digestHour()) return { ok: true, detail: `ждём ${digestHour()}:00 UTC` };
  const date = now.toISOString().slice(0, 10);
  const last = getSetting<{ date?: string }>('owner_digest_last');
  if (last?.date === date) return { ok: true, detail: 'уже отправлен сегодня' };
  const sent = await sendDigestText(ownerDigestText());
  if (sent.ok) {
    saveSetting('owner_digest_last', { date, at: now.toISOString(), channel: sent.detail });
    addAudit({
      id: randomUUID(),
      at: now.toISOString(),
      actor: 'automation',
      action: 'owner_digest',
      target: 'владелец',
      detail: sent.detail,
    });
  }
  return sent;
}

function ledgerHistory(): LedgerRun[] {
  const raw = getSetting<LedgerRun[]>(LEDGER_RUNS_KEY);
  return Array.isArray(raw) ? raw : [];
}

function recordLedgerRun(
  result: Awaited<ReturnType<typeof reconcileLedger>>,
  source: LedgerRun['source'],
  startedAt: number,
): ReturnType<typeof summariseLedgerRuns> {
  const history = appendLedgerRun(ledgerHistory(), {
    at: result.checkedAt,
    ok: result.ok,
    users: result.users,
    ledgerUsers: result.ledgerUsers,
    mismatchCount: result.mismatchCount,
    uncovered: Math.max(0, result.users - result.ledgerUsers),
    source,
    durationMs: Date.now() - startedAt,
  });
  saveSetting(LEDGER_RUNS_KEY, history);
  return summariseLedgerRuns(history);
}

async function runLedgerJob(): Promise<{ ok: boolean; detail: string }> {
  const startedAt = Date.now();
  const result = await reconcileLedger();
  const summary = recordLedgerRun(result, 'auto', startedAt);
  return {
    ok: result.ok,
    detail: result.ok
      ? `сходится · профилей ${result.users} · серия ${summary.stableSince}`
      : `расхождений ${result.mismatchCount} из ${result.users} · новых ${summary.newMismatches}`,
  };
}

async function runBattlesJob(): Promise<{ ok: boolean; detail: string }> {
  const cutoff = Date.now() - STALE_BATTLE_MS;
  const stale = allBattles().filter(
    (battle) => battle.status === 'waiting' && new Date(battle.createdAt).getTime() < cutoff,
  );
  for (const battle of stale) {
    refundBattle(battle, 'автоотмена: лобби не собралось');
  }
  const expiredMines = expireMines();
  const hours = Math.round(STALE_BATTLE_MS / 3_600_000);
  const parts = [
    stale.length === 0 ? `мёртвых лобби нет · порог ${hours} ч` : `отменено ${stale.length} · ставки возвращены`,
  ];
  if (expiredMines > 0) parts.push(`мины: возвращено ${expiredMines}`);
  return { ok: true, detail: parts.join(' · ') };
}

/**
 * Мягкий возврат: игрок с историей ставок, который пропал на 3–21 день и почти
 * обнулился, получает половину капли дня. Не чаще раза в неделю на профиль,
 * только через леджер и с уведомлением. Это дешевле скидок и возвращает тех,
 * кто уже приносил маржу.
 */
async function runRetentionJob(): Promise<{ ok: boolean; detail: string }> {
  const sentRaw = getSetting<Record<string, string>>('retention_sent');
  const sent: Record<string, string> = sentRaw && typeof sentRaw === 'object' ? { ...sentRaw } : {};
  const now = Date.now();
  const day = 24 * 3_600_000;
  const amount = Math.max(50, Math.round(economy().dailyBonus / 2));
  let granted = 0;
  for (const user of allUsers()) {
    if (granted >= 200) break;
    if (user.blocked || !user.ageConfirmedAt || user.stats.spent <= 0) continue;
    if (selfExcluded(user)) continue;
    if (user.balance >= economy().dailyBonus * 3) continue;
    const lastSent = sent[user.id] ? new Date(sent[user.id]).getTime() : 0;
    if (now - lastSent < 7 * day) continue;
    const stamps = [
      ...user.ledger.map((entry) => new Date(entry.at).getTime()),
      ...user.history.map((entry) => new Date(entry.at).getTime()),
    ].filter((value) => Number.isFinite(value));
    const lastActivity = stamps.length ? Math.max(...stamps) : 0;
    const idle = now - lastActivity;
    if (idle < 3 * day || idle > 21 * day) continue;
    applyBalance(user, amount, 'bonus', 'бонус за возвращение');
    addHistory(user, {
      id: randomUUID(),
      kind: 'bonus',
      title: `С возвращением: +${amount}`,
      value: amount,
      at: new Date().toISOString(),
      detail: `пауза ${Math.round(idle / day)} дн.`,
    });
    notify(user, {
      kind: 'bonus',
      title: `С возвращением! +${amount} ₽`,
      body: 'Бонус уже на балансе — можно открыть кейс',
    });
    sent[user.id] = new Date().toISOString();
    counters.retentionBonuses += 1;
    granted += 1;
  }
  if (granted > 0) {
    const cutoff = now - 60 * day;
    for (const [id, at] of Object.entries(sent)) {
      if (new Date(at).getTime() < cutoff) delete sent[id];
    }
    saveSetting('retention_sent', sent);
    addAudit({
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: 'automation',
      action: 'retention_bonus',
      target: 'автопилот',
      detail: `бонусов ${granted} по ${amount} ₽`,
    });
  }
  return {
    ok: true,
    detail: granted > 0 ? `вернули ${granted} · по ${amount} ₽` : 'некому возвращаться',
  };
}

/** Ежедневная проверка всех оболочек; при отсутствии сборки задача честно падает. */
async function runOgJob(): Promise<{ ok: boolean; detail: string }> {
  if (!existsSync(SHELL_PATH)) return { ok: false, detail: 'нет сборки dist — запустите npm run build' };
  const result = executeOgBatch('all', 80, 'auto');
  return {
    // Замечание в одном теге — не падение задачи; ниже 90 или пустой прогон — да.
    ok: result.checked > 0 && result.below90 === 0,
    detail: `${result.checked} страниц · средний ${result.average} · замечаний ${result.failed} · ниже 90 ${result.below90}`,
  };
}

async function runJob(id: JobId): Promise<JobState> {
  const state = jobStates.get(id)!;
  if (state.running) return state;
  state.running = true;
  try {
    const runners: Record<JobId, () => Promise<{ ok: boolean; detail: string }>> = {
      ledger: runLedgerJob,
      battles: runBattlesJob,
      race: runRaceJob,
      retention: runRetentionJob,
      digest: runDigestJob,
      og: runOgJob,
      profit: runProfitGuardJob,
    };
    const result = await runners[id]();
    state.lastOk = result.ok;
    state.lastDetail = result.detail;
  } catch (error) {
    state.lastOk = false;
    state.lastDetail = error instanceof Error ? error.message : 'ошибка задачи';
    console.warn('[automation]', id, error);
  } finally {
    state.lastRunAt = new Date().toISOString();
    state.running = false;
  }
  return state;
}

function scheduleJob(id: JobId, initialDelayMs: number) {
  const state = jobStates.get(id)!;
  const tick = () => {
    void runJob(id);
    state.nextRunAt = new Date(Date.now() + state.everyMs).toISOString();
  };
  const first = setTimeout(() => {
    tick();
    const timer = setInterval(tick, state.everyMs);
    timer.unref();
  }, initialDelayMs);
  first.unref();
  state.nextRunAt = new Date(Date.now() + initialDelayMs).toISOString();
}

/**
 * После обновления или рестарта добираем текущую и прошлую недели из леджера,
 * чтобы таблица и расчёт не начинались с нуля. Живые счётчики точнее, но леджер
 * лучше, чем ничего.
 */
function seedRaceLive() {
  const now = new Date();
  const currentStart = isoWeekStartUtc(now);
  const currentEnd = new Date(currentStart);
  currentEnd.setUTCDate(currentEnd.getUTCDate() + 7);
  const previous = previousWeekWindow(now);
  const windows = [
    { key: isoWeekKey(now), start: currentStart.getTime(), end: Math.min(Date.now(), currentEnd.getTime()) },
    { key: previous.key, start: previous.start.getTime(), end: previous.end.getTime() - 1 },
  ];
  let changed = false;
  for (const window of windows) {
    if (raceLive.weeks[window.key]) continue;
    const ranking = raceRanking(window.start, window.end);
    const money = moneyWindow(window.start, window.end);
    if (!ranking.length && money.stakes <= 0) continue;
    raceLive.weeks[window.key] = {
      rows: Object.fromEntries(ranking.map((row) => [row.userId, row.wagered])),
      stakes: money.stakes,
      payout: money.payout,
    };
    changed = true;
  }
  if (changed) flushRaceLive();
}

if (AUTOMATION_ON) {
  scheduleJob('battles', 30_000);
  scheduleJob('ledger', 45_000);
  scheduleJob('race', 90_000);
  scheduleJob('retention', 120_000);
  scheduleJob('digest', 240_000);
  scheduleJob('og', 600_000);
  scheduleJob('profit', 300_000);
}

function jobsSnapshot(): JobState[] {
  return [...jobStates.values()].map((state) => ({ ...state }));
}


/* ─────────────────────────── гонка недели ─────────────────────────── */


interface RaceWeekLive {
  rows: Record<string, number>;
  stakes: number;
  payout: number;
}

interface RaceLive {
  weeks: Record<string, RaceWeekLive>;
}

let raceLive: RaceLive = (() => {
  const stored = getSetting<RaceLive>('race_live');
  return stored && stored.weeks && typeof stored.weeks === 'object' ? stored : { weeks: {} };
})();
let raceFlushTimer: NodeJS.Timeout | null = null;

function raceWeekLive(week = isoWeekKey()): RaceWeekLive {
  const current = raceLive.weeks[week];
  if (current) return current;
  const created: RaceWeekLive = { rows: {}, stakes: 0, payout: 0 };
  raceLive.weeks[week] = created;
  // Держим только последние 6 недель: этого хватает для расчёта и истории.
  const keys = Object.keys(raceLive.weeks).sort();
  for (const key of keys.slice(0, Math.max(0, keys.length - 6))) delete raceLive.weeks[key];
  return created;
}

function scheduleRaceFlush() {
  if (raceFlushTimer) return;
  raceFlushTimer = setTimeout(() => {
    raceFlushTimer = null;
    saveSetting('race_live', raceLive);
  }, 15_000);
  raceFlushTimer.unref();
}

function flushRaceLive() {
  if (raceFlushTimer) {
    clearTimeout(raceFlushTimer);
    raceFlushTimer = null;
  }
  saveSetting('race_live', raceLive);
}

function trackRaceWager(userId: string, amount: number) {
  if (amount <= 0) return;
  const week = raceWeekLive();
  week.rows[userId] = (week.rows[userId] ?? 0) + amount;
  week.stakes += amount;
  scheduleRaceFlush();
}

function trackRacePayout(value: number) {
  if (value <= 0) return;
  raceWeekLive().payout += value;
  scheduleRaceFlush();
}

/** Отменённый баттл возвращает ставку — она не должна оставаться в обороте гонки. */
function trackRaceRefund(userId: string, amount: number) {
  if (amount <= 0) return;
  const week = raceWeekLive();
  week.rows[userId] = Math.max(0, (week.rows[userId] ?? 0) - amount);
  week.stakes = Math.max(0, week.stakes - amount);
  scheduleRaceFlush();
}

// Каждый предмет, выданный реальному игроку, сразу попадает в недельный GGR и в дневные деньги (смоук-ботов отсекаем).
setHistoryHook((user, entry) => {
  if (!isTestAccountName(user.name)) {
    trackHistoryMoney(user.id, entry);
  }
  if (!['open', 'upgrade', 'contract', 'battle', 'mines', 'plinko', 'dice', 'wheel', 'crash'].includes(entry.kind)) return;
  if (entry.value > 0 && !isTestAccountName(user.name)) trackRacePayout(entry.value);
});

setLedgerHook((user, entry) => {
  if (!isTestAccountName(user.name)) {
    trackLedgerMoney(user.id, entry);
  }
  if ((entry.kind === 'battle' || entry.kind === 'game') && entry.amount > 0 && (entry.note ?? '').includes('возврат')) {
    if (!isTestAccountName(user.name)) trackRaceRefund(user.id, entry.amount);
  }
});

function raceConfig(): RaceConfig {
  return normalizeRaceConfig(getSetting('race') ?? DEFAULT_RACE, DEFAULT_RACE);
}

function raceResults(): RaceResult[] {
  const raw = getSetting<RaceResult[]>('race_results');
  return Array.isArray(raw) ? raw : [];
}

/** Топ игроков по ставкам за окно. Считаем по леджеру, а не по клиентскому счётчику. */
function raceRanking(startMs: number, endMs: number) {
  const rows: { userId: string; name: string; wagered: number }[] = [];
  for (const user of allUsers()) {
    let wagered = 0;
    for (const entry of user.ledger) {
      if ((entry.kind !== 'purchase' && entry.kind !== 'battle' && entry.kind !== 'game') || entry.amount >= 0) continue;
      const at = new Date(entry.at).getTime();
      if (at >= startMs && at <= endMs) wagered += -entry.amount;
    }
    if (wagered > 0) rows.push({ userId: user.id, name: user.name, wagered });
  }
  return rows.sort((a, b) => b.wagered - a.wagered);
}

function raceSnapshot(now: Date = new Date()) {
  const config = raceConfig();
  const start = isoWeekStartUtc(now);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 7);
  const week = raceWeekLive(isoWeekKey(now));
  const ggr = week.stakes - week.payout;
  const pool = racePool(ggr, config);
  const ranking = Object.entries(week.rows)
    .map(([userId, wagered]) => ({ userId, name: userById(userId)?.name ?? 'игрок', wagered }))
    .filter((row) => row.wagered > 0)
    .sort((a, b) => b.wagered - a.wagered);
  const preview = splitPrize(pool, config.prizes.length, config.prizes);
  return {
    config,
    week: {
      key: isoWeekKey(now),
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      ggr,
      pool,
      prizePreview: preview,
    },
    leaders: ranking.slice(0, 20).map((row, index) => ({
      place: index + 1,
      name: row.name,
      wagered: row.wagered,
      prize: preview[index] ?? 0,
    })),
  };
}

/** Локальный расчёт начала ISO-недели, чтобы не тянуть лишний импорт в горячий путь. */
function isoWeekStartUtc(now: Date): Date {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - (day - 1));
  return date;
}

/**
 * Расчёт прошлой недели. Идемпотентен: результат недели хранится в настройках,
 * поэтому рестарт или повторный запуск не заплатит дважды.
 */
async function settleRace() {
  const { key, start, end } = previousWeekWindow();
  const results = raceResults();
  const existing = results.find((result) => result.week === key);
  if (existing) return { result: existing, created: false };

  const config = raceConfig();
  const live = raceLive.weeks[key];
  const ggr = live ? live.stakes - live.payout : moneyWindow(start.getTime(), end.getTime() - 1).ggr;
  const ranking = live
    ? Object.entries(live.rows)
        .map(([userId, wagered]) => ({ userId, name: userById(userId)?.name ?? 'игрок', wagered }))
        .filter((row) => row.wagered > 0)
        .sort((a, b) => b.wagered - a.wagered)
    : raceRanking(start.getTime(), end.getTime() - 1);
  const pool = racePool(ggr, config);
  const top = ranking.slice(0, config.prizes.length);
  const amounts = splitPrize(pool, top.length, config.prizes);
  const places = top.map((row, index) => ({
    place: index + 1,
    userId: row.userId,
    name: row.name,
    wagered: row.wagered,
    prize: amounts[index] ?? 0,
  }));

  for (const place of places) {
    if (place.prize <= 0) continue;
    const user = userById(place.userId);
    if (!user) continue;
    applyBalance(user, place.prize, 'bonus', `гонка недели ${key}`, `race:${key}:${place.place}`);
    notify(user, {
      kind: 'bonus',
      title: `Гонка недели: ${place.place} место`,
      body: `+${place.prize} ₽ за оборот ${place.wagered}.`,
    });
    updateUser(user);
  }

  const result: RaceResult = {
    week: key,
    settledAt: new Date().toISOString(),
    ggr,
    pool,
    places,
  };
  saveSetting('race_results', [result, ...results].slice(0, 26));
  counters.raceSettlements += 1;
  counters.racePrizeTotal += places.reduce((sum, place) => sum + place.prize, 0);
  addAudit({
    id: randomUUID(),
    at: result.settledAt,
    actor: 'system',
    action: 'race_settled',
    target: key,
    detail: `фонд ${pool} из GGR ${ggr} · мест ${places.length}`,
  });
  return { result, created: true };
}

async function runRaceJob(): Promise<{ ok: boolean; detail: string }> {
  try {
    const { result, created } = await settleRace();
    return {
      ok: true,
      detail: created
        ? `${result.week}: фонд ${result.pool}, мест ${result.places.length}`
        : `${result.week} уже рассчитана (${result.pool} ₽)`,
    };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : 'расчёт не прошёл' };
  }
}

app.get('/api/race', async (req, reply) => {
  reply.header('cache-control', 'public, max-age=20');
  const now = new Date();
  return {
    ...raceSnapshot(now),
    past: raceResults().slice(0, 8),
    generatedAt: now.toISOString(),
  };
});

app.get('/api/admin/race', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const snapshot = raceSnapshot();
  return {
    ...snapshot,
    past: raceResults().slice(0, 12),
    defaults: DEFAULT_RACE,
  };
});

app.put('/api/admin/race', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { config?: unknown };
  const incoming = body.config && typeof body.config === 'object' ? body.config : body;
  const source = incoming as Record<string, unknown>;
  const problems: string[] = [];
  for (const key of ['poolPercent', 'maxPool', 'minPool']) {
    if (!(key in source) || source[key] === undefined || source[key] === '') continue;
    const value = Number(source[key]);
    if (!Number.isFinite(value) || value < 0) problems.push(`${key}: нужно неотрицательное число`);
  }
  if (problems.length) {
    return reply.status(400).send({ error: `Гонка не сохранена: ${problems.join('; ')}`, code: 'race_invalid' });
  }
  const config = normalizeRaceConfig(
    { ...raceConfig(), ...source, updatedAt: new Date().toISOString(), updatedBy: 'admin' },
    DEFAULT_RACE,
  );
  saveSetting('race', config);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'race_updated',
    detail: `${config.enabled ? 'вкл' : 'выкл'} · ${config.poolPercent}% GGR · потолок ${config.maxPool}`,
  });
  return { ok: true, ...raceSnapshot(), past: raceResults().slice(0, 12) };
});

app.post('/api/admin/race/settle', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const { result, created } = await settleRace();
  return { ok: true, created, result, past: raceResults().slice(0, 12) };
});

/** Деньги за окно времени: та же логика, что в сериях, но без разбивки по дням. */
function moneyWindow(fromMs: number, toMs = Date.now(), options: { tests?: boolean } = {}) {
  const withTests = options.tests !== false;
  const users = withTests
    ? allUsers()
    : allUsers().filter((user) => !isTestAccountName(user.name));
  if (fromMs >= moneyTrackingSince().getTime() && withTests) {
    const tracked = trackedRange(fromMs, toMs);
    let newUsers = 0;
    for (const user of users) {
      if (user.createdAt && new Date(user.createdAt).getTime() >= fromMs && new Date(user.createdAt).getTime() <= toMs) {
        newUsers += 1;
      }
    }
    return { ...tracked, newUsers };
  }

  const active = new Set<string>();
  let stakes = 0;
  let payout = 0;
  let bonuses = 0;
  let deposits = 0;
  let newUsers = 0;
  for (const user of users) {
    if (user.createdAt && new Date(user.createdAt).getTime() >= fromMs) newUsers += 1;
    for (const entry of user.ledger) {
      const at = new Date(entry.at).getTime();
      if (at < fromMs || at > toMs) continue;
      active.add(user.id);
      if ((entry.kind === 'purchase' || entry.kind === 'battle' || entry.kind === 'game') && entry.amount < 0) stakes += -entry.amount;
      else if (entry.kind === 'deposit' && entry.amount > 0) deposits += entry.amount;
      else if (entry.kind === 'bonus' && entry.amount > 0 && entry.note !== 'стартовый баланс' && entry.note !== 'пополнение предпросмотра') bonuses += entry.amount;
    }
    for (const entry of user.history) {
      if (!['open', 'battle', 'mines', 'plinko', 'dice', 'wheel', 'crash'].includes(entry.kind) || entry.value <= 0) continue;
      const at = new Date(entry.at).getTime();
      if (at >= fromMs && at <= toMs) payout += entry.value;
    }
  }
  return {
    stakes,
    payout,
    bonuses,
    deposits,
    ggr: stakes - payout,
    net: stakes - payout - bonuses,
    active: active.size,
    newUsers,
  };
}

app.get('/api/admin/autopilot', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const today = moneyWindow(startOfDay.getTime(), now.getTime(), { tests: false });
  const week = moneyWindow(now.getTime() - 7 * 86_400_000, now.getTime(), { tests: false });
  const everyone = allUsers().filter((user) => !isTestAccountName(user.name));

  const pendingWithdrawals = everyone.flatMap((user) =>
    user.withdrawals
      .filter((request) => request.status === 'pending' || request.status === 'sent')
      .map((request) => ({ user, request })),
  );
  const oldestWithdrawalHours = pendingWithdrawals.reduce((max, entry) => {
    const created = new Date(entry.request.createdAt).getTime();
    return Number.isFinite(created) ? Math.max(max, (now.getTime() - created) / 3_600_000) : max;
  }, 0);
  const depositQueue = depositQueueSummary();
  const pendingDeposits = depositQueue.pending;
  const openTickets = allTickets().filter((ticket) => ticket.status !== 'closed').length;
  const kycPending = everyone.filter((user) => user.kyc.status === 'pending').length;
  const ledger = jobStates.get('ledger')!;
  const ledgerTrendNow = ledgerTrend(ledgerHistory());
  const storeOk = await storeHealthy();

  const alerts: { id: string; level: 'red' | 'amber' | 'info'; title: string; detail: string; to?: string }[] = [];
  const partnerReport = partnerProgramReport();
  const ipCounts = new Map<string, number>();
  for (const user of everyone) {
    if (!user.regIp) continue;
    ipCounts.set(user.regIp, (ipCounts.get(user.regIp) ?? 0) + 1);
  }
  const sharedIpClusters = [...ipCounts.values()].filter((count) => count >= 3).length;
  if (ledger.lastOk === false) {
    alerts.push({
      id: 'ledger',
      level: 'red',
      title: 'Леджер не сходится',
      detail: `${ledger.lastDetail}. Откройте сверку и backfill: расхождение — это потерянные или лишние начисления.`,
    });
  } else if (ledgerTrendNow.alert && ledgerTrendNow.alert.level !== 'ok') {
    alerts.push({
      id: 'ledger-trend',
      level: ledgerTrendNow.alert.level === 'critical' ? 'red' : 'amber',
      title: 'Тренд леджера грязный',
      detail: `${ledgerTrendNow.alert.text}. Сейчас баланс может сходиться, но история говорит о коррекциях: откройте «Леджер» и проверьте причину.`,
      to: '#admin-ledger',
    });
  }
  if (!anyPaymentsConfigured() && !DEV_LOGIN) {
    alerts.push({
      id: 'payments',
      level: 'amber',
      title: 'Боевые ключи шлюзов оплаты не заданы',
      detail: 'Подключите ключи ЮKassa или Crypto Pay перед пуском внешнего платного трафика.',
    });
  }
  const gift7 = giftReportFor(7);
  const giftAlert = giftShareAlert(gift7);
  if (giftAlert) {
    alerts.push({ ...giftAlert, to: '#admin-gifts' });
  }
  const realDays3 = [0, 1, 2].map((offset) => {
    const dayEnd = startOfDay.getTime() - offset * 86_400_000 + 86_400_000;
    const dayStart = dayEnd - 86_400_000;
    const win = moneyWindow(dayStart, dayEnd, { tests: false });
    return {
      date: new Date(dayStart).toISOString().slice(0, 10),
      turnover: win.stakes,
      net: win.net,
    };
  });
  const marginStreak = lowMarginStreak(realDays3);
  if (marginStreak) {
    alerts.push({
      id: 'margin-streak',
      level: 'red',
      title: 'Маржа ниже 5% три дня подряд',
      detail: `${marginStreak.text}. Откройте «Деньги»: сначала проверьте режимы, затем RTP и бонусы.`,
      to: '#admin-pnl',
    });
  }
  const funnel = withdrawalFunnelNow();
  const payoutNow = payoutEtaNow();
  // На малой выборке (меньше 5 игроков с инвентарём) алерт воронки вывода
  // статистически не значим и только шумит — не зажигаем.
  const funnelAlert = funnel.usersWithInventory >= 5 ? withdrawFunnelAlert(funnel) : null;
  if (payoutNow.sample >= 10 && payoutNow.breachRate >= 10) {
    alerts.push({
      id: 'withdraw-sla',
      level: 'amber',
      title: `Срок вывода: ${payoutNow.breaches} из ${payoutNow.sample} медленнее правила`,
      detail: `Медиана ${payoutNow.medianHours} ч, p90 ${payoutNow.p90Hours} ч, правило ${payoutNow.configuredHours} ч. Либо обновите ориентир, либо ускорьте отправку.`,
      to: '#admin-withdrawals',
    });
  }
  if (funnelAlert) {
    alerts.push({
      id: 'withdrawal-funnel',
      level: funnelAlert.level,
      title: funnelAlert.title,
      detail: funnelAlert.detail,
      to: '#admin-withdrawals',
    });
  }
  const ogLast = getSetting<{ at?: string; checked?: number; failed?: number }>(OG_LAST_BATCH_KEY);
  const ogAgeHours = ogLast?.at ? (now.getTime() - new Date(ogLast.at).getTime()) / 3_600_000 : Infinity;
  if (!ogLast?.at) {
    alerts.push({
      id: 'og-stale',
      level: 'info',
      title: 'OG ещё не проверялся',
      detail: 'Превью ссылок в чатах может быть пустым. Запустите пакетную проверку OG в админке.',
      to: '#admin-og',
    });
  } else if (Number.isFinite(ogAgeHours) && ogAgeHours >= 48) {
    alerts.push({
      id: 'og-stale',
      level: 'amber',
      title: `OG не проверялся ${Math.round(ogAgeHours)} ч`,
      detail: `${ogLast.checked ?? 0} страниц, замечаний ${ogLast.failed ?? 0}. Превью могло сломаться после правок title/картинки.`,
      to: '#admin-og',
    });
  }
  if (pendingWithdrawals.length > 0 && oldestWithdrawalHours >= 2) {
    alerts.push({
      id: 'withdrawals',
      level: 'amber',
      title: `Вывод ждёт ${Math.round(oldestWithdrawalHours)} ч`,
      detail: `Заявок в очереди: ${pendingWithdrawals.length}. Долгая очередь убивает доверие быстрее, чем RTP.`,
    });
  }
  if (pendingDeposits > 0) {
    alerts.push({
      id: 'deposits',
      level: depositQueue.stale > 0 ? 'red' : 'amber',
      title:
        depositQueue.stale > 0
          ? `Депозиты: ${depositQueue.stale} ждут больше суток`
          : `Скинов на приём: ${pendingDeposits}`,
      detail: `В очереди ${pendingDeposits}, старейшая ${depositQueue.oldestHours} ч, риск 40+ у ${depositQueue.highRisk}. Пакетная проверка — в разделе «Депозиты».`,
      to: '#admin-deposits',
    });
  }
  if (kycPending > 0) {
    alerts.push({
      id: 'kyc',
      level: 'amber',
      title: `KYC на проверке: ${kycPending}`,
      detail: 'Без проверки игрок не сможет вывести крупный предмет.',
    });
  }
  if (openTickets > 0) {
    alerts.push({
      id: 'tickets',
      level: 'info',
      title: `Обращений: ${openTickets}`,
      detail: 'Ответ в течение дня — самый дешёвый способ удержать игрока.',
    });
  }
  if (sharedIpClusters > 0) {
    alerts.push({
      id: 'multi_ip',
      level: 'info',
      title: `Похоже на мультиаккаунты: ${sharedIpClusters}`,
      detail: 'С одного IP создано 3+ профиля. Это может быть NAT или общий Wi-Fi: проверьте бонусы и выводы перед блокировкой.',
      to: '#admin-users',
    });
  }
  if (priceSource.kind !== 'steam') {
    alerts.push({
      id: 'prices',
      level: 'info',
      title: 'Алгоритмическая матрица цен Wear-EV',
      detail: 'EV и маржа синхронизированы по всем 5 износам CS2. При необходимости запустите sync-prices на VPS.',
    });
  }
  if (today.stakes >= 1000 && today.bonuses > today.stakes * 0.03) {
    alerts.push({
      id: 'bonuses',
      level: 'amber',
      title: 'Бонусы выше 3 % оборота',
      detail: `Сегодня бонусы ${today.bonuses} при ставках ${today.stakes}. Проверьте акции и квесты.`,
    });
  }
  if (today.stakes >= 5000 && today.net < 0) {
    alerts.push({
      id: 'negative',
      level: 'info',
      title: 'День в минусе по марже',
      detail: `Ставки ${today.stakes}, выдача ${today.payout}, бонусы ${today.bonuses}. На дистанции смотрите неделю, а не день.`,
    });
  }
  if (!process.env.STEAM_REALM && !DEV_LOGIN) {
    alerts.push({
      id: 'steam',
      level: 'info',
      title: 'Боевой домен Steam OpenID не задан',
      detail: 'Укажите STEAM_REALM перед переключением на внешний прод-домен.',
    });
  }
  if (partnerReport.totals.review > 0) {
    alerts.push({
      id: 'partners-review',
      level: 'amber',
      title: `Рефералов на проверке: ${partnerReport.totals.review}`,
      detail: 'Совпал IP приглашённого и партнёра. Комиссия не начислена — подтвердите или отклоните в блоке «Партнёры».',
      to: '#admin-partners',
    });
  }
  for (const anomaly of partnerReport.anomalies) {
    alerts.push({
      id: `partner-channel-${anomaly.source}`,
      level: anomaly.level,
      title: anomaly.title,
      detail: anomaly.detail,
      to: '#admin-partners',
    });
  }
  for (const [index, text] of partnerReport.alerts
    .filter((entry) => !entry.includes('на проверке'))
    .slice(0, 2)
    .entries()) {
    alerts.push({
      id: `partners-${index}`,
      level: 'info',
      title: 'Партнёрка: проверьте',
      detail: text,
      to: '#admin-partners',
    });
  }

  return {
    generatedAt: now.toISOString(),
    automation: {
      enabled: AUTOMATION_ON,
      battleTtlMinutes: Math.round(STALE_BATTLE_MS / 60_000),
      priceSyncAuto: process.env.PRICE_SYNC_AUTO === 'on',
      digestHour: digestHour(),
      startedAt: AUTOMATION_STARTED_AT,
    },
    today,
    week,
    freeCase: {
      enabled: FREE_CASE_ENABLED,
      ...freeCaseWindow(startOfDay.getTime()),
      rules: FREE_CASE_RULES,
      baseEv: Math.round(dailyCaseRecord()?.ev ?? 0),
    },
    partners: {
      partners: partnerReport.totals.partners,
      active: partnerReport.totals.active,
      paid30d: partnerReport.totals.paid30d,
      cac: partnerReport.totals.cac,
      topShare: partnerReport.totals.topShare,
      review: partnerReport.totals.review,
      pending: partnerReport.totals.pending,
    },
    queues: {
      pendingWithdrawals: pendingWithdrawals.length,
      oldestWithdrawalHours: Math.round(oldestWithdrawalHours * 10) / 10,
      pendingDeposits,
      kycPending,
      openTickets,
      withdrawEta: {
        source: payoutNow.source,
        sample: payoutNow.sample,
        medianHours: payoutNow.medianHours,
        p90Hours: payoutNow.p90Hours,
        effectiveHours: payoutNow.effectiveHours,
        configuredHours: payoutNow.configuredHours,
        breaches: payoutNow.breaches,
        breachRate: payoutNow.breachRate,
      },
    },
    jobs: jobsSnapshot(),
    alerts,
    health: {
      store: storeOk ? 'ok' : 'degraded',
      sse: pubsub.kind,
      payments: anyPaymentsConfigured(),
      steamLogin: Boolean(process.env.STEAM_REALM),
      prices: priceSource,
      ledger: ledger.lastOk,
      digest: digestTarget().kind,
    },
  };
});

/** Превью дайджеста: владелец видит ровно то, что придёт в Telegram. */
app.get('/api/admin/digest', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  return {
    target: digestTarget().kind,
    hour: digestHour(),
    last: getSetting<{ date?: string; at?: string; channel?: string }>('owner_digest_last') ?? null,
    preview: ownerDigestText(),
  };
});

/** Тестовая отправка не меняет отметку «отправлено сегодня». */
app.post('/api/admin/digest/test', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const sent = await sendDigestText(ownerDigestText());
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'owner_digest_test',
    target: 'владелец',
    detail: sent.ok ? `тест · ${sent.detail}` : `ошибка · ${sent.detail}`,
  });
  return sent;
});

app.post('/api/admin/autopilot/run', async (req, reply) => {
  if (adminDenied(req, reply)) return;
  const body = (req.body ?? {}) as { job?: string };
  const job = (['ledger', 'battles', 'race', 'retention', 'digest', 'og', 'profit'] as const).find((id) => id === body.job) ?? null;
  if (!job) return reply.status(400).send({ error: 'Неизвестная задача', code: 'bad_job' });
  const result = await runJob(job);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: 'admin',
    action: 'automation_run',
    detail: `${job}: ${result.lastDetail}`,
  });
  return { ok: true, job: result };
});

// На старте автоматически вычищаем артефакты автотестов из ленты, тикетов и леджера,
// приводим профиль предпросмотра к константам и пересобираем дневную книгу кассы.
const bootCleanup = purgeAutomatedSmokeData(
  isAutomatedSmokeAccountName,
  [DEV_PREVIEW_NAME, 'bubs_preview'],
  DEV_PREVIEW_STEAM_ID,
);
const bootPreviewSync = reconcilePreviewOwnerAccount();
rebuildMoneyDaysFromUsers(
  allUsers().filter((u) => !isTestAccountName(u.name) && !isAutomatedSmokeAccountName(u.name)),
);
if (bootCleanup.removedUsers > 0 || bootCleanup.removedFeedDrops > 0 || bootPreviewSync.corrected) {
  saveSetting(LEDGER_RUNS_KEY, []);
  void reconcileLedger().then((fresh) => recordLedgerRun(fresh, 'auto', Date.now()));
}

seedRaceLive();

ensureArenaChallengerLobbies();

resumeBattleTimers();

await app.listen({ port: PORT, host: HOST });
app.log.info(
  `BUBS DROP готов: http://${HOST}:${PORT} · кейсов ${caseCount()} · предметов ${itemCount()} · оплата: ${
    [paymentsConfigured() ? 'ЮKassa' : '', cryptopayConfigured() ? 'Crypto Pay' : ''].filter(Boolean).join(' + ') || 'стендовая касса'
  } · SSE: ${pubsub.kind === 'redis' ? 'redis' : 'память'} · dev-вход: ${DEV_LOGIN ? 'вкл' : 'выкл'}`,
);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    app.log.info(`получен ${signal}, закрываемся`);
    try {
      await app.close();
      flushRaceLive();
      flushMoneyDays();
      await flushNow();
      await pubsub.close();
    } finally {
      process.exit(0);
    }
  });
}
