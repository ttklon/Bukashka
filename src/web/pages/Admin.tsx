import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, KeyRound, LogOut, RefreshCw, Search, Send, ShieldAlert, ShieldCheck, Trophy, Wallet } from 'lucide-react';
import type { AuditEntry, SkinDeposit, Ticket, WithdrawalRequest } from '../../shared/types.ts';
import type { DepositFunnelReport } from '../../shared/deposit-funnel.ts';
import type { DepositTimeline } from '../../shared/deposit-status.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { SupportMacros } from './SupportMacros.tsx';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import { AdminTreasuryPanel } from '../components/AdminTreasuryPanel.tsx';
import { OwnerPnlPanel } from '../components/OwnerPnlPanel.tsx';
import { ProfitGuardPanel } from '../components/ProfitGuardPanel.tsx';
import type { OwnerPnlReport } from '../../shared/owner-pl.ts';
import type { ProfitGuardReport } from '../../shared/profit.ts';
import { readSession, removeSession, writeSession } from '../lib/storage.ts';

/**
 * Тяжёлые секции админки грузим отдельными чанками. Это не «лениво по клику»,
 * но initial Admin-чанк меньше, а парсинг панелей не блокирует первый экран.
 */
const AdminCases = lazy(() => import('./AdminCases.tsx').then((module) => ({ default: module.AdminCases })));
const AdminLedger = lazy(() => import('./AdminLedger.tsx').then((module) => ({ default: module.AdminLedger })));
const AdminWithdrawFunnel = lazy(() =>
  import('./AdminWithdrawFunnel.tsx').then((module) => ({ default: module.AdminWithdrawFunnel })),
);
const AdminExperiments = lazy(() => import('./AdminExperiments.tsx').then((module) => ({ default: module.AdminExperiments })));
const AdminStreakReport = lazy(() => import('./AdminStreakReport.tsx').then((module) => ({ default: module.AdminStreakReport })));
const AdminOg = lazy(() => import('./AdminOg.tsx').then((module) => ({ default: module.AdminOg })));

function AdminLazy({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <ErrorBoundary compact>
      <Suspense fallback={<div className="adminLazy">Загружаем секцию «{label}»…</div>}>{children}</Suspense>
    </ErrorBoundary>
  );
}
import { insertSupportMacro } from '../../shared/support.ts';
import { HOLD_REASONS, holdReasonView, withdrawalStatusRu } from '../../shared/withdrawals.ts';
import {
  withdrawalItemCount,
  withdrawalItems,
  withdrawalTitle,
  withdrawalValue,
} from '../../shared/withdraw-bundle.ts';
import type { HoldReason } from '../../shared/types.ts';
import { publicEconomy, type EconomyConfig } from '../../shared/economy-config.ts';
import { resetEconomyCache } from '../lib/economy.ts';
import type { PartnerReport } from '../../shared/partner-report.ts';

const TOKEN_KEY = 'bubs:admin-token';
const CODE_KEY = 'bubs:admin-code';

/** Код 2FA читается заголовком при каждом запросе; сессия владельца в режиме предпросмотра проходит по cookie. */
let adminCodeValue = readSession(CODE_KEY) ?? '';
function adminHeaders(token: string): Record<string, string> {
  if (!token || token === 'session-owner') {
    return adminCodeValue ? { 'x-admin-code': adminCodeValue } : {};
  }
  return { 'x-admin-token': token, ...(adminCodeValue ? { 'x-admin-code': adminCodeValue } : {}) };
}

type AdminTicket = Ticket & { userName: string; userBlocked: boolean };

interface AdminUser {
  id: string;
  name: string;
  steamId: string | null;
  balance: number;
  blocked: boolean;
  tradeUrl: string;
  inventory: number;
  inventoryValue: number;
  stats: { opened: number; spent: number; won: number; best: number; upgrades: number };
  promos: string[];
  sessions: number;
  nonce: number;
  depositedTotal: number;
  vip?: { tier: { id: string; name: string; color: string }; progress: number; boost: number };
  withdrawals: number;
  risk: number;
  riskLevel?: 'low' | 'medium' | 'high' | 'critical';
  riskReasons?: string[];
  bonusReceived?: number;
  pendingWithdrawalAmount?: number;
  lastIp: string | null;
  sameIp: number;
  flags: string[];
  deposits24h: number;
  withdrawals24h: number;
  kyc: { status: 'none' | 'pending' | 'verified' | 'rejected'; requestedAt?: string; reviewedAt?: string; note?: string };
}

const KYC_LABEL: Record<AdminUser['kyc']['status'], string> = {
  none: 'не начата',
  pending: 'на проверке',
  verified: 'пройдена',
  rejected: 'отклонена',
};

interface SeriesPoint {
  date: string;
  stakes: number;
  sales: number;
  deposits: number;
  newUsers: number;
  active: number;
  bonuses: number;
  payout: number;
  ggr: number;
  net: number;
}

interface SeriesPayload {
  days: number;
  series: SeriesPoint[];
  totals: { stakes: number; sales: number; deposits: number; newUsers: number; ggr: number; bonuses: number; net: number };
}

interface EconomyConfigView {
  casePriceMode: 'catalog' | 'target-rtp';
  targetRtp: number;
  casePriceOverrides: Record<string, number>;
  sellbackRate: number;
  upgradeEdge: number;
  minesEdge: number;
  plinkoEdge: number;
  diceEdge: number;
  crashEdge: number;
  wheelEdge: number;
  contractBandLow: number;
  contractBandHigh: number;
  dailyBonus: number;
  welcomeBonus: number;
  depositBonusPercent: number;
  depositBonusMax: number;
  rakebackPercent: number;
  levelReward: number;
  vipBoost: number;
  referralPercent: number;
  referralL2Percent: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

interface EconomyCase {
  id: string;
  name: string;
  basePrice: number;
  ev: number;
  price: number;
  rtp: number;
  margin: number;
  manual: boolean;
}

interface EconomyPayload {
  config: EconomyConfigView;
  cases: EconomyCase[];
  summary: {
    cases: number;
    avgRtp: number;
    avgMargin: number;
    contractRtp: number;
    upgradeRtp: number;
    minesRtp: number;
    plinkoRtp: number;
    diceRtp: number;
    crashRtp: number;
    wheelRtp: number;
    vipBoost: number;
    manualPrices: number;
    giveaways: { rakebackPercent: number; dailyBonus: number; welcomeBonus: number };
  };
  warnings?: string[];
}

type AdminWithdrawal = WithdrawalRequest & {
  userId: string;
  userName: string;
  userBlocked: boolean;
  vipTier?: string;
  vipName?: string;
  vipColor?: string;
};
const DEPOSIT_BULK_MAX = 20;

type AdminDeposit = SkinDeposit & {
  userName: string;
  steamId: string | null;
  tradeUrl: string;
  ageHours: number;
  stale: boolean;
  queueAhead: number;
  timeline: DepositTimeline;
};

interface AdminDepositFunnel {
  generatedAt: string;
  report: DepositFunnelReport;
  queue: { pending: number; stale: number; highRisk: number; oldestHours: number };
}

interface Overview {
  totals: {
    users: number;
    blocked: number;
    sessions: number;
    balance: number;
    inventory: number;
    opened: number;
    upgrades: number;
    spent: number;
    pendingWithdrawals: number;
    pendingDeposits: number;
    openTickets: number;
    kycThreshold: number;
    kycPending: number;
    won: number;
    deposits: number;
    bonusCost: number;
    netRevenue: number;
    funnel: { registered: number; deposited: number; played: number; withdrew: number };
    multiIp: number;
    adminGate?: { ok: number; failed: number; limited: number };
  };
  users: AdminUser[];
  audit: AuditEntry[];
  feed: { userName: string; caseName: string; item: { name: string; price: number } }[];
}

interface AdminGiftCategory {
  id: string;
  label: string;
  amount: number;
  count: number;
  share: number;
}

interface AdminGiftReport {
  days: number;
  from: string;
  to: string;
  ledgerTotal: number;
  ledgerCount: number;
  freeCaseValue: number;
  freeCaseCount: number;
  totalCost: number;
  uniqueUsers: number;
  categories: AdminGiftCategory[];
  series: { date: string; ledger: number; freeCases: number; total: number }[];
  top: { userId: string; name: string; amount: number; count: number }[];
  turnover: number;
  shareOfTurnover: number;
  averagePerUser: number;
  alert: { level: 'amber' | 'red'; title: string; detail: string } | null;
}

interface AdminRiskRow {
  id: string;
  name: string;
  avatar: string;
  score: number;
  level: 'low' | 'medium' | 'high' | 'critical';
  reasons: string[];
  ageDays: number;
  depositedTotal: number;
  balance: number;
  inventoryValue: number;
  bonusReceived: number;
  sameIp: number;
  pendingWithdrawals: number;
  pendingWithdrawalAmount: number;
  withdrawals24h: number;
  kyc: 'none' | 'pending' | 'verified' | 'rejected';
  blocked: boolean;
}

interface AdminRiskPayload {
  generatedAt: string;
  thresholds: { medium: number; high: number; critical: number };
  levels: Record<'low' | 'medium' | 'high' | 'critical', number>;
  totals: {
    users: number;
    flagged: number;
    pendingWithdrawals: number;
    pendingAmount: number;
    riskyPendingAmount: number;
  };
  queue: AdminRiskRow[];
  watchlist: AdminRiskRow[];
}

const RISK_LABEL: Record<AdminRiskRow['level'], string> = {
  low: 'низкий',
  medium: 'средний',
  high: 'высокий',
  critical: 'критический',
};

interface AdminPromo {
  id: string;
  code: string;
  kind?: 'balance' | 'flat' | 'deposit_percent';
  amount: number;
  percent?: number;
  bonusPct?: number;
  minDeposit?: number;
  freeDrumSpin?: boolean;
  maxUses: number;
  uses: number;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  active: boolean;
}

interface AutopilotMoney {
  stakes: number;
  payout: number;
  bonuses: number;
  deposits: number;
  ggr: number;
  net: number;
  active: number;
  newUsers: number;
}

interface AutopilotJob {
  id: 'ledger' | 'battles' | 'race' | 'retention' | 'digest';
  label: string;
  everyMs: number;
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastDetail: string;
  running: boolean;
  nextRunAt: string | null;
}

interface AutopilotAlerts {
  id: string;
  level: 'red' | 'amber' | 'info';
  title: string;
  detail: string;
}

interface Autopilot {
  generatedAt: string;
  automation: { enabled: boolean; battleTtlMinutes: number; priceSyncAuto: boolean; digestHour: number; startedAt: string | null };
  today: AutopilotMoney;
  week: AutopilotMoney;
  freeCase: {
    enabled: boolean;
    claims: number;
    value: number;
    rules: { minDeposit: number; minWager: number; cooldownHours: number };
    baseEv: number;
  };
  partners: {
    partners: number;
    active: number;
    paid30d: number;
    cac: number;
    topShare: number;
    review: number;
    pending: number;
  };
  queues: {
    pendingWithdrawals: number;
    oldestWithdrawalHours: number;
    pendingDeposits: number;
    kycPending: number;
    openTickets: number;
  };
  jobs: AutopilotJob[];
  alerts: AutopilotAlerts[];
  health: {
    store: string;
    sse: string;
    payments: boolean;
    steamLogin: boolean;
    prices: { kind: string; updatedAt: string | null; source: string };
    ledger: boolean | null;
    digest: 'telegram' | 'webhook' | 'none';
  };
}

interface AdminDigest {
  target: 'telegram' | 'webhook' | 'none';
  hour: number;
  last: { date?: string; at?: string; channel?: string } | null;
  preview: string;
}

interface AdminRace {
  config: { enabled: boolean; poolPercent: number; maxPool: number; minPool: number; prizes: number[] };
  week: { key: string; startAt: string; endAt: string; ggr: number; pool: number; prizePreview: number[] };
  leaders: { place: number; name: string; wagered: number; prize: number }[];
  past: { week: string; settledAt: string; ggr: number; pool: number; places: { place: number; name: string; prize: number }[] }[];
}

interface LedgerCheck {
  ok: boolean;
  checkedAt: string;
  users: number;
  ledgerUsers: number;
  mismatchCount: number;
  mismatches: { userId: string; name: string; balance: number; ledger: number; diff: number }[];
}

const when = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const ADMIN_SECTIONS = [
  ['admin-pnl', 'Деньги'],
  ['admin-autopilot', 'Автопилот'],
  ['admin-partners', 'Партнёры'],
  ['admin-economy', 'Экономика'],
  ['admin-cases', 'Кейсы и RTP'],
  ['admin-gifts', 'Подарки'],
  ['admin-ledger', 'Леджер'],
  ['admin-users', 'Игроки'],
  ['admin-withdrawals', 'Выводы'],
  ['admin-risk', 'Риск'],
  ['admin-deposits', 'Депозиты'],
  ['admin-tickets', 'Поддержка'],
  ['admin-audit', 'Аудит'],
] as const;

export function Admin() {
  const { toast, user } = useApp();
  const [token, setToken] = useState(() =>
    readSession(TOKEN_KEY) ?? (user?.steamId === 'dev-preview-owner' ? 'session-owner' : ''),
  );

  useEffect(() => {
    if (!token && user?.steamId === 'dev-preview-owner') {
      setToken('session-owner');
    }
  }, [token, user?.steamId]);
  const [activeSection, setActiveSection] = useState<string>('admin-pnl');
  const [input, setInput] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [series, setSeries] = useState<SeriesPayload | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [query, setQuery] = useState('');
  const [delta, setDelta] = useState('500');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [withdrawals, setWithdrawals] = useState<AdminWithdrawal[]>([]);
  const [adminNote, setAdminNote] = useState('');
  const [wdReason, setWdReason] = useState<HoldReason>('kyc');
  const [offerUrl, setOfferUrl] = useState('');
  const [wdBusy, setWdBusy] = useState<string | null>(null);
  const [deposits, setDeposits] = useState<AdminDeposit[]>([]);
  const [depositFunnel, setDepositFunnel] = useState<AdminDepositFunnel | null>(null);
  const [depositSelected, setDepositSelected] = useState<string[]>([]);
  const [depBulk, setDepBulk] = useState(false);
  const [depBusy, setDepBusy] = useState<string | null>(null);
  const [tickets, setTickets] = useState<AdminTicket[]>([]);
  const [activeTicket, setActiveTicket] = useState<string | null>(null);
  const [ticketReply, setTicketReply] = useState('');
  const [ticketBusy, setTicketBusy] = useState<string | null>(null);
  const [code, setCode] = useState(adminCodeValue);
  const [ledgerCheck, setLedgerCheck] = useState<LedgerCheck | null>(null);
  const [autopilot, setAutopilot] = useState<Autopilot | null>(null);
  const [digest, setDigest] = useState<AdminDigest | null>(null);
  const [digestBusy, setDigestBusy] = useState(false);
  const [autoBusy, setAutoBusy] = useState<'ledger' | 'battles' | 'retention' | 'digest' | 'profit' | null>(null);
  const [race, setRace] = useState<AdminRace | null>(null);
  const [partners, setPartners] = useState<PartnerReport | null>(null);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);
  const [clawbackBusy, setClawbackBusy] = useState<string | null>(null);
  const [raceDraft, setRaceDraft] = useState<AdminRace['config'] | null>(null);
  const [raceBusy, setRaceBusy] = useState<'save' | 'settle' | null>(null);
  const [ledgerBusy, setLedgerBusy] = useState<'check' | 'backfill' | null>(null);
  const [promos, setPromos] = useState<AdminPromo[]>([]);
  const [promoCode, setPromoCode] = useState('');
  const [promoKind, setPromoKind] = useState<'deposit_percent' | 'flat'>('deposit_percent');
  const [promoAmount, setPromoAmount] = useState('500');
  const [promoBonusPct, setPromoBonusPct] = useState('15');
  const [promoMinDeposit, setPromoMinDeposit] = useState('100');
  const [promoFreeDrum, setPromoFreeDrum] = useState(true);
  const [promoUses, setPromoUses] = useState('500');
  const [promoExpires, setPromoExpires] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [sessionsBusy, setSessionsBusy] = useState(false);
  const [economy, setEconomy] = useState<EconomyPayload | null>(null);
  const [economyDraft, setEconomyDraft] = useState<EconomyConfigView | null>(null);
  const [gifts, setGifts] = useState<AdminGiftReport | null>(null);
  const [giftDays, setGiftDays] = useState(30);
  const [giftBusy, setGiftBusy] = useState(false);
  const [risk, setRisk] = useState<AdminRiskPayload | null>(null);
  const [pnl, setPnl] = useState<OwnerPnlReport | null>(null);
  const [pnlDays, setPnlDays] = useState(14);
  const [pnlTests, setPnlTests] = useState(false);
  const [pnlAutoTested, setPnlAutoTested] = useState(false);
  const [profit, setProfit] = useState<ProfitGuardReport | null>(null);
  const [profitBusy, setProfitBusy] = useState(false);
  const [profitTests, setProfitTests] = useState(false);
  const [economyBusy, setEconomyBusy] = useState<'save' | 'reset' | null>(null);
  const [adminTab, setAdminTab] = useState<'treasury' | 'cases' | 'promo' | 'payments' | 'ops' | 'all'>('treasury');

