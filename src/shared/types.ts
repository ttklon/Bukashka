import type { VipView } from './vip.ts';
/** Общие типы контракта API. Импортируются и сервером, и клиентом. */

export type Rarity =
  | 'Consumer Grade'
  | 'Industrial Grade'
  | 'Mil-Spec Grade'
  | 'Restricted'
  | 'Classified'
  | 'Covert'
  | 'Extraordinary'
  | 'Contraband';

export type Wear =
  | 'Factory New'
  | 'Minimal Wear'
  | 'Field-Tested'
  | 'Well-Worn'
  | 'Battle-Scarred';

export interface Skin {
  id: string;
  name: string;
  image: string;
  rarity: Rarity;
  category: string;
}

export interface Item {
  id: string;
  name: string;
  image: string;
  rarity: Rarity;
  wear: Wear;
  float: number;
  price: number;
  category: string;
}

export interface CaseItem {
  skin: Skin;
  price: number;
  /** Минимальная цена в Battle-Scarred (₽). */
  minPrice?: number;
  /** Максимальная цена в Factory New (₽). */
  maxPrice?: number;
  chance: number;
  tier: Rarity;
  /** Непрерывный диапазон билетов в шкале 1..100 000 для проверки ролла. */
  ticketFrom?: number;
  ticketTo?: number;
}

export interface CaseSummary {
  id: string;
  name: string;
  image: string;
  price: number;
  items: number;
  released: string;
  accent: string;
  topItem: { name: string; image: string; price: number };
  /** Шанс самого дорогого предмета — для метки «топ-дроп» на витрине. */
  topChance?: number;
  /** Во сколько раз топ-дроп дороже кейса: понятная мера риска для фильтра. */
  risk?: { multiplier: number; level: 'low' | 'mid' | 'high' };
  /** Подборки по оружию: считаются по содержимому на сервере. */
  tags?: string[];
  /** Активная скидка горячей ротации с проверкой минимальной маржи владельца. */
  flash?: { oldPrice: number; discountPct: number; endsAt: string } | null;
  /** Признак опубликованного авторского кейса. */
  custom?: boolean;
}

export interface CaseDetails extends CaseSummary {
  contents: CaseItem[];
  odds: { tier: Rarity; chance: number; color: string }[];
  ev: number;
  houseEdge: number;
}

export interface InventoryItem {
  uid: string;
  item: Item;
  caseId: string;
  caseName: string;
  obtainedAt: string;
}

export type WithdrawalStatus = 'pending' | 'hold' | 'sent' | 'done' | 'cancelled' | 'failed';

/** Причина паузы вывода: её видит игрок, а не только админ. */
export type HoldReason =
  | 'kyc'
  | 'trade_link'
  | 'steam_guard'
  | 'fraud_check'
  | 'payment_check'
  | 'manual_review';

export type LedgerKind =
  | 'deposit'
  | 'purchase'
  | 'sale'
  | 'bonus'
  | 'adjust'
  | 'upgrade'
  | 'referral'
  | 'battle'
  | 'game';

export interface LedgerEntry {
  id: string;
  at: string;
  kind: LedgerKind;
  amount: number;
  balanceAfter: number;
  ref?: string;
  note?: string;
}

export type InvoiceStatus = 'pending' | 'paid' | 'cancelled';

export interface Invoice {
  id: string;
  userId: string;
  amount: number;
  status: InvoiceStatus;
  provider: string;
  providerId?: string;
  confirmationUrl?: string;
  /** Сколько просил криптопровайдер и в какой монете — для сверки, а не для баланса. */
  providerAmount?: number;
  providerAsset?: string;
  createdAt: string;
  paidAt?: string;
  cancelledAt?: string;
  /** Канал, с которого начали пополнение; нужен воронке после оплаты. */
  source?: string;
}

/** Промокод создаётся в админке; начисления идут через леджер, как любая другая операция. */
export interface PromoCode {
  id: string;
  code: string;
  /** Тип промокода: 'deposit_percent' (% к следующему пополнению, стандарт GGDrop/MyCSGO) или 'balance' (прямые капли). */
  kind?: 'balance' | 'deposit_percent';
  amount: number;
  /** Для deposit_percent: процент буста к пополнению (5..50). */
  percent?: number;
  /** Минимальный депозит для срабатывания или прямого промокода. */
  minDeposit?: number;
  /** Сбросить ли 24ч-кулдаун Барабана Бонусов при активации (механика GGDrop HELLA13). */
  freeDrumSpin?: boolean;
  maxUses: number;
  uses: number;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  active: boolean;
}

export interface WithdrawalRequest {
  id: string;
  /** Самый ценный предмет набора: поле остаётся для старых заявок и совместимости API. */
  item: InventoryItem;
  /**
   * Набор на вывод. Один предмет тоже хранится здесь; старые заявки без поля
   * читаются через `withdrawalItems()` — сервер и UI не должны падать на истории.
   */
  items?: InventoryItem[];
  status: WithdrawalStatus;
  /** Заполняется только на паузе, очищается при отправке оффера. */
  holdReason?: HoldReason;
  createdAt: string;
  updatedAt: string;
  /** Когда оффер ушёл в Steam — база для фактического срока. */
  sentAt?: string;
  /** Когда предмет реально выдан; старые заявки считаются по updatedAt. */
  doneAt?: string;
  failedAt?: string;
  cancelledAt?: string;
  tradeUrl: string;
  note?: string;
  offerId?: string;
  offerUrl?: string;
}

export interface HistoryEntry {
  id: string;
  kind: 'open' | 'upgrade' | 'contract' | 'sale' | 'bonus' | 'withdraw' | 'deposit' | 'battle' | 'mines' | 'plinko' | 'dice' | 'crash' | 'wheel';
  title: string;
  /** Кейс-источник для отчётов; 'daily' — бесплатный кейс дня. */
  caseId?: string;
  item?: Item;
  value: number;
  at: string;
  detail?: string;
}

export type KycStatus = 'none' | 'pending' | 'verified' | 'rejected';

export interface KycState {
  status: KycStatus;
  requestedAt?: string;
  reviewedAt?: string;
  note?: string;
}

/** Комиссия партнёра, удержанная на проверку депозита и клоубэка. */
export interface ReferralPayout {
  id: string;
  /** Кто пополнил: по нему можно отозвать выплату. */
  inviteeId: string;
  inviteeCode: string;
  inviteeName: string;
  amount: number;
  percent: number;
  /** 1 — прямая ставка, 2 — комиссия наставника. */
  level: 1 | 2;
  createdAt: string;
  availableAt: string;
  status: 'pending' | 'paid' | 'clawed';
  paidAt?: string | null;
  clawedAt?: string | null;
  source?: string | null;
}

/** Режимы, по которым владелец видит отдельный оборот и выплаты. */
export const PLAY_MODES = ['cases', 'games', 'battles', 'upgrade', 'contract'] as const;
export type PlayMode = (typeof PLAY_MODES)[number];

/** Человеческие названия режимов: одни и те же в P&L, дайджесте и CSV. */
export const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  cases: 'кейсы',
  games: 'мини-игры',
  battles: 'баттлы',
  upgrade: 'апгрейд',
  contract: 'раскладка',
};

export interface ModeStats {
  /** Ставка: деньги для кейсов/игр/баттлов, стоимость предметов для обменов. */
  stake: number;
  payout: number;
}