  const fail = useCallback(
    (error: unknown) => {
      const message = error instanceof ApiError ? error.message : 'Запрос не прошёл';
      if (error instanceof ApiError && (error.status === 401 || error.status === 503)) {
        removeSession(TOKEN_KEY);
        setToken('');
        setOverview(null);
      }
      toast(message, 'error');
    },
    [toast],
  );

  const checkLedger = async (mode: 'check' | 'backfill' = 'check') => {
    setLedgerBusy(mode);
    try {
      const result =
        mode === 'backfill'
          ? (
              await api.post<{ created: number; reconcile: LedgerCheck }>(
                '/api/admin/ledger/backfill',
                {},
                adminHeaders(token),
              )
            ).reconcile
          : await api.get<LedgerCheck>('/api/admin/ledger/reconcile', adminHeaders(token));
      setLedgerCheck(result);
      if (mode === 'backfill') {
        toast('Вступительные остатки записаны, леджер сверен', 'ok');
        void load(token, query);
      } else if (result.ok) {
        toast('Сходится: суммы леджера равны балансам', 'ok');
      } else {
        toast(`Расхождений: ${result.mismatchCount}`, 'error');
      }
    } catch (error) {
      fail(error);
    } finally {
      setLedgerBusy(null);
    }
  };

  const saveRace = async () => {
    if (!raceDraft) return;
    setRaceBusy('save');
    try {
      const data = await api.put<AdminRace>('/api/admin/race', { config: raceDraft }, adminHeaders(token));
      setRace(data);
      setRaceDraft(data.config);
      toast('Гонка сохранена: правила применятся к следующей неделе', 'ok');
    } catch (error) {
      fail(error);
    } finally {
      setRaceBusy(null);
    }
  };

  const settleRace = async () => {
    setRaceBusy('settle');
    try {
      const data = await api.post<{ created: boolean; result: { week: string; pool: number } }>(
        '/api/admin/race/settle',
        {},
        adminHeaders(token),
      );
      const fresh = await api.get<AdminRace>('/api/admin/race', adminHeaders(token));
      setRace(fresh);
      setRaceDraft(fresh.config);
      toast(
        data.created
          ? `Гонка ${data.result.week} рассчитана: фонд ${data.result.pool}`
          : `Гонка ${data.result.week} уже была рассчитана`,
        'ok',
      );
      await load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setRaceBusy(null);
    }
  };

  const runAutomation = async (job: 'ledger' | 'battles' | 'retention' | 'digest' | 'profit') => {
    setAutoBusy(job);
    try {
      const result = await api.post<{ ok?: boolean; detail?: string }>(
        '/api/admin/autopilot/run',
        { job },
        adminHeaders(token),
      );
      await load(token, query);
      toast(
        job === 'ledger'
          ? 'Леджер сверен'
          : job === 'battles'
            ? 'Мёртвые лобби отменены'
            : job === 'retention'
              ? 'Возврат игроков проверен'
              : job === 'profit'
                ? result.detail ?? 'Замок прибыли проверен'
                : result.detail ?? 'Дайджест проверен',
        'ok',
      );
    } catch (error) {
      fail(error);
    } finally {
      setAutoBusy(null);
    }
  };

  const sendDigestTest = async () => {
    setDigestBusy(true);
    try {
      const result = await api.post<{ ok: boolean; detail: string }>('/api/admin/digest/test', {}, adminHeaders(token));
      toast(result.ok ? `Отправлено: ${result.detail}` : result.detail, result.ok ? 'ok' : 'error');
      const fresh = await api.get<AdminDigest>('/api/admin/digest', adminHeaders(token));
      setDigest(fresh);
    } catch (error) {
      fail(error);
    } finally {
      setDigestBusy(false);
    }
  };

  const load = useCallback(
    async (key: string, search = '') => {
      if (!key) return;
      try {
        const [head, list, queue, skinQueue, depositFunnelData, ticketQueue, chart, promoList, economyData, auto, digestData, raceData, partnerData, giftData, riskData, pnlData, profitData] = await Promise.all([
          api.get<Overview>('/api/admin/overview', adminHeaders(key)),
          api.get<{ users: AdminUser[] }>(`/api/admin/users?limit=50&q=${encodeURIComponent(search)}`, adminHeaders(key)),
          api.get<{ requests: AdminWithdrawal[] }>('/api/admin/withdrawals', adminHeaders(key)),
          api.get<{ deposits: AdminDeposit[] }>('/api/admin/deposits', adminHeaders(key)),
          api.get<AdminDepositFunnel>('/api/admin/deposit-funnel?days=30', adminHeaders(key)).catch(() => null),
          api.get<{ tickets: AdminTicket[] }>('/api/admin/tickets', adminHeaders(key)),
          api.get<SeriesPayload>('/api/admin/series?days=14', adminHeaders(key)),
          api.get<{ promos: AdminPromo[] }>('/api/admin/promos', adminHeaders(key)),
          api.get<EconomyPayload>('/api/admin/economy', adminHeaders(key)),
          api.get<Autopilot>('/api/admin/autopilot', adminHeaders(key)),
          api.get<AdminDigest>('/api/admin/digest', adminHeaders(key)),
          api.get<AdminRace>('/api/admin/race', adminHeaders(key)),
          api.get<PartnerReport>('/api/admin/partners', adminHeaders(key)).catch(() => null),
          api.get<AdminGiftReport>(`/api/admin/gifts?days=${giftDays}`, adminHeaders(key)).catch(() => null),
          api.get<AdminRiskPayload>('/api/admin/risk', adminHeaders(key)).catch(() => null),
          api.get<OwnerPnlReport>('/api/admin/pnl?days=14', adminHeaders(key)).catch(() => null),
          api.get<ProfitGuardReport>(`/api/admin/profit${profitTests ? '?tests=1' : ''}`, adminHeaders(key)).catch(() => null),
        ]);
        setOverview(head);
        setUsers(list.users);
        setWithdrawals(queue.requests);
        setDeposits(skinQueue.deposits);
        setDepositFunnel(depositFunnelData);
        setDepositSelected((current) => current.filter((id) => skinQueue.deposits.some((deposit) => deposit.id === id && deposit.status === 'pending')));
        setTickets(ticketQueue.tickets);
        setSeries(chart);
        setPromos(promoList.promos);
        setEconomy(economyData);
        setEconomyDraft(economyData.config);
        setAutopilot(auto);
        setDigest(digestData);
        setRace(raceData);
        setRaceDraft(raceData.config);
        setPartners(partnerData);
        setGifts(giftData);
        setRisk(riskData);
        setPnl(pnlData);
        setProfit(profitData);
        setSelected((current) => {
          if (!current) return current;
          const fresh = list.users.find((user) => user.id === current.id);
          return fresh ?? current;
        });
      } catch (error) {
        fail(error);
      }
    },
    [fail, giftDays, profitTests],
  );

  const loadProfit = async (tests: boolean) => {
    if (!token) return;
    setProfitTests(tests);
    setProfitBusy(true);
    try {
      setProfit(
        await api.get<ProfitGuardReport>(`/api/admin/profit${tests ? '?tests=1' : ''}`, adminHeaders(token)),
      );
    } catch (error) {
      fail(error);
    } finally {
      setProfitBusy(false);
    }
  };