export interface User {
  id: string;
  createdAt: string | null;
  name: string;
  avatar: string;
  steamId: string | null;
  tradeUrl: string;
  balance: number;
  inventory: InventoryItem[];
  history: HistoryEntry[];
  stats: {
    opened: number;
    spent: number;
    won: number;
    best: number;
    upgrades: number;
    contracts: number;
    /** Пожизненные счётчики для достижений: история обрезается, счётчик — нет. */
    battles?: number;
    sales?: number;
    /** Сколько стоили проданные предметы и сколько реально выплачено: разница — заработок на sellback. */
    soldValue?: number;
    soldPayout?: number;
    /** Пожизненная стоимость бонусов, включая акции, но без dev-стартового баланса. */
    bonusValue?: number;
    /** Выигрыши в апгрейде: это обмен предметами, а не ставка деньгами — в GGR не входят. */
    upgradeWon?: number;
    /** Выигрыши в контрактах и обменнике скинов: обмен предметами, не ставка деньгами. */
    contractWon?: number;
    changerWon?: number;
    exchanges?: number;
    /** Пожизненная арифметика по режимам: владелец видит, где именно остаётся маржа. */
    modes?: Partial<Record<PlayMode, ModeStats>>;
  };
  clientSeed: string;
  serverSeedHash: string;
  nonce: number;
  dailyClaimedAt: string | null;
  /** Публичная витрина профиля: по умолчанию выключена, включается игроком. */
  publicProfile?: boolean;
  /** Последняя выдача «Кейса дня»; null — ещё не получал. */
  freeCaseAt?: string | null;
  /** Снимок stats.spent на момент прошлой выдачи: нужен оборот после неё. */
  freeCaseWagerBase?: number;
  /** Журнал выдач кейса дня: переживает продажу предмета и обрезку истории. */
  freeCaseLog?: { at: string; value: number }[];
  /** Когда получена награда за семидневную серию; окно не даёт платить повторно. */
  streakRewardAt?: string | null;
  promos: string[];
  blocked: boolean;
  withdrawals: WithdrawalRequest[];
  depositedTotal: number;
  ledger: LedgerEntry[];
  limits: { dailySpend: number; dailyLoss: number; selfExclusionUntil: string | null };
  notifications: NotificationItem[];
  refCode: string;
  referredBy: string | null;
  /** UTM-метка, с которой пришёл приглашённый: youtube, telegram, direct… */
  refSource?: string | null;
  referralEarned: number;
  referralCredited: boolean;
  /** Выплаты комиссий: 7 дней удержания, затем освобождение или клоубэк. */
  referralPayouts?: ReferralPayout[];
  /** Первый платный кейс уже открыт: гарантия 110 % больше не срабатывает. */
  firstCaseGuaranteeUsed?: boolean;
  /** Комиссия не начислена автоматически: совпал IP с партнёром. Ждёт решения владельца. */
  referralReview?: 'same_ip' | 'approved' | 'rejected' | null;
  /** Когда реферал попал на проверку — для очереди в админке. */
  referralReviewAt?: string | null;
  depositBonusUsed: boolean;
  regIp: string | null;
  lastIp: string | null;
  kyc: KycState;
  /** Подтверждение 18+ при первом действии с деньгами; null — ещё не подтверждено. */
  ageConfirmedAt: string | null;
  /** Опыт за оборот; уровень считается из него, а не хранится отдельно. */
  xp: number;
  /** Сколько уровней уже оплачено наградой — защита от повторного начисления. */
  rewardedLevel: number;
  quests: QuestState;
  rakeback: RakebackState;
  /** Когда выдан приветственный бонус; null — профиль создан до включения бонуса. */
  welcomeBonusAt: string | null;
  /** Статус VIP и прогресс до следующего уровня; считается сервером от депозитов. */
  vip?: VipView;
  /** Активный раунд краша: сервер хранит точку краша, клиент её не видит. */
  crash: CrashRound | null;
  /** Последний завершённый раунд краша — чтобы после перезагрузки был результат. */
  crashLast: CrashResult | null;
  /** Пожизненный прогресс по кейсам: витрина профиля, не влияет на шансы. */
  caseStats?: Record<string, CaseStat>;
  /** Последние открытия для самостоятельной проверки provably fair. */
  fairReceipts?: FairReceipt[];
  /** Раскрытые серверные сиды: нужны, чтобы проверить старые роллы после ротации. */
  seedArchive?: SeedArchiveEntry[];
  /** Временный буст к следующему депозиту из Барабана бонусов (2 ч). */
  activeDepositCoupon?: DepositCoupon | null;
  lastDrumSpinAt?: string | null;
  /** Забранные уровни сезонного Event Pass «Операция АРЕНА». */
  eventClaimedLevels?: number[];
  /** Закреплённый игроком целевой скин-мечта («Моя цель»). */
  goalItemId?: string | null;
  goalItem?: Item | null;
}

export interface DepositCoupon {
  percent: number;
  createdAt: string;
  expiresAt: string;
  label?: string;
  code?: string;
}

/** Прогресс игрока по конкретному кейсу; сбрасывается только вместе с профилем. */
export interface CaseStat {
  opens: number;
  spent: number;
  won: number;
  best: number;
  lastAt: string;
}