  const exportProfit = async () => {
    if (!token) return;
    try {
      const query = `/api/admin/profit/export${profitTests ? '?tests=1' : ''}`;
      const data = await api.get<{ filename: string; csv: string }>(query, adminHeaders(token));
      const url = URL.createObjectURL(new Blob([data.csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = data.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('CSV замка прибыли скачан', 'ok');
    } catch (error) {
      fail(error);
    }
  };

  const runProfitAutofit = async () => {
    if (!token) return;
    setProfitBusy(true);
    try {
      const data = await api.post<ProfitGuardReport & { detail?: string }>(
        `/api/admin/profit/rebalance${profitTests ? '?tests=1' : ''}`,
        {},
        adminHeaders(token),
      );
      setProfit(data);
      toast(data.detail ?? 'Кейсы выровнены по цели', 'ok');
    } catch (error) {
      fail(error);
    } finally {
      setProfitBusy(false);
    }
  };

  const toggleProfitAutoFit = async () => {
    if (!token || !profit) return;
    setProfitBusy(true);
    try {
      const data = await api.post<ProfitGuardReport>(
        `/api/admin/profit/guard${profitTests ? '?tests=1' : ''}`,
        { autoFit: !profit.autoFit },
        adminHeaders(token),
      );
      setProfit(data);
      toast(data.autoFit ? 'Авто-fit включён' : 'Авто-fit выключен', 'ok');
    } catch (error) {
      fail(error);
    } finally {
      setProfitBusy(false);
    }
  };

  const loadPnl = async (days: number, tests: boolean) => {
    if (!token) return;
    try {
      const query = `/api/admin/pnl?days=${days}${tests ? '&tests=1' : ''}`;
      setPnl(await api.get<OwnerPnlReport>(query, adminHeaders(token)));
    } catch (error) {
      fail(error);
    }
  };

  const changePnlDays = async (days: number) => {
    if (!token) return;
    setPnlDays(days);
    await loadPnl(days, pnlTests);
  };

  const togglePnlTests = async () => {
    const next = !pnlTests;
    setPnlTests(next);
    await loadPnl(pnlDays, next);
  };

  const exportPnl = async () => {
    if (!token) return;
    try {
      const query = `/api/admin/pnl/export?days=${pnlDays}${pnlTests ? '&tests=1' : ''}`;
      const data = await api.get<{ filename: string; csv: string }>(query, adminHeaders(token));
      const url = URL.createObjectURL(new Blob([data.csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = data.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('CSV P&L скачан', 'ok');
    } catch (error) {
      fail(error);
    }
  };

  // Реальные и тестовые профили разделены: тестовые смоук-боты включаются только вручную кнопкой в шапке P&L.
  void pnlAutoTested;
  void setPnlAutoTested;

  const changeGiftDays = async (days: number) => {
    if (!token) return;
    setGiftDays(days);
    setGiftBusy(true);
    try {
      setGifts(await api.get<AdminGiftReport>(`/api/admin/gifts?days=${days}`, adminHeaders(token)));
    } catch (error) {
      fail(error);
    } finally {
      setGiftBusy(false);
    }
  };

  const openRiskUser = async (row: AdminRiskRow) => {
    let match = users.find((user) => user.id === row.id);
    if (!match && token) {
      // В топ-50 по обороту риск-профиль может не попасть: ищем его точечно,
      // иначе кнопка «Открыть» из очереди вела бы в пустоту.
      try {
        const found = await api.get<{ users: AdminUser[] }>(
          `/api/admin/users?limit=20&q=${encodeURIComponent(row.id)}`,
          adminHeaders(token),
        );
        match = found.users.find((user) => user.id === row.id);
      } catch (error) {
        fail(error);
        return;
      }
    }
    if (!match) {
      toast('Профиль не найден — обновите очередь риска и попробуйте снова', 'info');
      return;
    }
    setSelected(match);
    document.getElementById('admin-users')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const clawbackReferral = async (userId: string, name: string) => {
    const reason = window.prompt(`Почему отзываем комиссию за ${name}?`, 'депозит не подтвердился');
    if (reason === null) return;
    setClawbackBusy(userId);
    try {
      const result = await api.post<{ pendingAmount: number; paidAmount: number; affected: number }>(
        `/api/admin/partners/${userId}/clawback`,
        { reason: reason.trim() || 'депозит не подтвердился' },
        adminHeaders(token),
      );
      toast(
        `Клоубэк: снято ${money(result.paidAmount)}, отменено в удержании ${money(result.pendingAmount)} · партнёров ${result.affected}`,
        'ok',
      );
      await load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setClawbackBusy(null);
    }
  };

  const reviewReferral = async (userId: string, decision: 'approve' | 'reject') => {
    const key = `${userId}:${decision}`;
    setReviewBusy(key);
    try {
      const result = await api.post<{ status: string; credited: boolean; amount: number }>(
        `/api/admin/partners/${userId}/review`,
        { decision },
        adminHeaders(token),
      );
      toast(
        decision === 'reject'
          ? 'Реферал отклонён: комиссия не начисляется'
          : result.credited
            ? `Подтверждено: ${money(result.amount)} в удержании на 7 дней`
            : 'Подтверждено: комиссия начислится после первого депозита',
        'ok',
      );
      await load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setReviewBusy(null);
    }
  };

  useEffect(() => {
    if (token) void load(token, query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  /** Активный раздел для sticky-навигации: 12 якорей без подсветки — просто список. */
  useEffect(() => {
    if (!token) return;
    const nodes = ADMIN_SECTIONS.map(([id]) => document.getElementById(id)).filter((node): node is HTMLElement => Boolean(node));
    const fromHash = window.location.hash.replace('#', '');
    if (ADMIN_SECTIONS.some(([id]) => id === fromHash)) setActiveSection(fromHash);
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible?.target.id) setActiveSection(visible.target.id);
      },
      { rootMargin: '-18% 0px -68% 0px', threshold: 0 },
    );
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [token, overview, series, economy]);

  const patchEconomy = (patch: Partial<EconomyConfigView>) => {
    setEconomyDraft((current) => (current ? { ...current, ...patch } : current));
  };

  const saveEconomy = async () => {
    if (!token || !economyDraft) return;
    setEconomyBusy('save');
    try {
      const data = await api.put<EconomyPayload>(
        '/api/admin/economy',
        { config: economyDraft },
        adminHeaders(token),
      );
      setEconomy(data);
      setEconomyDraft(data.config);
      resetEconomyCache(publicEconomy({ ...data.config, version: 1 } as EconomyConfig));
      toast(`Экономика обновлена: средний RTP ${data.summary.avgRtp}%`, 'ok');
    } catch (error) {
      fail(error);
    } finally {
      setEconomyBusy(null);
    }
  };

  const resetEconomy = async () => {
    if (!token) return;
    setEconomyBusy('reset');
    try {
      const data = await api.post<EconomyPayload>('/api/admin/economy/reset', {}, adminHeaders(token));
      setEconomy(data);
      setEconomyDraft(data.config);
      resetEconomyCache(publicEconomy({ ...data.config, version: 1 } as EconomyConfig));
      toast('Настройки экономики сброшены к значениям по умолчанию', 'ok');
    } catch (error) {
      fail(error);
    } finally {
      setEconomyBusy(null);
    }
  };

  const createPromoCode = async () => {
    if (!token) return;
    setPromoBusy(true);
    try {
      await api.post(
        '/api/admin/promos',
        {
          code: promoCode,
          kind: promoKind,
          amount: promoKind === 'flat' ? Math.round(Number(promoAmount)) : 0,
          bonusPct: promoKind === 'deposit_percent' ? Math.round(Number(promoBonusPct)) : undefined,
          minDeposit: promoKind === 'deposit_percent' ? Math.round(Number(promoMinDeposit)) : undefined,
          freeDrumSpin: promoKind === 'deposit_percent' ? promoFreeDrum : false,
          maxUses: Math.round(Number(promoUses)),
          expiresAt: promoExpires ? new Date(promoExpires).toISOString() : null,
        },
        adminHeaders(token),
      );
      setPromoCode('');
      toast('Промокод создан', 'ok');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setPromoBusy(false);
    }
  };

  const togglePromo = async (promo: AdminPromo) => {
    if (!token) return;
    try {
      const data = await api.post<{ promo: AdminPromo }>(
        `/api/admin/promos/${promo.id}/active`,
        { active: !promo.active },
        adminHeaders(token),
      );
      setPromos((list) => list.map((entry) => (entry.id === promo.id ? data.promo : entry)));
    } catch (error) {
      fail(error);
    }
  };

  const revokeSessions = async () => {
    if (!selected || !token) return;
    setSessionsBusy(true);
    try {
      const data = await api.post<{ dropped: number; sessions: number }>(
        `/api/admin/users/${selected.id}/sessions/revoke`,
        {},
        adminHeaders(token),
      );
      setSelected({ ...selected, sessions: data.sessions });
      toast(`Закрыто сессий: ${data.dropped}`, 'ok');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setSessionsBusy(false);
    }
  };

  const open = async () => {
    const key = input.trim();
    if (!key) return;
    adminCodeValue = code.trim();
    writeSession(TOKEN_KEY, key);
    if (adminCodeValue) writeSession(CODE_KEY, adminCodeValue);
    else removeSession(CODE_KEY);
    try {
      await api.post('/api/admin/session', { token: key, code: adminCodeValue });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'admin_totp') {
        toast('Код 2FA неверный или устарел — введите свежий', 'error');
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        toast('Токен не подошёл', 'error');
        return;
      }
    }
    setToken(key);
    setInput('');
  };

  const adjust = async (sign: 1 | -1) => {
    if (!selected || !token) return;
    const amount = Math.abs(Math.round(Number(delta) || 0)) * sign;
    if (!amount) {
      toast('Введите сумму', 'error');
      return;
    }
    setBusy(true);
    try {
      const data = await api.post<{ user: AdminUser }>(`/api/admin/users/${selected.id}/adjust`, { delta: amount, note }, {
        ...adminHeaders(token),
      });
      setSelected(data.user);
      setDelta('500');
      setNote('');
      toast(`${amount > 0 ? '+' : ''}${money(amount)} ₽: ${data.user.name}`, 'ok');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const setWithdrawStatus = async (id: string, status: WithdrawalRequest['status']) => {
    if (!token) return;
    setWdBusy(id);
    try {
      await api.post(
        `/api/admin/withdrawals/${id}/status`,
        {
          status,
          note: adminNote || undefined,
          reason: status === 'hold' ? wdReason : undefined,
          offerUrl: offerUrl || undefined,
        },
        adminHeaders(token),
      );
      toast(
        status === 'done'
          ? 'Вывод закрыт как выданный'
          : status === 'sent'
            ? 'Оффер помечен отправленным'
            : status === 'hold'
              ? 'Пауза: игрок увидит причину и что делать'
              : status === 'pending'
                ? 'Заявка вернулась в очередь'
                : 'Заявка отклонена, предмет вернётся',
        'ok',
      );
      setAdminNote('');
      setOfferUrl('');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setWdBusy(null);
    }
  };

  const reviewDeposit = async (id: string, action: 'accept' | 'reject') => {
    if (!token) return;
    setDepBusy(id);
    try {
      const data = await api.post<{ credited?: number; deposit: AdminDeposit }>(
        `/api/admin/deposits/${id}/${action}`,
        action === 'reject' ? { note: adminNote || 'обмен не получен' } : {},
        adminHeaders(token),
      );
      toast(
        action === 'accept'
          ? `Депозит принят: зачислено ${money(data.credited ?? data.deposit.totalValue)} ₽ в предметах`
          : 'Депозит отклонён',
        'ok',
      );
      setAdminNote('');
      setDepositSelected((current) => current.filter((entry) => entry !== id));
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setDepBusy(null);
    }
  };

  const toggleDeposit = (id: string) => {
    setDepositSelected((current) => {
      if (current.includes(id)) return current.filter((entry) => entry !== id);
      if (current.length >= DEPOSIT_BULK_MAX) return current;
      return [...current, id];
    });
  };

  const bulkReviewDeposits = async (action: 'accept' | 'reject') => {
    if (!token || depositSelected.length === 0) return;
    setDepBulk(true);
    try {
      const data = await api.post<{ results: { id: string; ok: boolean; code?: string }[]; accepted: number; rejected: number }>(
        '/api/admin/deposits/bulk',
        {
          ids: depositSelected,
          action,
          note: action === 'reject' ? adminNote || 'обмен не получен' : undefined,
        },
        adminHeaders(token),
      );
      const done = action === 'accept' ? data.accepted : data.rejected;
      const failed = data.results.filter((entry) => !entry.ok).length;
      toast(
        failed === 0
          ? action === 'accept'
            ? `Принято заявок: ${done}`
            : `Отклонено заявок: ${done}`
          : `Готово ${done}, ошибок ${failed}`,
        failed === 0 ? 'ok' : 'error',
      );
      setDepositSelected([]);
      setAdminNote('');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setDepBulk(false);
    }
  };

  const replyAdminTicket = async (id: string, close = false) => {
    if (!token) return;
    setTicketBusy(id);
    try {
      await api.post(`/api/admin/tickets/${id}/reply`, { text: ticketReply, close }, adminHeaders(token));
      toast(close ? 'Обращение закрыто' : 'Ответ отправлен', 'ok');
      setTicketReply('');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setTicketBusy(null);
    }
  };

  const download = async (path: string, filename: string) => {
    if (!token) return;
    try {
      const response = await fetch(path, { headers: adminHeaders(token), credentials: 'same-origin' });
      if (!response.ok) throw new Error('Экспорт не удался');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast('Файл скачан', 'ok');
    } catch (error) {
      fail(error);
    }
  };

  const reviewKyc = async (status: 'verified' | 'rejected') => {
    if (!selected || !token) return;
    setBusy(true);
    try {
      const data = await api.post<{ user: AdminUser }>(
        `/api/admin/users/${selected.id}/kyc`,
        { status, note },
        adminHeaders(token),
      );
      setSelected(data.user);
      setNote('');
      toast(status === 'verified' ? 'Проверка подтверждена' : 'Проверка отклонена — пользователь увидит причину', 'ok');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async () => {
    if (!selected || !token) return;
    setBusy(true);
    try {
      const data = await api.post<{ user: AdminUser }>(`/api/admin/users/${selected.id}/block`, {
        blocked: !selected.blocked,
        note,
      }, adminHeaders(token));
      setSelected(data.user);
      setNote('');
      toast(data.user.blocked ? 'Пользователь заблокирован' : 'Блокировка снята', 'ok');
      void load(token, query);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="container page">
        <div className="adminGate">
          <span className="eyebrow">Служебное</span>
          <h1>Админка</h1>
          <p>
            Доступ по токену <code>ADMIN_TOKEN</code> из окружения сервера. Токен хранится только в этой вкладке и
            уходит в заголовке, в cookie не попадает. Если переменная не задана — раздел выключен.
          </p>
          <form
            className="adminGateForm"
            onSubmit={(event) => {
              event.preventDefault();
              void open();
            }}
          >
            <label className="field">
              <span>Токен</span>
              <input
                type="password"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="из ADMIN_TOKEN"
                autoComplete="off"
                autoFocus
              />
            </label>
            <label className="field">
              <span>Код 2FA (если включён ADMIN_TOTP_SECRET)</span>
              <input
                inputMode="numeric"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                autoComplete="one-time-code"
              />
            </label>
            <button className="btn btnPrimary" type="submit" disabled={!input.trim()}>
              <KeyRound size={15} />
              Открыть
            </button>
          </form>
          <p className="adminHint">
            Запустите сервер с <code>ADMIN_TOKEN=…</code> и откройте этот адрес заново.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="container page adminWorkspace" data-admin-tab={adminTab}>
      <div className="adminHead" id="admin-top">
        <div>
          <span className="eyebrow">Коммерческий пульт владельца</span>
          <h1>Кабинет управления и касса</h1>
          <p>
            Единый контур прибыли, 42 кейса CS2, промокоды к депозиту, P2P-выводы и аналитика реальных игроков.
            {overview?.totals.adminGate && (
              <span className="adminGateStats">
                {' '}· сессии пульта: {overview.totals.adminGate.ok} ок
              </span>
            )}
          </p>
        </div>
        <div className="adminHeadActions">
          <button className="btn btnSm" onClick={() => void download('/api/admin/export-ledger.csv', 'bubs-ledger.csv')}>
            Леджер CSV
          </button>
          <button
            className="btn btnSm"
            onClick={() => void download('/api/admin/export-withdrawals.csv', 'bubs-withdrawals.csv')}
          >
            Выводы CSV
          </button>
          <button
            className="btn btnSm"
            onClick={() => {
              void api
                .post<{ removedUsers: number; removedFeedDrops?: number }>(
                  '/api/admin/cleanup-smoke',
                  {},
                  adminHeaders(token),
                )
                .then((res) => {
                  toast(
                    `Касса очищена: удалено ботов ${res.removedUsers}, дропов ленты ${res.removedFeedDrops ?? 0}`,
                    'ok',
                  );
                  void load(token, query);
                  void loadProfit(profitTests);
                })
                .catch(fail);
            }}
          >
            <RefreshCw size={14} /> Очистить тест-ботов
          </button>
          <button
            className="btn btnSm"
            onClick={() => {
              removeSession(TOKEN_KEY);
              setToken('');
              setOverview(null);
              setUsers([]);
              setSelected(null);
            }}
          >
            <LogOut size={14} />
            Выйти
          </button>
        </div>
      </div>

      <div className="adminTabBar" role="tablist" aria-label="Рабочие вкладки кабинета владельца">
        {[
          { id: 'treasury' as const, label: 'Касса, Сейф и P&L' },
          { id: 'cases' as const, label: 'Кейсы и RTP (42)' },
          { id: 'promo' as const, label: 'Промо, Партнёры и Бонусы' },
          { id: 'payments' as const, label: 'Платежи, Выводы и Риск' },
          { id: 'ops' as const, label: 'Игроки, Поддержка и Узлы' },
          { id: 'all' as const, label: 'Показать всё' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={adminTab === item.id}
            className={`adminTabBtn${adminTab === item.id ? ' isActive' : ''}`}
            onClick={() => setAdminTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {adminTab === 'all' && (
        <nav
          className="adminJump"
          aria-label="Быстрые якоря разделов"
          onKeyDown={(event) => {
            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
            const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('a'));
            const current = links.indexOf(document.activeElement as HTMLAnchorElement);
            if (current < 0) return;
            event.preventDefault();
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? links.length - 1
                  : (current + (event.key === 'ArrowRight' ? 1 : -1) + links.length) % links.length;
            links[next]?.focus();
            links[next]?.click();
          }}
        >
          {ADMIN_SECTIONS.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className={activeSection === id ? 'isOn' : ''}
              aria-current={activeSection === id ? 'location' : undefined}
              onClick={() => setActiveSection(id)}
            >
              {label}
            </a>
          ))}
        </nav>
      )}

      {token && (
        <AdminTreasuryPanel
          headers={adminHeaders(token)}
          onApplied={() => {
            void loadProfit(profitTests);
            void load(token, query);
          }}
        />
      )}

      {token && (
        <OwnerPnlPanel
          report={pnl}
          days={pnlDays}
          includeTest={pnlTests}
          onDays={(days) => void changePnlDays(days)}
          onIncludeTest={() => void togglePnlTests()}
          onExport={() => void exportPnl()}
        />
      )}

      {token && (
        <ProfitGuardPanel
          report={profit}
          busy={profitBusy}
          onAutofit={() => void runProfitAutofit()}
          onToggleAutoFit={() => void toggleProfitAutoFit()}
          onToggleTests={() => void loadProfit(!profitTests)}
          onExport={() => void exportProfit()}
        />
      )}

      {autopilot && (
        <section className="panel adminAutopilot" id="admin-autopilot" aria-label="Автопилот площадки">
          <div className="historyHead">
            <div>
              <h2>Автопилот</h2>
              <span className="historyHint">
                {autopilot.automation.enabled
                  ? `фоновые задачи включены · лобби отменяются через ${autopilot.automation.battleTtlMinutes} мин`
                  : 'фоновые задачи выключены (AUTOMATION=off)'}
                {' · '}обновлено {when(autopilot.generatedAt)}
              </span>
            </div>
            <div className="adminHeadActions">
              <button
                className="btn btnSm"
                onClick={() => void runAutomation('ledger')}
                disabled={autoBusy !== null}
              >
                <ShieldCheck size={14} /> Проверить леджер
              </button>
              <button
                className="btn btnSm"
                onClick={() => void runAutomation('battles')}
                disabled={autoBusy !== null}
              >
                <RefreshCw size={14} /> Отменить мёртвые лобби
              </button>
              <button
                className="btn btnSm"
                onClick={() => void runAutomation('retention')}
                disabled={autoBusy !== null}
              >
                <RefreshCw size={14} /> Вернуть игроков
              </button>
              <button
                className="btn btnSm"
                onClick={() => void runAutomation('profit')}
                disabled={autoBusy !== null}
              >
                <ShieldCheck size={14} /> Замок прибыли
              </button>
              <button
                className="btn btnSm"
                onClick={() => void runAutomation('digest')}
                disabled={autoBusy !== null}
              >
                <Send size={14} /> Дайджест
              </button>
            </div>
          </div>

          {autopilot.alerts.length > 0 ? (
            <ul className="autoAlerts">
              {autopilot.alerts.map((alert) => (
                <li key={alert.id} className={`autoAlert autoAlert-${alert.level}`}>
                  <span className="autoDot" aria-hidden="true" />
                  <div>
                    <b>{alert.title}</b>
                    <span>{alert.detail}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="autoAllGood">
              <CheckCircle2 size={15} aria-hidden="true" /> Всё спокойно: очередей и ошибок нет.
            </p>
          )}

          <div className="autoMoney">
            <div>
              <span>Чистая маржа сегодня</span>
              <b className={autopilot.today.net >= 0 ? 'moneyPlus' : 'moneyMinus'}>{money(autopilot.today.net)}</b>
            </div>
            <div>
              <span>Ставки сегодня</span>
              <b>{money(autopilot.today.stakes)}</b>
            </div>
            <div>
              <span>Бонусы сегодня</span>
              <b className="moneyMinus">−{money(autopilot.today.bonuses)}</b>
            </div>
            <div>
              <span>Играли сегодня</span>
              <b>{autopilot.today.active}</b>
            </div>
            <div>
              <span>Чистая маржа 7 дней</span>
              <b className={autopilot.week.net >= 0 ? 'moneyPlus' : 'moneyMinus'}>{money(autopilot.week.net)}</b>
            </div>
            <div>
              <span>Депозиты 7 дней</span>
              <b>{money(autopilot.week.deposits)}</b>
            </div>
            <div>
              <span>Кейс дня сегодня</span>
              <b>
                {autopilot.freeCase.claims} · −{money(autopilot.freeCase.value)}
              </b>
            </div>
            <div>
              <span>Партнёрам 30 дней</span>
              <b>{money(autopilot.partners.paid30d)}</b>
            </div>
          </div>

          {digest && (
            <details className="autoDigest">
              <summary>
                <span>
                  <b>Дайджест владельцу</b>
                  <em>
                    {digest.target === 'none'
                      ? 'локальный превью (подключите TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID или OWNER_WEBHOOK_URL)'
                      : `${digest.target} · после ${digest.hour}:00 UTC`}
                    {digest.last?.at ? ` · последний ${when(digest.last.at)}` : ''}
                  </em>
                </span>
                <span className="autoDigestActions">
                  <button
                    className="btn btnSm"
                    type="button"
                    onClick={(event) => {
                      event.preventDefault();
                      void sendDigestTest();
                    }}
                    disabled={digestBusy || digest.target === 'none'}
                  >
                    <Send size={14} /> {digestBusy ? 'Отправляю…' : 'Тест'}
                  </button>
                </span>
              </summary>
              <pre>{digest.preview}</pre>
            </details>
          )}

          <div className="autoFooter">
            <div className="autoJobs">
              {autopilot.jobs.map((job) => (
                <span
                  key={job.id}
                  className={`autoJob${job.running ? ' isRunning' : job.lastOk === false ? ' isBad' : ''}`}
                  title={job.lastDetail}
                >
                  <span className="autoDot" aria-hidden="true" />
                  {job.label}
                  <em>{job.lastRunAt ? when(job.lastRunAt) : 'ждёт первого запуска'}</em>
                </span>
              ))}
            </div>
            <div className="autoHealth">
              <span className={autopilot.health.store === 'ok' ? 'isOk' : 'isBad'}>база</span>
              <span className="isOk">SSE: {autopilot.health.sse}</span>
              <span className="isOk">
                {autopilot.health.payments ? 'эквайринг: боевой' : 'касса: мгновенный режим'}
              </span>
              <span className="isOk">Steam ID</span>
              <span className={autopilot.health.prices.kind === 'steam' ? 'isOk' : 'isWarn'}>
                цены: {autopilot.health.prices.kind === 'steam' ? 'Steam' : 'оценка'}
              </span>
            </div>
          </div>
        </section>
      )}

      {race && raceDraft && (
        <section className="panel adminRace" id="admin-race" aria-label="Гонка недели">
          <div className="historyHead">
            <div>
              <h2>Гонка недели</h2>
              <span className="historyHint">
                {race.week.key} · фонд {money(race.week.pool)} · участников {race.leaders.length} · GGR недели{' '}
                {money(race.week.ggr)}
              </span>
            </div>
            <div className="adminHeadActions">
              <button className="btn btnSm" onClick={() => void settleRace()} disabled={raceBusy !== null}>
                <Trophy size={14} /> Рассчитать прошлую неделю
              </button>
            </div>
          </div>
          <p className="adminHint">
            Призовой фонд = процент от фактической маржи недели, но не выше потолка. Выплата идёт автоматически в
            понедельник через леджер; повторный расчёт той же недели невозможен.
          </p>
          <div className="economyGrid">
            <label className="field fieldCheck">
              <input
                type="checkbox"
                checked={raceDraft.enabled}
                onChange={(event) => setRaceDraft({ ...raceDraft, enabled: event.target.checked })}
              />
              <span>Акция включена</span>
            </label>
            <label className="field">
              <span>Процент от GGR, %</span>
              <input
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={raceDraft.poolPercent}
                onChange={(event) => setRaceDraft({ ...raceDraft, poolPercent: Number(event.target.value) })}
              />
            </label>
            <label className="field">
              <span>Потолок фонда, ₽</span>
              <input
                type="number"
                min={0}
                step={500}
                value={raceDraft.maxPool}
                onChange={(event) => setRaceDraft({ ...raceDraft, maxPool: Number(event.target.value) })}
              />
            </label>
            <label className="field">
              <span>Минимальный фонд, ₽</span>
              <input
                type="number"
                min={0}
                step={100}
                value={raceDraft.minPool}
                onChange={(event) => setRaceDraft({ ...raceDraft, minPool: Number(event.target.value) })}
              />
            </label>
          </div>
          <div className="adminHeadActions" style={{ marginBlockStart: '0.6rem' }}>
            <button className="btn btnPrimary btnSm" onClick={() => void saveRace()} disabled={raceBusy !== null}>
              Сохранить правила гонки
            </button>
            <span className="historyHint">
              призы: {raceDraft.prizes.map((share) => `${Math.round(share * 100)}%`).join(' / ')} фонда
            </span>
          </div>
          {race.leaders.length > 0 && (
            <table className="inviteTable economyTable" style={{ marginBlockStart: '0.7rem' }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Игрок</th>
                  <th>Оборот</th>
                  <th>Приз</th>
                </tr>
              </thead>
              <tbody>
                {race.leaders.slice(0, 10).map((leader) => (
                  <tr key={`${leader.place}-${leader.name}`}>
                    <td>{leader.place}</td>
                    <td>{leader.name}</td>
                    <td>{money(leader.wagered)}</td>
                    <td>{leader.prize > 0 ? money(leader.prize) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {overview && (
        <>
          <div className="statTiles adminTiles">
            <div className="statTile">
              <span>Пользователей</span>
              <b>{overview.totals.users}</b>
            </div>
            <div className="statTile">
              <span>Сессий</span>
              <b>{overview.totals.sessions}</b>
            </div>
            <div className="statTile">
              <span>Балансы</span>
              <b>{money(overview.totals.balance)}</b>
            </div>
            <div className="statTile">
              <span>Инвентарь</span>
              <b>{money(overview.totals.inventory)}</b>
            </div>
            <div className="statTile">
              <span>Открыто / апгрейдов</span>
              <b>
                {overview.totals.opened} / {overview.totals.upgrades}
              </b>
            </div>
            <div className="statTile">
              <span>Заблокировано</span>
              <b>{overview.totals.blocked}</b>
            </div>
            <div className="statTile">
              <span>Депозиты в очереди</span>
              <b>{overview.totals.pendingDeposits}</b>
            </div>
            <div className="statTile">
              <span>Обращения</span>
              <b>{overview.totals.openTickets}</b>
            </div>
            <div className="statTile">
              <span>Общие IP (мультиаккаунт)</span>
              <b>{overview.totals.multiIp}</b>
            </div>
            <div className="statTile">
              <span>KYC на проверке</span>
              <b>{overview.totals.kycPending}</b>
            </div>
          </div>

          {partners && (
            <section className="panel adminPartners" id="admin-partners" aria-label="Партнёрская программа">
              <div className="historyHead">
                <div>
                  <h2>Партнёры</h2>
                  <span className="historyHint">
                    воронка и деньги, а не клики · в удержании {money(partners.totals.pending)} · обновлено{' '}
                    {when(partners.generatedAt)}
                  </span>
                </div>
                <Link className="btn btnSm" to="/partners">
                  Открыть дашборд
                </Link>
              </div>

              <div className="partnerMetrics">
                <div>
                  <span>Партнёров</span>
                  <b>{partners.totals.partners}</b>
                  <em>
                    {partners.totals.active} с подтверждённым депозитом
                    {partners.totals.review > 0 ? ` · ${partners.totals.review} на проверке` : ''}
                  </em>
                </div>
                <div>
                  <span>Клики → депозит</span>
                  <b>
                    {partners.totals.clicks} → {partners.totals.credited}
                  </b>
                  <em>конверсия {partners.totals.conversion}%</em>
                </div>
                <div>
                  <span>Комиссии 30 дней</span>
                  <b>{money(partners.totals.paid30d)}</b>
                  <em>всего {money(partners.totals.paid)} · L2 {money(partners.totals.l2)}</em>
                </div>
                <div>
                  <span>Партнёрский CAC</span>
                  <b>{money(partners.totals.cac)}</b>
                  <em>за подтверждённый депозит</em>
                </div>
                <div>
                  <span>EPC</span>
                  <b>{partners.totals.epc.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}</b>
                  <em>₽ за клик</em>
                </div>
                <div>
                  <span>Концентрация</span>
                  <b>{partners.totals.topShare}%</b>
                  <em>топ-1 · топ-3 {partners.totals.top3Share}%</em>
                </div>
              </div>

              {partners.alerts.length > 0 && (
                <ul className="partnerAlerts">
                  {partners.alerts.map((alert) => (
                    <li key={alert}>{alert}</li>
                  ))}
                </ul>
              )}

              {partners.review.length > 0 && (
                <div className="partnerReview">
                  <div className="partnerReviewHead">
                    <div>
                      <h3>На проверке</h3>
                      <span>
                        Совпал IP приглашённого и партнёра. Комиссия не начислена, пока вы не решите.
                        {partners.totals.rejected > 0 ? ` Ранее отклонено: ${partners.totals.rejected}.` : ''}
                      </span>
                    </div>
                    <b>{partners.review.length}</b>
                  </div>
                  <ul className="partnerReviewList">
                    {partners.review.map((item) => (
                      <li key={item.userId}>
                        <div>
                          <b>{item.inviteeName}</b>
                          <span>
                            партнёр {item.partnerName} · {item.source} · депозит {money(item.deposited)}
                            {item.at ? ` · ${when(item.at)}` : ''}
                          </span>
                        </div>
                        <div className="partnerReviewActions">
                          <button
                            className="btn btnSm"
                            type="button"
                            disabled={reviewBusy !== null}
                            onClick={() => void reviewReferral(item.userId, 'reject')}
                          >
                            {reviewBusy === `${item.userId}:reject` ? 'Отклоняем…' : 'Отклонить'}
                          </button>
                          <button
                            className="btn btnGreen btnSm"
                            type="button"
                            disabled={reviewBusy !== null}
                            onClick={() => void reviewReferral(item.userId, 'approve')}
                          >
                            {reviewBusy === `${item.userId}:approve` ? 'Начисляем…' : 'Подтвердить'}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {partners.payouts.length > 0 && (
                <div className="partnerPayouts">
                  <div className="partnerPayoutHead">
                    <div>
                      <h3>Удержание и клоубэк</h3>
                      <span>
                        Комиссия за первый депозит выходит на баланс через 7 дней. До этого её можно отозвать,
                        если платёж не подтвердился.
                      </span>
                    </div>
                    <b>{money(partners.totals.pending)}</b>
                  </div>
                  <ul>
                    {partners.payouts.slice(0, 8).map((payout) => (
                      <li key={payout.id}>
                        <div>
                          <b>
                            {payout.partnerName} → {payout.inviteeName}
                          </b>
                          <span>
                            {payout.level === 2 ? '2-й уровень' : `${payout.percent}%`} · {payout.source} ·{' '}
                            {payout.status === 'pending'
                              ? `в удержании до ${when(payout.availableAt)}`
                              : payout.status === 'paid'
                                ? `выплачено ${when(payout.paidAt ?? payout.availableAt)}`
                                : `отозвано ${when(payout.clawedAt ?? payout.availableAt)}`}
                          </span>
                        </div>
                        <div>
                          <b>{money(payout.amount)}</b>
                          {payout.status !== 'clawed' && (
                            <button
                              className="btn btnSm"
                              type="button"
                              disabled={clawbackBusy !== null}
                              onClick={() => void clawbackReferral(payout.inviteeId, payout.inviteeName)}
                            >
                              {clawbackBusy === payout.inviteeId ? 'Отзываем…' : 'Отозвать'}
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="partnerColumns">
                <div className="partnerTableWrap">
                  <h3>Кто приносит деньги</h3>
                  <div className="partnerTableScroll">
                    <table className="partnerTable">
                      <thead>
                        <tr>
                          <th>Партнёр</th>
                          <th>Клики</th>
                          <th>Депозиты</th>
                          <th>Выплаты</th>
                          <th>30 дней</th>
                          <th>Ставка</th>
                        </tr>
                      </thead>
                      <tbody>
                        {partners.rows.slice(0, 8).map((row) => (
                          <tr key={row.id}>
                            <td>
                              <b>{row.name}</b>
                              <span>
                                {row.code} · {row.tier}
                              </span>
                            </td>
                            <td>{row.clicks}</td>
                            <td>
                              {row.credited}/{row.signups}
                              <span>{money(row.deposits)}</span>
                            </td>
                            <td>{money(row.paid)}</td>
                            <td>{money(row.paid30d)}</td>
                            <td>{row.percent}%</td>
                          </tr>
                        ))}
                        {partners.rows.length === 0 && (
                          <tr>
                            <td colSpan={6} className="partnerEmpty">
                              Пока нет ни кликов, ни приглашённых. Партнёрская ссылка появится в кабинете игрока
                              автоматически.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="partnerSources">
                  <h3>Каналы</h3>
                  <div className="partnerSourceList">
                    <div className="partnerSourceRow isHead">
                      <span className="partnerSourceName">Канал</span>
                      <span>Клики</span>
                      <span>Деп.</span>
                      <span>Выплаты</span>
                      <span>EPC</span>
                      <span>CAC</span>
                    </div>
                    {partners.sources.slice(0, 6).map((source) => (
                      <div
                        className="partnerSourceRow"
                        key={source.source}
                        title={`${source.source}: ${source.clicks} кликов, ${source.signups} регистраций, ${source.credited} подтверждённых депозитов на ${money(source.deposits)}, выплаты ${money(source.paid)}`}
                      >
                        <span className="partnerSourceName">
                          <b>{source.source}</b>
                          <i
                            style={{
                              width: `${Math.max(2, Math.round((source.clicks / Math.max(1, ...partners.sources.map((row) => row.clicks))) * 100))}%`,
                            }}
                          />
                        </span>
                        <span>{source.clicks}</span>
                        <span>{source.credited}</span>
                        <span>{money(source.paid)}</span>
                        <span>{source.epc.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}</span>
                        <span>{money(source.cac)}</span>
                      </div>
                    ))}
                    {partners.sources.length === 0 && <p className="adminHint">UTM-кликов пока нет.</p>}
                  </div>
                  <p className="adminHint">
                    EPC = выплаты ÷ клики, CAC = выплаты ÷ подтверждённые депозиты. Смотрите не на «дешёвый клик»,
                    а на канал, который приносит депозит и не требует выплат без денег.
                  </p>
                </div>
              </div>
            </section>
          )}

          {economy && economyDraft && (
            <section className="panel adminEconomy" id="admin-economy" aria-label="Экономика площадки">
              <div className="historyHead">
                <h2>Экономика площадки</h2>
                <span className="historyHint">
                  средний RTP кейсов {economy.summary.avgRtp}% · маржа {economy.summary.avgMargin}% · ручных цен{' '}
                  {economy.summary.manualPrices}
                </span>
              </div>
              <p className="adminHint">
                Цена кейса в режиме «целевой RTP» = стоимость содержимого ÷ RTP. Всё, что здесь меняется, сразу видно
                игрокам в каталоге и на странице честности, поэтому значения должны совпадать с опубликованными
                правилами.
              </p>
              <div className="economyGrid">
                <label className="field">
                  <span>Режим цены кейса</span>
                  <select
                    value={economyDraft.casePriceMode}
                    onChange={(event) =>
                      patchEconomy({ casePriceMode: event.target.value === 'catalog' ? 'catalog' : 'target-rtp' })
                    }
                  >
                    <option value="target-rtp">целевой RTP (рекомендуется)</option>
                    <option value="catalog">цены из каталога</option>
                  </select>
                </label>
                <label className="field">
                  <span>Целевой RTP кейсов, 0,80–0,98</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.8"
                    max="0.98"
                    value={economyDraft.targetRtp}
                    onChange={(event) => patchEconomy({ targetRtp: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Доля продажи предмета, 0–1</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    max="1"
                    value={economyDraft.sellbackRate}
                    onChange={(event) => patchEconomy({ sellbackRate: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Комиссия апгрейда, 0–0,3</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="0.3"
                    value={economyDraft.upgradeEdge}
                    onChange={(event) => patchEconomy({ upgradeEdge: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Маржа мин, 0–0,3</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="0.3"
                    value={economyDraft.minesEdge}
                    onChange={(event) => patchEconomy({ minesEdge: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Маржа плинко, 0–0,3</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="0.3"
                    value={economyDraft.plinkoEdge}
                    onChange={(event) => patchEconomy({ plinkoEdge: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Маржа костей, 0–0,3</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="0.3"
                    value={economyDraft.diceEdge}
                    onChange={(event) => patchEconomy({ diceEdge: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Маржа краша, 0–0,3</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="0.3"
                    value={economyDraft.crashEdge}
                    onChange={(event) => patchEconomy({ crashEdge: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Маржа колеса, 0–0,3</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="0.3"
                    value={economyDraft.wheelEdge}
                    onChange={(event) => patchEconomy({ wheelEdge: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Раскладка: низ вилки</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.5"
                    max="0.95"
                    value={economyDraft.contractBandLow}
                    onChange={(event) => patchEconomy({ contractBandLow: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Раскладка: верх вилки</span>
                  <input
                    type="number"
                    step="0.05"
                    min="1"
                    max="1.4"
                    value={economyDraft.contractBandHigh}
                    onChange={(event) => patchEconomy({ contractBandHigh: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Бонус дня</span>
                  <input
                    type="number"
                    step="10"
                    min="0"
                    value={economyDraft.dailyBonus}
                    onChange={(event) => patchEconomy({ dailyBonus: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Приветственный бонус</span>
                  <input
                    type="number"
                    step="50"
                    min="0"
                    value={economyDraft.welcomeBonus}
                    onChange={(event) => patchEconomy({ welcomeBonus: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Бонус к депозиту, %</span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="50"
                    value={economyDraft.depositBonusPercent}
                    onChange={(event) => patchEconomy({ depositBonusPercent: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Потолок бонуса к депозиту</span>
                  <input
                    type="number"
                    step="100"
                    min="0"
                    value={economyDraft.depositBonusMax}
                    onChange={(event) => patchEconomy({ depositBonusMax: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Рейкбек с оборота, %</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="5"
                    value={economyDraft.rakebackPercent}
                    onChange={(event) => patchEconomy({ rakebackPercent: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Награда за уровень</span>
                  <input
                    type="number"
                    step="10"
                    min="0"
                    value={economyDraft.levelReward}
                    onChange={(event) => patchEconomy({ levelReward: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Усиление VIP-клуба, ×</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="2"
                    value={economyDraft.vipBoost}
                    onChange={(event) => patchEconomy({ vipBoost: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Реферал 1-го уровня, %</span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="20"
                    value={economyDraft.referralPercent}
                    onChange={(event) => patchEconomy({ referralPercent: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>Реферал 2-го уровня, %</span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="10"
                    value={economyDraft.referralL2Percent}
                    onChange={(event) => patchEconomy({ referralL2Percent: Number(event.target.value) })}
                  />
                </label>
              </div>
              <div className="economyActions">
                <button className="btn btnGreen" onClick={() => void saveEconomy()} disabled={economyBusy !== null}>
                  {economyBusy === 'save' ? 'Сохраняем…' : 'Сохранить и применить'}
                </button>
                <button className="btn" onClick={() => void resetEconomy()} disabled={economyBusy !== null}>
                  {economyBusy === 'reset' ? 'Сбрасываем…' : 'Сбросить к дефолту'}
                </button>
                <span className="adminHint">
                  апгрейд {economy.summary.upgradeRtp}% · мины {economy.summary.minesRtp}% · плинко {economy.summary.plinkoRtp}% · кости {economy.summary.diceRtp}% · краш {economy.summary.crashRtp}% · колесо {economy.summary.wheelRtp}% · раскладка {economy.summary.contractRtp}% · рейкбек{' '}
                  {economy.summary.giveaways.rakebackPercent}% · VIP ×{economy.summary.vipBoost}
                </span>
              </div>
              <div className="inviteTableWrap">
                <table className="inviteTable economyTable">
                  <thead>
                    <tr>
                      <th>Кейс</th>
                      <th>EV</th>
                      <th>Цена</th>
                      <th>RTP</th>
                      <th>Маржа</th>
                      <th>Цена</th>
                    </tr>
                  </thead>
                  <tbody>
                    {economy.cases
                      .slice()
                      .sort((a, b) => a.rtp - b.rtp)
                      .slice(0, 14)
                      .map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.name}</td>
                          <td>{money(entry.ev)}</td>
                          <td>{money(entry.price)}</td>
                          <td>{entry.rtp}%</td>
                          <td>{entry.margin}%</td>
                          <td>
                            <input
                              className="economyPrice"
                              type="number"
                              min="5"
                              step="5"
                              placeholder={String(entry.price)}
                              value={economyDraft.casePriceOverrides[entry.id] ?? ''}
                              onChange={(event) => {
                                const raw = event.target.value.trim();
                                const next = { ...economyDraft.casePriceOverrides };
                                if (!raw) delete next[entry.id];
                                else next[entry.id] = Number(raw);
                                patchEconomy({ casePriceOverrides: next });
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <AdminLazy label="Кейсы и RTP">
            <AdminCases token={token} />
          </AdminLazy>

          <AdminLazy label="Леджер">
            <AdminLedger token={token} />
          </AdminLazy>

          <AdminLazy label="Эксперименты">
            <AdminExperiments token={token} />
          </AdminLazy>

          <AdminLazy label="Серия">
            <AdminStreakReport token={token} />
          </AdminLazy>

          <AdminLazy label="OG">
            <AdminOg token={token} />
          </AdminLazy>

          {gifts && (
            <section className="panel adminGifts" id="admin-gifts" aria-label="Отчёт по подаркам">
              <div className="historyHead">
                <div>
                  <h2>Подарки за период</h2>
                  <span className="historyHint">
                    леджер + стоимость кейсов дня · {gifts.from.slice(0, 10)} — {gifts.to.slice(0, 10)}
                  </span>
                </div>
                <div className="adminHeadActions">
                  {[7, 30, 90].map((days) => (
                    <button
                      key={days}
                      className={`chip${giftDays === days ? ' isOn' : ''}`}
                      onClick={() => void changeGiftDays(days)}
                      disabled={giftBusy}
                    >
                      {days} дн.
                    </button>
                  ))}
                  <button
                    className="btn btnSm"
                    onClick={() => void download(`/api/admin/export-gifts.csv?days=${giftDays}`, 'bubs-gifts.csv')}
                  >
                    CSV
                  </button>
                </div>
              </div>

              <div className="statTiles">
                <div className="statTile">
                  <span>Всего подарено</span>
                  <b>{money(gifts.totalCost)}</b>
                </div>
                <div className="statTile">
                  <span>Из леджера</span>
                  <b>{money(gifts.ledgerTotal)}</b>
                </div>
                <div className="statTile">
                  <span>Кейс дня, предметами</span>
                  <b>{money(gifts.freeCaseValue)}</b>
                </div>
                <div className="statTile">
                  <span>Доля оборота</span>
                  <b>{gifts.shareOfTurnover}%</b>
                </div>
                <div className="statTile">
                  <span>Получателей</span>
                  <b>{gifts.uniqueUsers}</b>
                </div>
                <div className="statTile">
                  <span>В среднем на игрока</span>
                  <b>{money(gifts.averagePerUser)}</b>
                </div>
              </div>

              {gifts.alert && (
                <div className={`adminGiftAlert is-${gifts.alert.level}`} role="status">
                  <strong>{gifts.alert.title}</strong>
                  <span>{gifts.alert.detail}</span>
                </div>
              )}

              {gifts.shareOfTurnover > 100 && (
                <p className="adminHint adminGiftWarn">
                  Автоматический клапан бонусов ограничивает прямые начисления процентными купонами к депозиту до роста оборота.
                </p>
              )}

              <div className="adminGiftGrid">
                <div className="adminGiftCats">
                  <div className="adminRiskHead">
                    <h3>Куда уходят подарки</h3>
                    <span>{gifts.ledgerCount} операций</span>
                  </div>
                  {gifts.categories.length === 0 && <p className="adminHint">За период подарков не было.</p>}
                  {gifts.categories.map((category) => (
                    <div className="adminGiftCat" key={category.id}>
                      <span>{category.label}</span>
                      <span className="adminGiftBar" aria-hidden="true">
                        <i style={{ width: `${Math.max(2, category.share)}%` }} />
                      </span>
                      <b>{money(category.amount)}</b>
                      <em>{category.share}%</em>
                    </div>
                  ))}
                </div>

                <div className="adminGiftChart">
                  <div className="adminRiskHead">
                    <h3>По дням</h3>
                    <span>высота — сумма подарков</span>
                  </div>
                  <div className="adminGiftBars" role="img" aria-label="Подарки по дням">
                    {gifts.series.map((day) => {
                      const max = Math.max(1, ...gifts.series.map((row) => row.total));
                      return (
                        <span
                          className="adminGiftCol"
                          key={day.date}
                          title={`${day.date}: бонусы ${money(day.ledger)}, кейс дня ${money(day.freeCases)}`}
                        >
                          <i style={{ height: `${Math.max(2, Math.round((day.total / max) * 100))}%` }} />
                          {gifts.days <= 30 && <em>{day.date.slice(8)}</em>}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="adminGiftTop">
                <h3>Кому больше всего</h3>
                {gifts.top.length === 0 ? (
                  <p className="adminHint">Нет данных за выбранный период.</p>
                ) : (
                  <ol>
                    {gifts.top.slice(0, 5).map((row) => (
                      <li key={row.userId}>
                        <span>{row.name}</span>
                        <b>{money(row.amount)}</b>
                        <em>{row.count} операций</em>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
          )}

          {series && (
            <div className="panel adminChart">
              <div className="historyHead">
                <h2>Динамика 14 дней</h2>
                <span className="historyHint">
                  ставки {money(series.totals.stakes)} · продажи {money(series.totals.sales)} · новые {series.totals.newUsers}
                </span>
              </div>
              <div className="chartBars" role="img" aria-label="Ставки по дням за 14 дней">
                {series.series.map((point) => {
                  const max = Math.max(1, ...series.series.map((row) => row.stakes));
                  const height = Math.max(3, Math.round((point.stakes / max) * 100));
                  return (
                    <div
                      className="chartCol"
                      key={point.date}
                      title={`${point.date}: ставки ${money(point.stakes)}, выдано скинами ${money(point.payout)}, бонусы ${money(point.bonuses)}, чистыми ${money(point.net)}, игроков ${point.active}, новых ${point.newUsers}`}
                    >
                      <span className="chartBar">
                        <i style={{ height: `${height}%` }} />
                      </span>
                      <em>{point.date.slice(8)}.{point.date.slice(5, 7)}</em>
                    </div>
                  );
                })}
              </div>
              <div className="chartLegend">
                <span>
                  <i className="chartSwatch" /> ставки за день
                </span>
                <span>
                  маржа {money(series.totals.ggr)} · бонусы −{money(series.totals.bonuses)} · чистыми{' '}
                  <b className={series.totals.net >= 0 ? 'moneyPlus' : 'moneyMinus'}>{money(series.totals.net)}</b> за период
                </span>
              </div>
            </div>
          )}

          <div className="panel adminFunnel">
            <div className="historyHead">
              <h2>Воронка</h2>
              <span className="historyHint">регистрация → пополнение → игра → вывод</span>
            </div>
            <div className="funnel">
              {[
                { key: 'registered', label: 'Профили', value: overview.totals.funnel.registered },
                { key: 'deposited', label: 'Пополнили', value: overview.totals.funnel.deposited },
                { key: 'played', label: 'Играли', value: overview.totals.funnel.played },
                { key: 'withdrew', label: 'Вывели', value: overview.totals.funnel.withdrew },
              ].map((step, index, list) => {
                const previous = index === 0 ? step.value : list[index - 1].value;
                const share = previous > 0 ? Math.round((step.value / previous) * 100) : 0;
                return (
                  <div className="funnelStep" key={step.key}>
                    <span className="funnelLabel">{step.label}</span>
                    <b>{step.value}</b>
                    <span className="funnelBar" aria-hidden="true">
                      <i style={{ width: `${overview.totals.funnel.registered > 0 ? Math.max(2, Math.round((step.value / overview.totals.funnel.registered) * 100)) : 0}%` }} />
                    </span>
                    <em>{index === 0 ? '100%' : `${share}% от прошлого шага`}</em>
                  </div>
                );
              })}
            </div>
            <dl className="adminMoney">
              <div>
                <dt>Ставки всего</dt>
                <dd>{money(overview.totals.spent)}</dd>
              </div>
              <div>
                <dt>Выдано скинами</dt>
                <dd>{money(overview.totals.won)}</dd>
              </div>
              <div>
                <dt>Маржа (ставки − выдача)</dt>
                <dd className={overview.totals.spent - overview.totals.won >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                  {money(overview.totals.spent - overview.totals.won)}
                </dd>
              </div>
              <div>
                <dt>Бонусы и акции</dt>
                <dd className="moneyMinus">−{money(overview.totals.bonusCost)}</dd>
              </div>
              <div>
                <dt>Чистая маржа после бонусов</dt>
                <dd className={overview.totals.netRevenue >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                  {money(overview.totals.netRevenue)}
                </dd>
              </div>
              <div>
                <dt>Пополнения</dt>
                <dd>{money(overview.totals.deposits)}</dd>
              </div>
            </dl>
          </div>

          <section className="panel adminLedger" id="admin-ledger" aria-label="Сверка леджера">
            <div>
              <h2>Сверка леджера</h2>
              <p>
                Сумма append-only операций сравнивается с балансами профилей. Расхождение — сигнал ошибки
                начисления или потерянной записи, а не «нормальный шум».
              </p>
              {ledgerCheck && (
                <p className={`adminLedgerState${ledgerCheck.ok ? ' adminLedgerOk' : ' adminLedgerBad'}`}>
                  {ledgerCheck.ok
                    ? `Сходится · ${ledgerCheck.ledgerUsers} из ${ledgerCheck.users} профилей в леджере · ${when(ledgerCheck.checkedAt)}`
                    : `Расхождений: ${ledgerCheck.mismatchCount} у ${ledgerCheck.ledgerUsers} профилей с операциями`}
                </p>
              )}
              {ledgerCheck && !ledgerCheck.ok && (
                <ul className="adminLedgerList">
                  {ledgerCheck.mismatches.slice(0, 5).map((entry) => (
                    <li key={entry.userId}>
                      <b>{entry.name}</b>: баланс {money(entry.balance)}, по леджеру {money(entry.ledger)} (
                      {entry.diff > 0 ? '+' : ''}
                      {money(entry.diff)})
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="adminLedgerActions">
              <button className="btn btnSm" onClick={() => void checkLedger('check')} disabled={ledgerBusy !== null}>
                {ledgerBusy === 'check' ? 'Сверяем…' : 'Сверить'}
              </button>
              <button className="btn btnSm" onClick={() => void checkLedger('backfill')} disabled={ledgerBusy !== null}>
                {ledgerBusy === 'backfill' ? 'Пишем…' : 'Вступительные остатки'}
              </button>
            </div>
          </section>

          <section className="panel adminPromos" id="admin-promos" aria-label="Промокоды">
            <div className="adminPromosHead">
              <div>
                <h2>Промокоды</h2>
                <p>Коды создаются здесь и живут в хранилище: лимит погашений, срок и отключение без удаления.</p>
              </div>
              <span>{promos.length ? `${promos.length} шт.` : 'пусто'}</span>
            </div>

            <form
              className="adminPromoForm"
              onSubmit={(event) => {
                event.preventDefault();
                void createPromoCode();
              }}
            >
              <label className="field">
                <span>Код</span>
                <input
                  value={promoCode}
                  onChange={(event) => setPromoCode(event.target.value.toUpperCase())}
                  placeholder="STREAM20"
                  maxLength={24}
                  autoComplete="off"
                />
              </label>
              <label className="field">
                <span>Механика</span>
                <select
                  value={promoKind}
                  onChange={(event) => setPromoKind(event.target.value as 'deposit_percent' | 'flat')}
                >
                  <option value="deposit_percent">% к пополнению (коммерческий)</option>
                  <option value="flat">Фикс. сумма ₽ (стрим-розыгрыш)</option>
                </select>
              </label>
              {promoKind === 'deposit_percent' ? (
                <>
                  <label className="field">
                    <span>Бонус % (5–40)</span>
                    <input
                      type="number"
                      min={5}
                      max={40}
                      value={promoBonusPct}
                      onChange={(event) => setPromoBonusPct(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>Мин. депозит</span>
                    <input
                      type="number"
                      min={50}
                      max={100000}
                      value={promoMinDeposit}
                      onChange={(event) => setPromoMinDeposit(event.target.value)}
                    />
                  </label>
                  <label className="field" style={{ justifyContent: 'center' }}>
                    <span>+ Спин барабана</span>
                    <input
                      type="checkbox"
                      checked={promoFreeDrum}
                      onChange={(event) => setPromoFreeDrum(event.target.checked)}
                    />
                  </label>
                </>
              ) : (
                <label className="field">
                  <span>Сумма, ₽</span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={promoAmount}
                    onChange={(event) => setPromoAmount(event.target.value)}
                  />
                </label>
              )}
              <label className="field">
                <span>Погашений</span>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={promoUses}
                  onChange={(event) => setPromoUses(event.target.value)}
                />
              </label>
              <label className="field">
                <span>Действует до</span>
                <input
                  type="datetime-local"
                  value={promoExpires}
                  onChange={(event) => setPromoExpires(event.target.value)}
                />
              </label>
              <button className="btn btnSm btnGreen" disabled={promoBusy || !promoCode.trim()}>
                {promoBusy ? 'Создаём…' : 'Создать'}
              </button>
            </form>

            <div className="adminPromoRows">
              {promos.map((promo) => (
                <div key={promo.id} className={`adminPromoRow${promo.active ? '' : ' adminPromoOff'}`}>
                  <b>{promo.code}</b>
                  <span>
                    {promo.kind === 'deposit_percent'
                      ? `+${promo.percent ?? promo.bonusPct ?? promo.amount ?? 15}% от ${money(promo.minDeposit ?? 100)}${promo.freeDrumSpin ? ' + Барабан' : ''}`
                      : `${money(promo.amount)} кап.`}
                  </span>
                  <span>
                    {promo.uses} / {promo.maxUses}
                  </span>
                  <span>{promo.expiresAt ? when(promo.expiresAt) : 'без срока'}</span>
                  <button className="btn btnSm" onClick={() => void togglePromo(promo)}>
                    {promo.active ? 'Выключить' : 'Включить'}
                  </button>
                </div>
              ))}
              {promos.length === 0 && (
                <p className="adminEmpty">
                  Ни одного кода. Публичных кодов «из воздуха» больше нет — только созданные здесь и записанные в аудит.
                </p>
              )}
            </div>
          </section>

          <div className="adminLayout">
            <section className="panel adminList" id="admin-users">
              <div className="adminListHead">
                <h2>Пользователи</h2>
                <label className="searchField adminSearch">
                  <Search size={15} aria-hidden="true" />
                  <span className="visually-hidden">Поиск пользователя</span>
                  <input
                    type="search"
                    value={query}
                    placeholder="Имя, id, Steam"
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void load(token, query);
                    }}
                  />
                </label>
              </div>

              <div className="adminRows">
                <div className="adminRow adminRowHead" aria-hidden="true">
                  <span>пользователь</span>
                  <span>баланс</span>
                  <span>инв.</span>
                  <span>откр.</span>
                  <span>апр.</span>
                </div>
                {users.map((user) => (
                  <button
                    key={user.id}
                    className={`adminRow${selected?.id === user.id ? ' active' : ''}`}
                    onClick={() => setSelected(user)}
                  >
                    <span className="adminWho">
                      <b>{user.name}</b>
                      <em>{user.steamId ? `steam ${user.steamId.slice(0, 6)}…` : user.id.slice(0, 8)}</em>
                      {user.blocked && <span className="badgeBlocked">блок</span>}
                      {user.vip && user.vip.tier.id !== 'starter' && (
                        <span className="badgeVip" style={{ ['--vip-accent' as string]: user.vip.tier.color }}>
                          VIP {user.vip.tier.name}
                        </span>
                      )}
                      {user.sameIp >= 2 && <span className="badgeRisk">IP ×{user.sameIp}</span>}
                      {user.risk >= 20 && (
                        <span className={`riskPill risk-${user.riskLevel ?? 'medium'}`}>риск {user.risk}</span>
                      )}
                      {user.kyc.status === 'pending' && <span className="badgeKyc">KYC</span>}
                    </span>
                    <span className="adminNum">{money(user.balance)}</span>
                    <span className="adminNum">{user.inventory}</span>
                    <span className="adminNum">{user.stats.opened}</span>
                    <span className="adminNum">{user.stats.upgrades}</span>
                  </button>
                ))}
                {users.length === 0 && <p className="adminEmpty">Никого не нашли.</p>}
              </div>
            </section>

            <aside className="panel adminPanel">
              {selected ? (
                <>
                  <h2>{selected.name}</h2>
                  <p className="adminPanelId">{selected.id}</p>
                  <dl className="adminFacts">
                    <div>
                      <dt>Баланс</dt>
                      <dd>{money(selected.balance)}</dd>
                    </div>
                    <div>
                      <dt>VIP-клуб</dt>
                      <dd>{selected.vip ? `${selected.vip.tier.name} · ${Math.round(selected.vip.progress * 100)}%` : '—'}</dd>
                    </div>
                    <div>
                      <dt>Инвентарь</dt>
                      <dd>
                        {selected.inventory} · {money(selected.inventoryValue)}
                      </dd>
                    </div>
                    <div>
                      <dt>Потрачено</dt>
                      <dd>{money(selected.stats.spent)}</dd>
                    </div>
                    <div>
                      <dt>Trade URL</dt>
                      <dd>{selected.tradeUrl ? 'привязана' : 'нет'}</dd>
                    </div>
                    <div>
                      <dt>Промокоды</dt>
                      <dd>{selected.promos.length ? selected.promos.join(', ') : '—'}</dd>
                    </div>
                    <div>
                      <dt>Сессии</dt>
                      <dd>{selected.sessions}</dd>
                    </div>
                    <div>
                      <dt>nonce</dt>
                      <dd>{selected.nonce}</dd>
                    </div>
                    <div>
                      <dt>Последний IP</dt>
                      <dd>{selected.lastIp ?? '—'}</dd>
                    </div>
                    <div>
                      <dt>Аккаунтов на IP</dt>
                      <dd>{selected.sameIp}</dd>
                    </div>
                    <div>
                      <dt>Депозитов / выводов за 24 ч</dt>
                      <dd>
                        {selected.deposits24h} / {selected.withdrawals24h}
                      </dd>
                    </div>
                    <div>
                      <dt>Скор риска</dt>
                      <dd>
                        <span className={`riskPill risk-${selected.riskLevel ?? 'low'}`}>
                          {selected.risk} · {RISK_LABEL[selected.riskLevel ?? 'low']}
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt>Бонусов получено</dt>
                      <dd>{money(selected.bonusReceived ?? 0)}</dd>
                    </div>
                    <div>
                      <dt>На выводе</dt>
                      <dd>{money(selected.pendingWithdrawalAmount ?? 0)}</dd>
                    </div>
                  </dl>

                  {(overview.totals.kycThreshold > 0 || selected.kyc.status !== 'none') && (
                    <div className={`adminKyc kyc-${selected.kyc.status}`}>
                      <div className="adminKycHead">
                        <span>Проверка личности</span>
                        <b>{KYC_LABEL[selected.kyc.status]}</b>
                      </div>
                      {selected.kyc.note && <em>{selected.kyc.note}</em>}
                      <div className="adminActions">
                        <button
                          className="btn btnGreen btnSm"
                          onClick={() => void reviewKyc('verified')}
                          disabled={busy || selected.kyc.status === 'verified'}
                        >
                          Подтвердить
                        </button>
                        <button
                          className="btn btnSm"
                          onClick={() => void reviewKyc('rejected')}
                          disabled={busy || selected.kyc.status === 'rejected'}
                        >
                          Отклонить
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="adminActions">
                    <button
                      className="btn btnSm"
                      onClick={() => void revokeSessions()}
                      disabled={sessionsBusy || selected.sessions === 0}
                      title="Закрыть все сессии профиля: пользователю придётся войти заново"
                    >
                      {sessionsBusy ? 'Закрываем…' : `Закрыть сессии (${selected.sessions})`}
                    </button>
                  </div>

                  {selected.riskReasons && selected.riskReasons.length > 0 && (
                    <div className="adminRiskReasons">
                      <span>Почему такой скор</span>
                      <ul>
                        {selected.riskReasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selected.flags.length > 0 && (
                    <div className="adminFlags">
                      {selected.flags.map((flag) => (
                        <span className="adminFlag" key={flag}>
                          {flag}
                        </span>
                      ))}
                    </div>
                  )}

                  <label className="field">
                    <span>Корректировка, ₽ (+/−)</span>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      step={100}
                      value={delta}
                      onChange={(event) => setDelta(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>Комментарий для аудита</span>
                    <input
                      value={note}
                      maxLength={120}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="причина операции"
                    />
                  </label>
                  <div className="adminActions">
                    <button className="btn btnGreen btnSm" onClick={() => void adjust(1)} disabled={busy}>
                      <Wallet size={14} />
                      Начислить
                    </button>
                    <button className="btn btnSm" onClick={() => void adjust(-1)} disabled={busy}>
                      Списать
                    </button>
                  </div>
                  <button
                    className={`btn btnSm btnBlock ${selected.blocked ? 'btnGreen' : 'btnDanger'}`}
                    onClick={() => void toggleBlock()}
                    disabled={busy}
                  >
                    {selected.blocked ? (
                      <>
                        <CheckCircle2 size={14} /> Снять блокировку
                      </>
                    ) : (
                      <>
                        <Ban size={14} /> Заблокировать
                      </>
                    )}
                  </button>
                  <p className="adminHint">
                    <ShieldAlert size={13} aria-hidden="true" /> Каждое действие попадает в аудит с вашим именем и
                    временем. Лимит — 100 000 ₽ за операцию.
                  </p>
                </>
              ) : (
                <p className="adminEmpty">Выберите пользователя в списке.</p>
              )}
            </aside>
          </div>

          <section className="section" id="admin-withdrawals">
            <div className="panel">
              <div className="historyHead">
                <h2>Очередь вывода</h2>
                <span className="historyHint">
                  активных: {withdrawals.filter((entry) => entry.status === 'pending' || entry.status === 'hold' || entry.status === 'sent').length}
                </span>
              </div>
              <AdminLazy label="Воронка вывода">
                <AdminWithdrawFunnel token={token} />
              </AdminLazy>
              <div className="adminNoteGrid">
                <label className="field adminNoteField">
                  <span>Ссылка на обмен (для «оффер отправлен»)</span>
                  <input
                    value={offerUrl}
                    maxLength={300}
                    onChange={(event) => setOfferUrl(event.target.value)}
                    placeholder="https://steamcommunity.com/tradeoffer/..."
                  />
                </label>
                <label className="field adminNoteField">
                  <span>Причина паузы (видит игрок)</span>
                  <select value={wdReason} onChange={(event) => setWdReason(event.target.value as HoldReason)}>
                    {HOLD_REASONS.map((reason) => (
                      <option value={reason.id} key={reason.id}>
                        {reason.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field adminNoteField">
                  <span>Комментарий (обязателен для отказа)</span>
                  <input
                    value={adminNote}
                    maxLength={160}
                    onChange={(event) => setAdminNote(event.target.value)}
                    placeholder="причина отказа или номер оффера"
                  />
                </label>
              </div>
              {withdrawals.length === 0 ? (
                <p className="adminEmpty">Заявок нет. Здесь появятся запросы пользователей.</p>
              ) : (
                <ul className="withdrawList adminWithdrawList">
                  {withdrawals.map((request) => (
                    <li className="withdrawRow" key={request.id}>
                      <img src={request.item.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                      <div className="withdrawBody">
                        <b>
                          {withdrawalTitle(request)}
                          {withdrawalItemCount(request) > 1 && (
                            <span className="badgeBundle">набор</span>
                          )}
                          {request.vipName && request.vipTier !== 'starter' && (
                            <span className="badgeVip adminWithdrawVip" style={{ ['--vip-accent' as string]: request.vipColor }}>
                              VIP {request.vipName}
                            </span>
                          )}
                        </b>
                        <span>
                          {request.userName} · {money(withdrawalValue(request))} · {when(request.createdAt)}
                          {request.note ? ` · ${request.note}` : ''}
                          {withdrawalItemCount(request) > 1 && (
                            <span className="adminWithdrawItems" title={withdrawalItems(request).map((entry) => entry.item.name).join(', ')}>
                              {' '}
                              · {withdrawalItemCount(request)} шт. в одном оффере
                            </span>
                          )}
                          {request.status === 'hold' && holdReasonView(request.holdReason) && (
                            <em className="adminWithdrawHold">{holdReasonView(request.holdReason)!.label}</em>
                          )}
                        </span>
                      </div>
                      <span className={`statusChip status-${request.status}`}>{withdrawalStatusRu(request.status)}</span>
                      <span className="adminWithdrawActions">
                        {request.status === 'pending' && (
                          <>
                            <button
                              className="btn btnSm"
                              onClick={() => void setWithdrawStatus(request.id, 'hold')}
                              disabled={wdBusy === request.id}
                              title={holdReasonView(wdReason)?.player}
                            >
                              На паузу
                            </button>
                            <button
                              className="btn btnSm"
                              onClick={() => void setWithdrawStatus(request.id, 'sent')}
                              disabled={wdBusy === request.id}
                            >
                              Оффер отправлен
                            </button>
                          </>
                        )}
                        {request.status === 'hold' && (
                          <>
                            <button
                              className="btn btnSm"
                              onClick={() => void setWithdrawStatus(request.id, 'pending')}
                              disabled={wdBusy === request.id}
                            >
                              Вернуть в очередь
                            </button>
                            <button
                              className="btn btnSm"
                              onClick={() => void setWithdrawStatus(request.id, 'sent')}
                              disabled={wdBusy === request.id}
                            >
                              Оффер отправлен
                            </button>
                          </>
                        )}
                        {request.status === 'sent' && (
                          <button
                            className="btn btnSm btnGreen"
                            onClick={() => void setWithdrawStatus(request.id, 'done')}
                            disabled={wdBusy === request.id}
                          >
                            Выдан
                          </button>
                        )}
                        {(request.status === 'pending' || request.status === 'hold' || request.status === 'sent') && (
                          <button
                            className="btn btnSm btnDanger"
                            onClick={() => void setWithdrawStatus(request.id, 'failed')}
                            disabled={wdBusy === request.id || adminNote.trim().length < 3}
                            title={adminNote.trim().length < 3 ? 'Сначала напишите причину отказа' : undefined}
                          >
                            Отклонить
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {risk && (
            <section className="section" id="admin-risk">
              <div className="panel adminRisk">
                <div className="historyHead">
                  <div>
                    <h2>Риск и очередь вывода</h2>
                    <span className="historyHint">
                      скор 0–100 · это подсказка, а не авто-блокировка · обновлено {when(risk.generatedAt)}
                    </span>
                  </div>
                  <span className="adminRiskLegend">
                    <i className="risk-low" /> низкий
                    <i className="risk-medium" /> средний
                    <i className="risk-high" /> высокий
                    <i className="risk-critical" /> критический
                  </span>
                </div>

                <div className="statTiles">
                  <div className="statTile">
                    <span>Высокий и критический</span>
                    <b>{risk.totals.flagged}</b>
                  </div>
                  <div className="statTile">
                    <span>Заявок на выводе</span>
                    <b>{risk.totals.pendingWithdrawals}</b>
                  </div>
                  <div className="statTile">
                    <span>Сумма в очереди</span>
                    <b>{money(risk.totals.pendingAmount)}</b>
                  </div>
                  <div className="statTile">
                    <span>Из них с риском ≥ 40</span>
                    <b className={risk.totals.riskyPendingAmount > 0 ? 'moneyMinus' : undefined}>
                      {money(risk.totals.riskyPendingAmount)}
                    </b>
                  </div>
                </div>

                <p className="adminHint">
                  Причины складываются из депозитов, возраста аккаунта, общего IP, бонусов и проверки личности.
                  Совпадение IP бывает и у семьи за одним Wi-Fi — поэтому решение принимает человек.
                </p>

                {risk.queue.length === 0 ? (
                  <>
                    <p className="adminEmpty">Очередь чистая: ни одной заявки и ни одного профиля с высоким риском.</p>
                    {risk.watchlist.length > 0 && (
                      <div className="adminRiskWatch">
                        <b>Наблюдение</b>
                        <span>средний скор, без заявок на вывод</span>
                        <div>
                          {risk.watchlist.map((row) => (
                            <button key={row.id} className="riskPill risk-medium" onClick={() => void openRiskUser(row)}>
                              {row.name} · {row.score}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="adminRiskRows">
                    <div className="adminRiskRow adminRiskRowHead" aria-hidden="true">
                      <span>профиль</span>
                      <span>скор</span>
                      <span>почему</span>
                      <span>вывод</span>
                      <span>KYC</span>
                      <span />
                    </div>
                    {risk.queue.map((row) => (
                      <div className={`adminRiskRow risk-${row.level}`} key={row.id}>
                        <span className="adminRiskWho">
                          <b>{row.name}</b>
                          <small>
                            депозит {money(row.depositedTotal)} · баланс {money(row.balance)} · {row.ageDays} дн.
                          </small>
                        </span>
                        <span className={`riskScore risk-${row.level}`}>
                          {row.score}
                          <small>{RISK_LABEL[row.level]}</small>
                        </span>
                        <span className="adminRiskWhy" title={row.reasons.join(' · ')}>
                          {row.reasons.length ? row.reasons.slice(0, 3).join(' · ') : 'нет явных признаков'}
                        </span>
                        <span className="adminRiskMoney">
                          {row.pendingWithdrawals > 0 ? (
                            <>
                              <b>{money(row.pendingWithdrawalAmount)}</b>
                              <small>{row.pendingWithdrawals} заявк.</small>
                            </>
                          ) : (
                            <em>нет</em>
                          )}
                        </span>
                        <span className={`statusChip kyc-${row.kyc}`}>{KYC_LABEL[row.kyc]}</span>
                        <button className="btn btnSm" onClick={() => void openRiskUser(row)}>
                          Открыть
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="section" id="admin-tickets">
            <div className="panel">
              <div className="historyHead">
                <h2>Обращения в поддержку</h2>
                <span className="historyHint">
                  открытых: {tickets.filter((ticket) => ticket.status !== 'closed').length}
                </span>
              </div>
              {tickets.length === 0 ? (
                <p className="adminEmpty">Обращений нет.</p>
              ) : (
                <ul className="ticketList adminTicketList">
                  {tickets.map((ticket) => {
                    const open = activeTicket === ticket.id;
                    return (
                      <li className={`ticketRow status-${ticket.status}`} key={ticket.id}>
                        <button className="ticketHead" onClick={() => setActiveTicket(open ? null : ticket.id)} aria-expanded={open}>
                          <span className="ticketSubject">{ticket.subject}</span>
                          <span className="ticketUser">
                            {ticket.userName}
                            {ticket.userBlocked ? ' · заблокирован' : ''}
                          </span>
                          <span className={`ticketStatus status-${ticket.status}`}>
                            {ticket.status === 'open' ? 'ждёт ответа' : ticket.status === 'answered' ? 'отвечено' : 'закрыто'}
                          </span>
                          <span className="ticketTime">{when(ticket.updatedAt)}</span>
                        </button>
                        {open && (
                          <div className="ticketThread">
                            {ticket.messages.map((message) => (
                              <div className={`ticketMessage from-${message.author}`} key={message.id}>
                                <span>{message.author === 'support' ? 'Поддержка' : ticket.userName}</span>
                                <p>{message.text}</p>
                                <em>{when(message.at)}</em>
                              </div>
                            ))}
                            {ticket.status !== 'closed' && (
                              <div className="ticketReply">
                                <SupportMacros
                                  token={token}
                                  onPick={(text) => setTicketReply((current) => insertSupportMacro(current, text))}
                                />
                                <textarea
                                  rows={3}
                                  value={ticketReply}
                                  onChange={(event) => setTicketReply(event.target.value)}
                                  placeholder="Ответ пользователю"
                                />
                                <div className="inlineActions">
                                  <button
                                    className="btn btnSm btnGreen"
                                    disabled={ticketBusy === ticket.id || ticketReply.trim().length < 2}
                                    onClick={() => void replyAdminTicket(ticket.id)}
                                  >
                                    Ответить
                                  </button>
                                  <button
                                    className="btn btnSm"
                                    disabled={ticketBusy === ticket.id || ticketReply.trim().length < 2}
                                    onClick={() => void replyAdminTicket(ticket.id, true)}
                                  >
                                    Ответить и закрыть
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <section className="section" id="admin-deposits">
            <div className="panel">
              <div className="historyHead">
                <h2>Депозиты скинов</h2>
                <span className="historyHint">
                  в ожидании: {deposits.filter((deposit) => deposit.status === 'pending').length}
                </span>
              </div>

              {depositFunnel && (
                <div className="depositFunnelPanel">
                  <div className="depositFunnelHead">
                    <div>
                      <b>Воронка пополнения · {depositFunnel.report.days} дней</b>
                      <span>
                        открыли {depositFunnel.report.totals.entryUsers} · дошли до денег{' '}
                        {depositFunnel.report.totals.fundedUsers}
                        {depositFunnel.report.totals.fundingRate !== null
                          ? ` · ${depositFunnel.report.totals.fundingRate}%`
                          : ' · мало данных'}
                        {depositFunnel.report.totals.medianFundMinutes !== null
                          ? ` · медиана ${Math.round(depositFunnel.report.totals.medianFundMinutes)} мин`
                          :''}
                      </span>
                    </div>
                    <div className="depositFunnelQueue" aria-label="Очередь депозитов">
                      <span>ждёт {depositFunnel.queue.pending}</span>
                      <span className={depositFunnel.queue.stale > 0 ? 'isWarn' : ''}>
                        старше 24 ч {depositFunnel.queue.stale}
                      </span>
                      <span className={depositFunnel.queue.highRisk > 0 ? 'isWarn' : ''}>
                        риск 40+ {depositFunnel.queue.highRisk}
                      </span>
                      <span>старейшая {depositFunnel.queue.oldestHours} ч</span>
                    </div>
                  </div>
                  <ol className="depositFunnelStages">
                    {depositFunnel.report.stages.map((stage) => (
                      <li key={stage.key} className={`branch-${stage.branch}`}>
                        <span>{stage.label}</span>
                        <b>{stage.users}</b>
                        <em>{stage.fromEntry === null ? '—' : `${stage.fromEntry}%`}</em>
                        <progress max={100} value={stage.fromEntry ?? 0} aria-label={`${stage.label}: ${stage.fromEntry ?? 0}%`} />
                        <small>{stage.events} событий</small>
                      </li>
                    ))}
                  </ol>
                  {depositFunnel.report.sources.length > 0 && (
                    <div className="depositFunnelSources">
                      <table>
                        <thead>
                          <tr>
                            <th>канал</th>
                            <th>открыли</th>
                            <th>оплатили</th>
                            <th>скины</th>
                            <th>сумма</th>
                          </tr>
                        </thead>
                        <tbody>
                          {depositFunnel.report.sources.map((source) => (
                            <tr key={source.source}>
                              <td>{source.source}</td>
                              <td>{source.pageViews}</td>
                              <td>{source.paid}</td>
                              <td>{source.accepted}</td>
                              <td>{money(source.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <p className="historyHint">
                    Воронка только измеряет: авто-напоминаний и писем «вернитесь оплатить» нет. Канал берётся из
                    utm_source или refSource, деньги и приём скинов подтверждает сервер.
                  </p>
                </div>
              )}

              {deposits.some((deposit) => deposit.status === 'pending') && (
                <div className="depositAdminBulk">
                  <button
                    className="btn btnSm"
                    onClick={() => {
                      const ids = deposits
                        .filter((deposit) => deposit.status === 'pending')
                        .slice(0, DEPOSIT_BULK_MAX)
                        .map((deposit) => deposit.id);
                      setDepositSelected(ids.length === depositSelected.length ? [] : ids);
                    }}
                  >
                    {depositSelected.length > 0 ? 'Снять выбор' : 'Выбрать ожидающие'}
                  </button>
                  <span>выбрано {depositSelected.length} из {DEPOSIT_BULK_MAX}</span>
                  <button
                    className="btn btnSm btnGreen"
                    disabled={depBulk || depositSelected.length === 0}
                    onClick={() => void bulkReviewDeposits('accept')}
                  >
                    <CheckCircle2 size={13} /> Принять выбранные
                  </button>
                  <button
                    className="btn btnSm btnDanger"
                    disabled={depBulk || depositSelected.length === 0}
                    onClick={() => void bulkReviewDeposits('reject')}
                  >
                    <Ban size={13} /> Отклонить выбранные
                  </button>
                  <input
                    className="adminNoteInput"
                    placeholder="Причина отказа для выбранных"
                    value={adminNote}
                    onChange={(event) => setAdminNote(event.target.value)}
                  />
                </div>
              )}

              {deposits.length === 0 ? (
                <p className="adminEmpty">Заявок нет: пользователи смогут прислать скины после входа через Steam.</p>
              ) : (
                <ul className="depositAdminList">
                  {deposits.map((deposit) => (
                    <li className={`depositAdminRow status-${deposit.status}`} key={deposit.id}>
                      <div className="depositAdminHead">
                        {deposit.status === 'pending' ? (
                          <input
                            type="checkbox"
                            aria-label={`Выбрать заявку ${deposit.id.slice(0, 8)}`}
                            checked={depositSelected.includes(deposit.id)}
                            disabled={depositSelected.length >= DEPOSIT_BULK_MAX && !depositSelected.includes(deposit.id)}
                            onChange={() => toggleDeposit(deposit.id)}
                          />
                        ) : (
                          <span className="depositCheckPlaceholder" aria-hidden="true" />
                        )}
                        <b>
                          {deposit.userName} · {deposit.items.length} шт. · {money(deposit.totalValue)}
                        </b>
                        <span>
                          {when(deposit.createdAt)} · steam {deposit.steamId ?? '—'}
                        </span>
                        <span className={`statusChip status-${deposit.status}`}>{deposit.status}</span>
                      </div>
                      <div className="depositAdminMeta">
                        <span className={deposit.stale ? 'isWarn' : ''}>
                          возраст {deposit.ageHours} ч{deposit.stale ? ' · дольше суток' : ''}
                        </span>
                        {deposit.status === 'pending' && <span>перед ним {deposit.queueAhead}</span>}
                        {deposit.risk && deposit.risk.level !== 'low' && (
                          <span
                            className={`depositRisk risk-${deposit.risk.level}`}
                            title={deposit.risk.reasons.join('; ')}
                          >
                            риск {deposit.risk.score} · {deposit.risk.level}
                          </span>
                        )}
                      </div>
                      {deposit.risk && deposit.risk.reasons.length > 0 && (
                        <p className="depositRiskReasons">{deposit.risk.reasons.join(' · ')}</p>
                      )}
                      <div className="depositAdminItems">
                        {deposit.items.map((item) => (
                          <span className="depositAdminItem" key={item.assetId} title={item.marketHashName}>
                            <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                            {money(item.price)}
                          </span>
                        ))}
                      </div>
                      <p className={`depositEta${deposit.timeline.stale ? ' isWarn' : ''}`}>
                        {deposit.timeline.etaLabel} · {deposit.timeline.etaDetail}
                      </p>
                      {deposit.status === 'pending' && (
                        <div className="depositAdminActions">
                          <button
                            className="btn btnSm btnGreen"
                            onClick={() => void reviewDeposit(deposit.id, 'accept')}
                            disabled={depBusy === deposit.id || depBulk}
                          >
                            <CheckCircle2 size={13} /> Обмен получен — зачислить
                          </button>
                          <button
                            className="btn btnSm btnDanger"
                            onClick={() => void reviewDeposit(deposit.id, 'reject')}
                            disabled={depBusy === deposit.id || depBulk}
                          >
                            <Ban size={13} /> Отклонить
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="section" id="admin-audit">
            <div className="panel">
              <h2>Аудит</h2>
              {overview.audit.length === 0 ? (
                <p className="adminEmpty">Пока пусто: действия из админки будут здесь.</p>
              ) : (
                <ul className="auditList">
                  {overview.audit.map((entry) => (
                    <li key={entry.id} className="auditRow">
                      <span className={`auditAction action-${entry.action}`}>{entry.action}</span>
                      <span className="auditTarget">{entry.target ?? '—'}</span>
                      <span className="auditDetail">{entry.detail ?? ''}</span>
                      <span className="auditTime">
                        {entry.actor} · {when(entry.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