/**
 * Квитанция открытия: всё, что нужно для пересчёта ролла в браузере.
 * Серверный сид сюда не попадает — только его хеш до ротации.
 */
export interface FairReceipt {
  id: string;
  at: string;
  game: 'case';
  caseId: string;
  caseName: string;
  itemId: string;
  itemName: string;
  itemPrice: number;
  roll: string;
  nonce: number;
  clientSeed: string;
  serverSeedHash: string;
}

export interface SeedArchiveEntry {
  hash: string;
  seed: string;
  at: string;
}

export interface CrashRound {
  id: string;
  stake: number;
  startedAt: string;
  crashPoint: number;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  /** Цель авто-кэшаута; сервер сам зафиксирует её, даже если клиент опоздал. */
  autoCashout: number | null;
}

export interface CrashResult {
  id: string;
  stake: number;
  crashPoint: number;
  multiplier: number;
  payout: number;
  at: string;
  busted: boolean;
  serverSeed?: string;
  clientSeed?: string;
  nonce?: number;
}

/** Ежедневные квесты: прогресс живёт в профиле и сбрасывается по UTC. */
export interface QuestState {
  /** YYYY-MM-DD. */
  date: string;
  /** Накопленные значения по метрикам: opens, wagered, bestDrop и т.д. */
  counters: Record<string, number>;
  /** id выполненных и уже оплаченных квестов за этот день. */
  claimed: string[];
}

/** Недельный рейкбек: процент от оборота, начисляется раз в ISO-неделю. */
export interface RakebackState {
  /** YYYY-Www. */
  week: string;
  wagered: number;
  claimed: boolean;
}

export interface NotificationItem {
  id: string;
  at: string;
  kind: 'deposit' | 'withdraw' | 'ticket' | 'referral' | 'bonus';
  title: string;
  body?: string;
  read: boolean;
}

export type TicketStatus = 'open' | 'answered' | 'closed';

export interface TicketMessage {
  id: string;
  at: string;
  author: 'user' | 'support';
  text: string;
}

export interface Ticket {
  id: string;
  userId: string;
  subject: string;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  messages: TicketMessage[];
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  target?: string;
  detail?: string;
}

export type BattleStatus = 'waiting' | 'finished' | 'cancelled';

export interface BattleRoundSpec {
  caseId: string;
  caseName: string;
  caseImage: string;
  price: number;
}

export interface BattlePlayer {
  userId: string;
  name: string;
  avatar: string;
  team?: 0 | 1;
  value: number;
  item?: Item;
  /** Все выбитые предметы по раундам серийного баттла (1..5 кейсов). */
  roundDrops?: Item[];
  roll?: string;
}

export interface Battle {
  id: string;
  caseId: string;
  caseName: string;
  caseImage: string;
  /** Серия из 1..5 кейсов в одном баттле (первый кейс совпадает с caseId). */
  rounds?: BattleRoundSpec[];
  price: number;
  seats: number;
  /** Командный режим 2×2: места 0,1 (Альфа) против мест 2,3 (Браво). */
  teamMode?: boolean;
  winningTeam?: 0 | 1 | null;
  status: BattleStatus;
  players: BattlePlayer[];
  createdAt: string;
  finishedAt?: string;
  winnerId?: string;
  winnerName?: string;
  totalValue: number;
  /** Если лобби заполнено, здесь время старта: даём участникам шанс передумать. */
  startsAt?: string;
  /** Публичное лобби видно всем, приватное — только по коду и участникам. */
  visibility?: 'public' | 'private';
  /** Короткий код для приглашения (только у приватных лобби). */
  code?: string;
  /** sha256(id:пароль); сам пароль не хранится и не отдаётся клиенту. */
  passwordHash?: string;
  /** Правило определения победителя: Классика (high), Крейзи (crazy), Терминал — только последний раунд (terminal) или Джекпот по весу дропа (jackpot). */
  rule?: 'high' | 'crazy' | 'terminal' | 'jackpot';
  /** Протокол финального билета в режиме Джекпот (шкала 1..100 000). */
  jackpotDraw?: {
    winningTicket: number;
    unit: number;
    shares: { index: number; chance: number; ticketFrom: number; ticketTo: number }[];
  };
  /** sha256(seed) публикуется сразу — до результата. */
  seedHash: string;
  /** Сам сид не уходит клиенту, пока баттл не завершён. */
  seed?: string;
}

export interface DropEvent {
  id: string;
  userName: string;
  avatar: string;
  item: Item;
  caseId?: string;
  caseName: string;
  /** Цена входа: нужна для множителя дропа в живой ленте. */
  casePrice?: number;
  at: string;
}

export interface UpgradeResult {
  won: boolean;
  chance: number;
  roll: string;
  rollUnit?: number;
  direction?: 'under' | 'over';
  nonce: number;
  serverSeedHash: string;
  balance: number;
  removed: string[];
  /** Суммарная стоимость отданных предметов инвентаря или баланса. */
  stakeValue?: number;
  stakeBalance?: number;
  /** Утешительный кэшбэк при промахе (под защитой ProfitValve). */
  consolationCashback?: number;
  item?: InventoryItem;
  target: Item;
}

export interface OpenBatchResult {
  items: OpenResult[];
  balance: number;
  spent: number;
  nonce: number;
}

export interface ContractResult {
  item: InventoryItem;
  stakeValue: number;
  factor: number;
  roll: string;
  nonce: number;
  serverSeedHash: string;
  /** Прогноз float крафта по формуле CS2 Source 2 Trade-Up (нормализованные входы → выход). */
  floatPrediction?: {
    avgNormalizedFloat: number;
    outputFloat: number;
    outputWear: Wear;
    outputWearCode: 'FN' | 'MW' | 'FT' | 'WW' | 'BS';
  };
}

export type DepositStatus = 'pending' | 'accepted' | 'rejected';

/** Шаги воронки пополнения. Клиентские — только верх воронки, денежные пишет сервер. */
export type DepositStage =
  | 'page_view'
  | 'amount_selected'
  | 'method_selected'
  | 'inventory_loaded'
  | 'items_selected'
  | 'invoice_created'
  | 'invoice_paid'
  | 'deposit_submitted'
  | 'deposit_accepted';

export interface DepositIntent {
  id: string;
  userId: string;
  stage: DepositStage;
  /** Сумма в каплях для денежной ветки, 0 для остальных. */
  amount: number;
  /** Сколько предметов выбрано/принято. */
  items: number;
  /** Канал: utm_source, refSource или direct. */
  source: string;
  /** id счёта или заявки: по нему дедуплицируются повторные события. */
  ref: string | null;
  at: string;
}

export interface DepositRiskView {
  score: number;
  level: 'low' | 'medium' | 'high' | 'critical';
  reasons: string[];
}

export interface SteamAsset {
  assetId: string;
  name: string;
  marketHashName: string;
  image: string;
  tradable: boolean;
  marketable: boolean;
}

export interface DepositItem {
  assetId: string;
  name: string;
  marketHashName: string;
  image: string;
  wear: Wear | null;
  skinId: string | null;
  price: number;
}

export interface SkinDeposit {
  id: string;
  userId: string;
  items: DepositItem[];
  totalValue: number;
  status: DepositStatus;
  createdAt: string;
  updatedAt: string;
  note?: string;
  /** Только для админки: игроку не показываем внутренний скор и причины. */
  risk?: DepositRiskView;
}

export interface BonusState {
  dailyAvailable: boolean;
  nextDailyAt: string;
  dailyAmount: number;
  promos: string[];
  /** VIP-статус, если сервер его вернул: множитель уже учтён в dailyAmount. */
  vip?: VipView;
  drumAvailable?: boolean;
  nextDrumAt?: string | null;
  activeDepositCoupon?: DepositCoupon | null;
}

export interface FirstCaseGuarantee {
  /** Порог в процентах от цены кейса. */
  percent: number;
  /** Минимальная стоимость дропа, капель. */
  floor: number;
  /** Сколько добирается бонусом на баланс. */
  amount: number;
}

export interface OpenResult {
  item: InventoryItem;
  reel: Item[];
  winIndex: number;
  balance: number;
  nonce: number;
  clientSeed: string;
  serverSeedHash: string;
  roll: string;
  /** Сработала гарантия первого платного кейса. */
  guarantee?: FirstCaseGuarantee | null;
}

export interface ApiError {
  error: string;
  code: string;
}
