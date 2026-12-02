import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, LogIn, PackageOpen, Plus, Send, Wallet, X } from 'lucide-react';
import type { HistoryEntry, InventoryItem, Ticket, WithdrawalRequest } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_RU, RARITY_TINT, shortName, WEAR_RU, floatText } from '../lib/format.ts';
import { Coins } from '../components/Coins.tsx';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { holdReasonView } from '../../shared/withdrawals.ts';
import {
  summarizeBundle,
  withdrawalItemCount,
  withdrawalValue,
} from '../../shared/withdraw-bundle.ts';
import { withdrawalEta } from '../../shared/withdrawal-eta.ts';

const WEAR_CODE: Record<string, string> = {
  'Factory New': 'FN',
  'Minimal Wear': 'MW',
  'Field-Tested': 'FT',
  'Well-Worn': 'WW',
  'Battle-Scarred': 'BS',
};
const wearCode = (wear: string) => WEAR_CODE[wear] ?? wear.slice(0, 2).toUpperCase();

type Tab = 'all' | HistoryEntry['kind'];

const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'Всё' },
  { id: 'open', label: 'Кейсы' },
  { id: 'upgrade', label: 'Апгрейды' },
  { id: 'contract', label: 'Раскладки' },
  { id: 'battle', label: 'Баттлы' },
  { id: 'mines', label: 'Мины' },
  { id: 'plinko', label: 'Плинко' },
  { id: 'dice', label: 'Кости' },
  { id: 'crash', label: 'Краш' },
  { id: 'wheel', label: 'Колесо' },
  { id: 'sale', label: 'Продажи' },
  { id: 'withdraw', label: 'Выводы' },
  { id: 'deposit', label: 'Пополнения' },
  { id: 'bonus', label: 'Бонусы' },
];

const KIND_LABEL: Record<HistoryEntry['kind'], string> = {
  open: 'кейс',
  upgrade: 'апгрейд',
  contract: 'раскладка',
  battle: 'баттл',
  mines: 'мины',
  plinko: 'плинко',
  dice: 'кости',
  crash: 'краш',
  wheel: 'колесо',
  sale: 'продажа',
  withdraw: 'вывод',
  deposit: 'пополнение',
  bonus: 'бонус',
};

const LEDGER_LABEL: Record<string, string> = {
  deposit: 'пополнение',
  purchase: 'кейс',
  sale: 'продажа',
  bonus: 'бонус',
  adjust: 'корректировка',
  upgrade: 'апгрейд',
  contract: 'раскладка',
  battle: 'баттл',
};

const STATUS_LABEL: Record<WithdrawalRequest['status'], string> = {
  pending: 'ждёт отправки',
  hold: 'на проверке',
  sent: 'оффер отправлен',
  done: 'выдан',
  cancelled: 'отменён',
  failed: 'не удался',
};

interface WithdrawRules {
  minValue: number;
  maxActive: number;
  holdHours: number;
  etaHours?: number;
  etaSource?: 'rule' | 'observed';
  etaSample?: number;
  etaP90Hours?: number | null;
  minDeposit: number;
  kycThreshold: number;
  bundleEnabled?: boolean;
  bundleMaxItems?: number;
}

interface KycView {
  status: 'none' | 'pending' | 'verified' | 'rejected';
  requestedAt?: string;
  reviewedAt?: string;
  note?: string;
}

const DEFAULT_RULES: WithdrawRules = {
  minValue: 100,
  maxActive: 3,
  holdHours: 0,
  etaHours: 48,
  etaSource: 'rule',
  etaSample: 0,
  etaP90Hours: null,
  minDeposit: 0,
  kycThreshold: 0,
  bundleEnabled: true,
  bundleMaxItems: 10,
};

const KYC_LABEL: Record<KycView['status'], string> = {
  none: 'не начата',
  pending: 'на проверке',
  verified: 'пройдена',
  rejected: 'отклонена',
};

import { WearFloatBar } from '../components/WearFloatBar.tsx';

const TRADE_URL_RE = /^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d+&token=[A-Za-z0-9_-]{6,12}$/;

function when(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function Inventory() {
  const { user, loading, setUser, setAuthOpen, toast, setDepositOpen, refresh } = useApp();
  const economy = useEconomy();
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [tradeUrl, setTradeUrl] = useState('');
  const [tradeBusy, setTradeBusy] = useState(false);
  const [tradeSaved, setTradeSaved] = useState(false);
  const [requests, setRequests] = useState<WithdrawalRequest[]>([]);
  const [rules, setRules] = useState<WithdrawRules>(DEFAULT_RULES);
  const [queue, setQueue] = useState<{ active: number; pending: number; hold: number; sent: number; oldestAt: string | null } | null>(null);
  const [queueAhead, setQueueAhead] = useState<Record<string, number>>({});
  const [kyc, setKyc] = useState<KycView>({ status: 'none' });
  const [kycBusy, setKycBusy] = useState(false);
  const [withdrawItem, setWithdrawItem] = useState<InventoryItem | null>(null);
  const [withdrawBundle, setWithdrawBundle] = useState<InventoryItem[] | null>(null);
  const [withdrawTradeUrl, setWithdrawTradeUrl] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [sellFromWithdrawBusy, setSellFromWithdrawBusy] = useState(false);

  const totals = useMemo(() => {
    const items = user?.inventory ?? [];
    return {
      count: items.length,
      value: items.reduce((sum, entry) => sum + entry.item.price, 0),
      best: items.reduce((best, entry) => Math.max(best, entry.item.price), 0),
    };
  }, [user]);

  const pickedEntries = useMemo(
    () => (user?.inventory ?? []).filter((entry) => picked.has(entry.uid)),
    [user, picked],
  );
  const pickedAmount = pickedEntries.reduce((sum, entry) => sum + Math.floor(entry.item.price * economy.sellbackRate), 0);
  const belowMinEntries = useMemo(
    () => (user?.inventory ?? []).filter((entry) => entry.item.price < rules.minValue),
    [user, rules.minValue],
  );
  const belowMinAmount = belowMinEntries.reduce(
    (sum, entry) => sum + Math.floor(entry.item.price * economy.sellbackRate),
    0,
  );
  const pickedBundle = summarizeBundle(pickedEntries, rules.minValue, economy.sellbackRate);
  const withdrawItemsSelected = withdrawBundle ?? (withdrawItem ? [withdrawItem] : []);
  const withdrawBest = withdrawItemsSelected.reduce<InventoryItem | null>(
    (best, entry) => (!best || entry.item.price > best.item.price ? entry : best),
    null,
  );
  const withdrawTotal = withdrawItemsSelected.reduce((sum, entry) => sum + entry.item.price, 0);
  const withdrawSaleValue = withdrawItemsSelected.reduce(
    (sum, entry) => sum + Math.floor(entry.item.price * economy.sellbackRate),
    0,
  );

  const togglePick = (uid: string) => {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const sellPicked = async () => {
    if (!user || picked.size === 0) return;
    setBulkBusy(true);
    try {
      const payload = await api.post<{ balance: number; sold: number; amount: number; uids: string[] }>(
        '/api/inventory/sell-batch',
        { uids: [...picked] },
      );
      setUser({
        ...user,
        balance: payload.balance,
        inventory: user.inventory.filter((entry) => !payload.uids.includes(entry.uid)),
      });
      setPicked(new Set());
      setSelectMode(false);
      toast(`Продано ${payload.sold} шт. · +${money(payload.amount)} капель`, 'ok');
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось продать предметы', 'error');
      void refresh();
    } finally {
      setBulkBusy(false);
    }
  };

  const history = useMemo(() => {
    const entries = user?.history ?? [];
    return tab === 'all' ? entries : entries.filter((entry) => entry.kind === tab);
  }, [user, tab]);

  const loadWithdrawals = useCallback(async () => {
    if (!user) {
      setRequests([]);
      return;
    }
    try {
      const data = await api.get<{
        requests: WithdrawalRequest[];
        rules: WithdrawRules;
        kyc?: KycView;
        queue?: { active: number; pending: number; hold: number; sent: number; oldestAt: string | null };
        queueAhead?: Record<string, number>;
      }>('/api/withdrawals');
      setRequests(data.requests);
      setRules(data.rules);
      setQueue(data.queue ?? null);
      setQueueAhead(data.queueAhead ?? {});
      if (data.kyc) setKyc(data.kyc);
    } catch {
      /* гость или сеть — тихо */
    }
  }, [user]);

  useEffect(() => {
    void loadWithdrawals();
  }, [loadWithdrawals]);

  const requestKyc = async () => {
    setKycBusy(true);
    try {
      const data = await api.post<{ kyc: KycView }>('/api/me/kyc');
      setKyc(data.kyc);
      toast('Заявка отправлена — ответим в поддержке', 'ok');
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось отправить заявку', 'error');
    } finally {
      setKycBusy(false);
    }
  };

  const kycBlocked = rules.kycThreshold > 0 && kyc.status !== 'verified';

  const excludedUntil = user?.limits.selfExclusionUntil ? new Date(user.limits.selfExclusionUntil) : null;
  const excluded = Boolean(excludedUntil && excludedUntil.getTime() > Date.now());
  const [pauseAsk, setPauseAsk] = useState(false);
  const [limitsBusy, setLimitsBusy] = useState(false);
  const [today, setToday] = useState({ spent: 0, loss: 0 });
  const [eraseAsk, setEraseAsk] = useState(false);
  const [eraseConfirm, setEraseConfirm] = useState('');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketForm, setTicketForm] = useState(false);
  const [tSubject, setTSubject] = useState('');
  const [tText, setTText] = useState('');
  const [activeTicket, setActiveTicket] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [ticketBusy, setTicketBusy] = useState(false);

  const loadLimits = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.get<{ spentToday: number; lossToday: number }>('/api/me/limits');
      setToday({ spent: data.spentToday, loss: data.lossToday });
    } catch {
      /* гость или сеть */
    }
  }, [user]);

  useEffect(() => {
    void loadLimits();
  }, [loadLimits]);

  const saveLimit = async (kind: 'dailySpend' | 'dailyLoss', value: number) => {
    setLimitsBusy(true);
    try {
      const data = await api.post<{ spentToday: number; lossToday: number }>('/api/me/limits', { [kind]: value });
      setToday({ spent: data.spentToday, loss: data.lossToday });
      const label = kind === 'dailySpend' ? 'Дневной лимит трат' : 'Лимит проигрыша';
      toast(value > 0 ? `${label}: ${money(value)} капель` : `${label} снят`, 'ok');
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не сохранилось', 'error');
    } finally {
      setLimitsBusy(false);
    }
  };

  const loadTickets = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.get<{ tickets: Ticket[] }>('/api/support/tickets');
      setTickets(data.tickets);
    } catch {
      /* гость */
    }
  }, [user]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const createTicket = async () => {
    setTicketBusy(true);
    try {
      const data = await api.post<{ ticket: Ticket }>('/api/support/tickets', { subject: tSubject, text: tText });
      toast('Обращение создано — ответим в этом же окне', 'ok');
      setTicketForm(false);
      setTSubject('');
      setTText('');
      setActiveTicket(data.ticket.id);
      void loadTickets();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось отправить', 'error');
    } finally {
      setTicketBusy(false);
    }
  };

  const replyTicket = async (id: string) => {
    setTicketBusy(true);
    try {
      await api.post(`/api/support/tickets/${id}/reply`, { text: replyText });
      setReplyText('');
      void loadTickets();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось ответить', 'error');
    } finally {
      setTicketBusy(false);
    }
  };

  const eraseAccount = async () => {
    setLimitsBusy(true);
    try {
      await api.post('/api/me/erase', { confirm: eraseConfirm });
      toast('Персональные данные удалены, профиль закрыт', 'ok');
      setEraseAsk(false);
      window.location.href = '/';
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось удалить данные', 'error');
    } finally {
      setLimitsBusy(false);
    }
  };

  const startPause = async (hours: number) => {
    setLimitsBusy(true);
    try {
      await api.post('/api/me/self-exclusion', { hours });
      toast('Пауза включена. Игра и пополнения выключены до конца срока.', 'ok');
      setPauseAsk(false);
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось', 'error');
    } finally {
      setLimitsBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="container page">
        <div className="skeletonRow" style={{ height: 120 }} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container page">
        <div className="empty">
          <PackageOpen size={30} aria-hidden="true" color="var(--pink)" />
          <h2>Инвентарь ждёт первого дропа</h2>
          <p>Войдите через Steam — предметы из кейсов будут храниться здесь.</p>
          <button className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
            <LogIn size={16} />
            Войти
          </button>
        </div>
      </div>
    );
  }

  const sell = async (uid: string, price: number) => {
    setBusy(uid);
    try {
      const payload = await api.post<{ balance: number }>(`/api/inventory/${uid}/sell`);
      setUser({
        ...user,
        balance: payload.balance,
        inventory: user.inventory.filter((entry) => entry.uid !== uid),
      });
      toast(`+${money(Math.floor(price * economy.sellbackRate))} капель на баланс`, 'ok');
      void refresh();
    } catch (error) {
      toast(
        error instanceof ApiError && error.code === 'unauthorized' ? 'Сессия истекла — войдите заново' : 'Не удалось продать предмет',
        'error',
      );
      void refresh();
    } finally {
      setBusy(null);
    }
  };

  const saveTrade = async (raw: string, closeModal = false) => {
    const value = raw.trim();
    if (!value) {
      toast('Вставьте ссылку на обмен из Steam', 'error');
      return false;
    }
    if (!TRADE_URL_RE.test(value)) {
      toast('Это не похоже на trade-ссылку Steam', 'error');
      return false;
    }
    setTradeBusy(true);
    try {
      const payload = await api.post<{ tradeUrl: string }>('/api/me/trade-url', { tradeUrl: value });
      setUser({ ...user, tradeUrl: payload.tradeUrl });
      setTradeSaved(true);
      setTradeUrl('');
      setWithdrawTradeUrl('');
      toast('Trade-ссылка сохранена', 'ok');
      if (closeModal) setWithdrawItem(null);
      void refresh();
      return true;
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось сохранить ссылку', 'error');
      return false;
    } finally {
      setTradeBusy(false);
    }
  };

  const openWithdraw = (entry: InventoryItem) => {
    setWithdrawBundle(null);
    setWithdrawItem(entry);
    setWithdrawTradeUrl('');
  };

  const openWithdrawBundle = () => {
    if (pickedEntries.length === 0) return;
    setWithdrawItem(null);
    setWithdrawBundle(pickedEntries);
    setWithdrawTradeUrl('');
  };

  const closeWithdraw = () => {
    setWithdrawItem(null);
    setWithdrawBundle(null);
  };

  const confirmWithdraw = async () => {
    if (!withdrawItemsSelected.length) return;
    if (!user.tradeUrl) {
      await saveTrade(withdrawTradeUrl);
      return;
    }
    setWithdrawBusy(true);
    try {
      const uids = withdrawItemsSelected.map((entry) => entry.uid);
      const data = withdrawBundle
        ? await api.post<{ request: WithdrawalRequest }>('/api/inventory/withdraw-bundle', { uids })
        : await api.post<{ request: WithdrawalRequest }>(`/api/inventory/${uids[0]}/withdraw`);
      setRequests((current) => [data.request, ...current]);
      setUser({
        ...user,
        inventory: user.inventory.filter((entry) => !uids.includes(entry.uid)),
      });
      setPicked(new Set());
      setSelectMode(false);
      closeWithdraw();
      toast(
        withdrawBundle
          ? `Заявка на ${uids.length} предмета создана: уйдут одним трейд-оффером`
          : 'Заявка создана: предмет уйдёт трейд-ботом',
        'ok',
      );
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось создать заявку', 'error');
      void refresh();
    } finally {
      setWithdrawBusy(false);
    }
  };

  const sellFromWithdraw = async () => {
    if (!withdrawItemsSelected.length || !user) return;
    setSellFromWithdrawBusy(true);
    try {
      const uids = withdrawItemsSelected.map((entry) => entry.uid);
      if (withdrawBundle) {
        const payload = await api.post<{ balance: number; uids: string[] }>('/api/inventory/sell-batch', { uids });
        setUser({
          ...user,
          balance: payload.balance,
          inventory: user.inventory.filter((entry) => !payload.uids.includes(entry.uid)),
        });
        toast(`+${money(withdrawSaleValue)} капель на баланс`, 'ok');
      } else {
        const payload = await api.post<{ balance: number }>(`/api/inventory/${uids[0]}/sell`);
        setUser({
          ...user,
          balance: payload.balance,
          inventory: user.inventory.filter((entry) => entry.uid !== uids[0]),
        });
        toast(`+${money(withdrawSaleValue)} капель на баланс`, 'ok');
      }
      setPicked(new Set());
      setSelectMode(false);
      closeWithdraw();
      void refresh();
    } catch (error) {
      toast(
        error instanceof ApiError && error.code === 'unauthorized'
          ? 'Сессия истекла — войдите заново'
          : 'Не удалось продать предметы',
        'error',
      );
      void refresh();
    } finally {
      setSellFromWithdrawBusy(false);
    }
  };

  const cancelWithdraw = async (id: string) => {
    try {
      await api.post<{ request: WithdrawalRequest }>(`/api/withdrawals/${id}/cancel`);
      toast('Заявка отменена, предмет вернулся', 'ok');
      void loadWithdrawals();
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось отменить', 'error');
    }
  };

  const activeRequests = requests.filter(
    (entry) => entry.status === 'pending' || entry.status === 'hold' || entry.status === 'sent',
  );
  const noTradeUrl = !user.tradeUrl;
  const etaFor = (request: WithdrawalRequest) =>
    withdrawalEta({
      status: request.status,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      queueAhead: queueAhead[request.id] ?? 0,
      holdHours: rules.holdHours,
      etaHours: rules.etaHours,
      etaSource: rules.etaSource,
      etaSample: rules.etaSample,
      etaP90Hours: rules.etaP90Hours,
    });

  return (
    <div className="container page">
      <section className="profileBar">
        <div className="profileWho">
          <span className="profileAvatar" aria-hidden="true">
            {user.avatar ? <img loading="lazy" decoding="async" src={user.avatar} alt="" referrerPolicy="no-referrer" /> : user.name.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <span className="eyebrow">Склад скинов</span>
            <h1>{user.name}</h1>
            <p>
              {user.steamId ? `Steam ID ${user.steamId}` : 'профиль игрока'} · мгновенная продажа на счёт, обменник и вывод в Steam
            </p>
          </div>
        </div>
        <div className="profileMoney">
          <span>Баланс</span>
          <b>
            <Coins value={user.balance} size={15} />
          </b>
          <div className="profileMoneyActions">
            <button className="btn btnSm btnPrimary" onClick={() => setDepositOpen(true)}>
              <Plus size={14} />
              Пополнить
            </button>
            <Link className="btn btnSm btnGreen" to={user.inventory.length >= 2 ? '/changer?auto=knife' : '/changer'}>
              {user.inventory.length >= 2 ? 'Собрать на ТОП-скин' : 'Обменник скинов'}
            </Link>
            <Link className="btn btnSm" to="/">
              Открыть кейс
            </Link>
          </div>
        </div>
      </section>

      <div className="statTiles">
        <div className="statTile">
          <span>Открыто кейсов</span>
          <b>{user.stats.opened}</b>
        </div>
        <div className="statTile">
          <span>Апгрейдов</span>
          <b>{user.stats.upgrades}</b>
        </div>
        <div className="statTile">
          <span>Лучший дроп</span>
          <b>{money(user.stats.best)}</b>
        </div>
        <div className="statTile">
          <span>Раскладок</span>
          <b>{user.stats.contracts}</b>
        </div>
        <div className="statTile">
          <span>На выводе</span>
          <b>{activeRequests.length}</b>
        </div>
        <div className="statTile">
          <span>Стоимость инвентаря</span>
          <b>{money(totals.value)}</b>
        </div>
      </div>

      {user.goalItem && (
        <section className="panel goalBannerCard" aria-label="Моя цель CS2">
          <img src={user.goalItem.image} alt={user.goalItem.name} referrerPolicy="no-referrer" />
          <div className="goalBannerBody">
            <div className="goalBannerTop">
              <div>
                <span className="eyebrow">Моя цель CS2</span>
                <b>{shortName(user.goalItem.name)}</b>
              </div>
              <strong>
                {money(totals.value + user.balance)} / {money(user.goalItem.price)} капель
              </strong>
            </div>
            <div className="eventProgressBar">
              <div
                style={{
                  width: `${Math.min(100, Math.round(((totals.value + user.balance) / Math.max(1, user.goalItem.price)) * 100))}%`,
                }}
              />
            </div>
          </div>
          <div className="goalBannerActions">
            <Link className="btn btnSm btnPrimary" to={`/upgrade?target=${encodeURIComponent(user.goalItem.id)}`}>
              В апгрейд
            </Link>
            <Link className="btn btnSm btnGreen" to="/changer?auto=knife">
              Обменять
            </Link>
          </div>
        </section>
      )}

      <section className="panel tradePanel">
        <div className="tradePanelHead">
          <div>
            <h2>
              <Wallet size={16} aria-hidden="true" /> Trade-ссылка Steam
            </h2>
            <p>
              Нужна для вывода: бот присылает оффер по этой ссылке. Steam → «Инвентарь» → «Обмен» → «Создать ссылку».
              Ссылку видите только вы и бот. Ещё условие на стороне Steam — мобильный аутентификатор старше 7 дней,
              иначе обмен уйдёт в 15-дневный холд.
            </p>
          </div>
          {user.tradeUrl && (
            <span className="tradeState">
              <Check size={13} aria-hidden="true" /> сохранена
            </span>
          )}
        </div>
        <div className="tradeRow">
          <input
            type="url"
            value={tradeUrl}
            onChange={(event) => {
              setTradeUrl(event.target.value);
              setTradeSaved(false);
            }}
            placeholder={user.tradeUrl ? user.tradeUrl : 'https://steamcommunity.com/tradeoffer/new/?partner=…&token=…'}
            aria-label="Trade-ссылка"
            spellCheck={false}
          />
          <button className="btn btnSm" onClick={() => void saveTrade(tradeUrl)} disabled={tradeBusy}>
            {tradeBusy ? 'Сохраняем…' : tradeSaved ? 'Сохранено' : 'Сохранить'}
          </button>
        </div>
        <p className="tradeRules">
          Минимум к выводу — {money(rules.minValue)} капель ·{' '}
          {rules.etaSource === 'observed' && rules.etaHours
            ? `медиана выдачи ${rules.etaHours} ч (${rules.etaSample ?? 0} заявок)`
            : `отправка до ${rules.etaHours ?? 48} ч`}{' '}
          · одновременно {rules.maxActive} заявки ·{' '}
          {rules.holdHours > 0 ? `новый предмет держим ${rules.holdHours} ч` : 'без дополнительного удержания'} ·{' '}
          {rules.minDeposit > 0 ? `вывод после пополнения на ${money(rules.minDeposit)}` : 'пополнение не требуется'}
          {rules.kycThreshold > 0 ? ` · от ${money(rules.kycThreshold)} — проверка личности` : ''}
        </p>

        {rules.kycThreshold > 0 && (
          <div className={`kycCard kyc-${kyc.status}`}>
            <div>
              <span className="kycLabel">Проверка личности</span>
              <b>{KYC_LABEL[kyc.status]}</b>
              <p>
                {kyc.status === 'verified'
                  ? 'Крупные выводы открыты.'
                  : kyc.status === 'pending'
                    ? 'Заявка у поддержки. Обычно отвечаем в течение суток; детали — в тикете.'
                    : kyc.status === 'rejected'
                      ? kyc.note || 'Проверка не пройдена — напишите в поддержку, обсудим, что дослать.'
                      : `Нужна для вывода предметов дороже ${money(rules.kycThreshold)} капель. Это ручная проверка: поддержка попросит подтвердить, что аккаунт ваш.`}
              </p>
            </div>
            {(kyc.status === 'none' || kyc.status === 'rejected') && (
              <button className="btn btnSm" onClick={() => void requestKyc()} disabled={kycBusy}>
                {kycBusy ? 'Отправляем…' : 'Пройти проверку'}
              </button>
            )}
          </div>
        )}
      </section>

      {requests.length > 0 && (
        <section className="section withdrawalSection">
          <div className="historyHead">
            <h2 className="sectionTitle">Заявки на вывод</h2>
            <span className="historyHint">обновляются, когда бот отправляет оффер</span>
          </div>
          {queue && queue.active > 0 && (
            <div className="withdrawQueue" aria-label="Очередь вывода">
              <b>{queue.pending} ждут отправки</b>
              <span>
                {queue.hold > 0 ? `${queue.hold} на проверке · ` : ''}
                {queue.sent > 0 ? `${queue.sent} с оффером · ` : ''}
                {queue.oldestAt ? `самая старая с ${when(queue.oldestAt)}` : 'очередь пуста'}
              </span>
            </div>
          )}
          <ul className="withdrawList">
            {requests.map((request) => (
              <li className={`withdrawRow status-${request.status}`} key={request.id}>
                <img src={request.item.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                <div className="withdrawBody">
                  <b>
                    {shortName(request.item.item.name)}
                    {withdrawalItemCount(request) > 1 && (
                      <em className="withdrawBundleBadge">набор · {withdrawalItemCount(request)} шт.</em>
                    )}
                  </b>
                  <span>
                    {money(withdrawalValue(request))} капель · создана {when(request.createdAt)}
                    {request.note ? ` · ${request.note}` : ''}
                    {request.status === 'hold' && holdReasonView(request.holdReason) && (
                      <em className="withdrawHold">
                        {holdReasonView(request.holdReason)!.label}: {holdReasonView(request.holdReason)!.player}
                      </em>
                    )}
                  </span>
                  {(() => {
                    const eta = etaFor(request);
                    return (
                      <span className="withdrawEtaWrap">
                        <em className={`withdrawEta is-${eta.tone}`}>{eta.label}</em>
                        <small>{eta.detail}</small>
                      </span>
                    );
                  })()}
                </div>
                <span className={`statusChip status-${request.status}`}>{STATUS_LABEL[request.status]}</span>
                {request.status === 'pending' || request.status === 'hold' ? (
                  <button className="btn btnSm" onClick={() => void cancelWithdraw(request.id)}>
                    Отменить
                  </button>
                ) : (
                  <span className="withdrawSpacer" aria-hidden="true" />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="sectionHead invHead">
        <div>
          <h2 className="sectionTitle">Предметы</h2>
          <p className="sectionNote">
            {totals.count} шт. · лучший {money(totals.best)} капель · продажа на баланс за {Math.round(economy.sellbackRate * 100)}% цены рынка
          </p>
        </div>
        <div className="invHeadActions">
          <span className="invCount">
            <Coins value={totals.value} size={12} />
          </span>
          {totals.count > 1 && (
            <button
              className="btn btnSm"
              onClick={() => {
                setSelectMode((current) => !current);
                setPicked(new Set());
              }}
            >
              {selectMode ? 'Отменить выбор' : 'Выбрать несколько'}
            </button>
          )}
        </div>
      </div>

      {totals.count === 0 ? (
        <div className="empty">
          <PackageOpen size={30} aria-hidden="true" color="var(--pink)" />
          <h2>Пока пусто</h2>
          <p>Откройте первый кейс — предмет появится здесь, его можно продать или вывести в Steam.</p>
          <Link className="btn btnPrimary" to="/">
            Выбрать кейс
          </Link>
        </div>
      ) : (
        <div className="invGrid">
          {user.inventory.map((entry) => (
            <article
              className={`invCard${selectMode ? ' invCardSelectable' : ''}${picked.has(entry.uid) ? ' invCardPicked' : ''}`}
              key={entry.uid}
              style={{ ['--tier' as string]: RARITY_TINT[entry.item.rarity] }}
              role={selectMode ? 'checkbox' : undefined}
              aria-checked={selectMode ? picked.has(entry.uid) : undefined}
              tabIndex={selectMode ? 0 : undefined}
              onClick={selectMode ? () => togglePick(entry.uid) : undefined}
              onKeyDown={
                selectMode
                  ? (event) => {
                      if (event.key === ' ' || event.key === 'Enter') {
                        event.preventDefault();
                        togglePick(entry.uid);
                      }
                    }
                  : undefined
              }
            >
              {selectMode && (
                <span className="invPickMark" aria-hidden="true">
                  {picked.has(entry.uid) ? <Check size={14} /> : null}
                </span>
              )}
              <div className="invArt">
                <img src={entry.item.image} alt={entry.item.name} loading="lazy" referrerPolicy="no-referrer" />
              </div>
              <span className="wearBadge">{wearCode(entry.item.wear)}</span>
              <h2 className="invName">{shortName(entry.item.name)}</h2>
              <WearFloatBar uid={entry.uid} name={entry.item.name} floatValue={entry.item.float} compact />
              {!selectMode && (
                <>
                  <div className="invFoot">
                    <Coins className="invPrice" value={entry.item.price} size={11} />
                    <button
                      className="btn btnSm btnGreen"
                      title={`Продать за ${money(Math.floor(entry.item.price * economy.sellbackRate))} капель`}
                      onClick={() => void sell(entry.uid, entry.item.price)}
                      disabled={busy === entry.uid}
                    >
                      {busy === entry.uid ? '…' : `Продать +${money(Math.floor(entry.item.price * economy.sellbackRate))}`}
                    </button>
                  </div>
                  <button className="btn btnSm invWithdrawBtn" onClick={() => openWithdraw(entry)}>
                    <Send size={13} /> Вывести в Steam
                  </button>
                </>
              )}
            </article>
          ))}
        </div>
      )}

      {selectMode && (
        <div className="invBulkBar" role="region" aria-label="Пакетная продажа">
          <span className="invBulkSummary">
            {picked.size > 0
              ? `${picked.size} шт. · +${money(pickedAmount)} капель`
              : `Отметьте предметы — продадим за ${Math.round(economy.sellbackRate * 100)}% цены рынка`}
          </span>
          <div className="invBulkActions">
            {picked.size > 0 && !pickedBundle.enough && (
              <span className="invBulkHint">До вывода: {money(pickedBundle.gap)}</span>
            )}
            <button
              className="btn btnSm btnPrimary"
              onClick={openWithdrawBundle}
              disabled={!pickedBundle.enough || rules.bundleEnabled === false || picked.size > (rules.bundleMaxItems ?? 10)}
              title={
                rules.bundleEnabled === false
                  ? 'Вывод набором временно выключен'
                  : picked.size > (rules.bundleMaxItems ?? 10)
                    ? `В наборе максимум ${rules.bundleMaxItems ?? 10} предметов`
                    : pickedBundle.enough
                      ? `Вывести ${picked.size} предмета одним трейд-оффером`
                      : `Набор стоит ${money(pickedBundle.value)} из ${money(rules.minValue)} капель`
              }
            >
              <Send size={13} /> Вывести выбранное
            </button>
            {belowMinEntries.length > 0 && (
              <button
                className="btn btnSm"
                title={`Предметы дешевле минимума вывода · продажа даст +${money(belowMinAmount)} капель`}
                onClick={() => setPicked(new Set(belowMinEntries.map((entry) => entry.uid)))}
              >
                Ниже минимума ({belowMinEntries.length})
              </button>
            )}
            <button
              className="btn btnSm"
              onClick={() => setPicked(new Set((user.inventory ?? []).map((entry) => entry.uid)))}
            >
              Все
            </button>
            <button className="btn btnSm" onClick={() => setPicked(new Set())} disabled={picked.size === 0}>
              Снять
            </button>
            <button
              className="btn btnSm btnGreen"
              onClick={() => void sellPicked()}
              disabled={picked.size === 0 || bulkBusy}
            >
              {bulkBusy ? 'Продаём…' : `Продать${picked.size ? ` (${picked.size})` : ''}`}
            </button>
          </div>
        </div>
      )}

      <section className="section">
        <div className="historyHead">
          <h2 className="sectionTitle">Движение средств</h2>
          <Link className="btn btnSm" to="/deposit">
            Пополнить
          </Link>
        </div>
        {user.ledger.length === 0 ? (
          <p className="historyEmpty">Пока нет операций: пополнения, покупки и продажи появятся здесь.</p>
        ) : (
          <ul className="ledgerList">
            {user.ledger.slice(0, 10).map((entry) => (
              <li className="ledgerRow" key={entry.id}>
                <span className="ledgerKind">{LEDGER_LABEL[entry.kind] ?? entry.kind}</span>
                <span className="ledgerNote">{entry.note ?? entry.ref ?? '—'}</span>
                <span className={`ledgerAmount${entry.amount > 0 ? ' plus' : ''}`}>
                  {entry.amount > 0 ? '+' : ''}
                  {money(entry.amount)}
                </span>
                <span className="ledgerBalance">итог {money(entry.balanceAfter)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="historyHint" style={{ marginBlockStart: '0.4rem' }}>
          Леджер неизменяем: каждая строка — одна операция с балансом и остатком после неё.
        </p>
      </section>

      <details className="section rgPanel rgCollapsedDrawer">
        <summary className="rgDrawerSummary">
          <span>Лимиты, пауза аккаунта и выгрузка данных</span>
          <span className="rgStatus">{excluded ? 'пауза активна' : 'открыть'}</span>
        </summary>

        {excluded && excludedUntil ? (
          <p className="rgCallout">
            Пауза активна до {excludedUntil.toLocaleDateString('ru-RU')}.
          </p>
        ) : null}

        <div className="rgRow">
          <span className="rgLabel">Дневной лимит</span>
          <div className="rgChoices">
            {[0, 1000, 5000, 10_000].map((value) => (
              <button
                key={value}
                className={`chip${user.limits.dailySpend === value ? ' isOn' : ''}`}
                disabled={limitsBusy || excluded}
                onClick={() => void saveLimit('dailySpend', value)}
              >
                {value === 0 ? 'без лимита' : money(value)}
              </button>
            ))}
          </div>
          <span className="rgToday">сегодня {money(today.spent)}</span>
        </div>

        <div className="rgRow">
          <span className="rgLabel">Стоп-лимит</span>
          <div className="rgChoices">
            {[0, 1000, 5000, 10_000].map((value) => (
              <button
                key={value}
                className={`chip${user.limits.dailyLoss === value ? ' isOn' : ''}`}
                disabled={limitsBusy || excluded}
                onClick={() => void saveLimit('dailyLoss', value)}
              >
                {value === 0 ? 'без лимита' : money(value)}
              </button>
            ))}
          </div>
        </div>

        <div className="rgRow">
          <span className="rgLabel">Тайм-аут</span>
          <div className="rgChoices">
            {pauseAsk ? (
              <>
                <button className="chip isOn" disabled={limitsBusy} onClick={() => void startPause(24)}>
                  24 часа
                </button>
                <button className="chip" disabled={limitsBusy} onClick={() => void startPause(168)}>
                  7 дней
                </button>
                <button className="chip" disabled={limitsBusy} onClick={() => void startPause(720)}>
                  30 дней
                </button>
                <button className="chip" disabled={limitsBusy} onClick={() => void startPause(4320)}>
                  6 месяцев
                </button>
                <button className="chip" onClick={() => setPauseAsk(false)}>
                  отмена
                </button>
              </>
            ) : (
              <button className="chip" disabled={limitsBusy || excluded} onClick={() => setPauseAsk(true)}>
                {excluded ? 'уже на паузе' : 'взять паузу'}
              </button>
            )}
          </div>
        </div>
        <div className="rgRow">
          <span className="rgLabel">Мои данные</span>
          <div className="rgChoices">
            <a className="chip" href="/api/me/export.csv">
              Скачать операции CSV
            </a>
            <button className={`chip${eraseAsk ? ' isOn' : ''}`} disabled={limitsBusy} onClick={() => setEraseAsk((value) => !value)}>
              Удалить профиль
            </button>
          </div>
        </div>
        {eraseAsk && (
          <div className="rgErase">
            <p>Баланс должен быть нулевым, активных выводов быть не должно.</p>
            <label className="field">
              <span>Введите УДАЛИТЬ для подтверждения</span>
              <input value={eraseConfirm} onChange={(event) => setEraseConfirm(event.target.value)} placeholder="УДАЛИТЬ" />
            </label>
            <button
              className="btn btnSm btnDanger"
              disabled={limitsBusy || eraseConfirm !== 'УДАЛИТЬ'}
              onClick={() => void eraseAccount()}
            >
              Удалить безвозвратно
            </button>
          </div>
        )}
      </details>

      <section className="section supportPanel">
        <div className="historyHead">
          <h2 className="sectionTitle">Поддержка</h2>
          <div className="supportActions">
            <span className="historyHint">
              открытых: {tickets.filter((ticket) => ticket.status !== 'closed').length}
            </span>
            <button className="btn btnSm" onClick={() => setTicketForm((value) => !value)}>
              {ticketForm ? 'Свернуть' : 'Новое обращение'}
            </button>
          </div>
        </div>

        {ticketForm && (
          <div className="ticketForm">
            <label className="field">
              <span>Тема</span>
              <input value={tSubject} maxLength={120} onChange={(event) => setTSubject(event.target.value)} placeholder="Например: не пришёл обмен" />
            </label>
            <label className="field">
              <span>Что случилось</span>
              <textarea
                value={tText}
                maxLength={2000}
                rows={4}
                onChange={(event) => setTText(event.target.value)}
                placeholder="Опишите шаги, время и номер заявки"
              />
            </label>
            <button className="btn btnGreen btnSm" disabled={ticketBusy || tSubject.trim().length < 3 || tText.trim().length < 10} onClick={() => void createTicket()}>
              Отправить
            </button>
          </div>
        )}

        {tickets.length === 0 ? (
          <p className="historyEmpty">Обращений нет. Пишите сюда — ответ появится в этом же окне и в уведомлениях.</p>
        ) : (
          <ul className="ticketList">
            {tickets.map((ticket) => {
              const open = activeTicket === ticket.id;
              return (
                <li className={`ticketRow status-${ticket.status}`} key={ticket.id}>
                  <button className="ticketHead" onClick={() => setActiveTicket(open ? null : ticket.id)} aria-expanded={open}>
                    <span className="ticketSubject">{ticket.subject}</span>
                    <span className={`ticketStatus status-${ticket.status}`}>
                      {ticket.status === 'open' ? 'ждёт ответа' : ticket.status === 'answered' ? 'ответ поддержки' : 'закрыто'}
                    </span>
                    <span className="ticketTime">{new Date(ticket.updatedAt).toLocaleDateString('ru-RU')}</span>
                  </button>
                  {open && (
                    <div className="ticketThread">
                      {ticket.messages.map((message) => (
                        <div className={`ticketMessage from-${message.author}`} key={message.id}>
                          <span>{message.author === 'support' ? 'Поддержка' : 'Вы'}</span>
                          <p>{message.text}</p>
                          <em>{new Date(message.at).toLocaleString('ru-RU')}</em>
                        </div>
                      ))}
                      {ticket.status !== 'closed' ? (
                        <div className="ticketReply">
                          <textarea
                            rows={3}
                            value={replyText}
                            maxLength={2000}
                            onChange={(event) => setReplyText(event.target.value)}
                            placeholder="Дополнить обращение"
                          />
                          <button className="btn btnSm" disabled={ticketBusy || replyText.trim().length < 2} onClick={() => void replyTicket(ticket.id)}>
                            Ответить
                          </button>
                        </div>
                      ) : (
                        <p className="historyHint">Обращение закрыто. Если проблема осталась — создайте новое.</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="section">
        <div className="historyHead">
          <h2 className="sectionTitle">История</h2>
          <div className="histTabs" role="tablist" aria-label="История">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                role="tab"
                aria-selected={tab === entry.id}
                className={`histTab${tab === entry.id ? ' active' : ''}`}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        {history.length === 0 ? (
          <p className="historyEmpty">Здесь появятся открытия, апгрейды, продажи и выводы. Пока пусто.</p>
        ) : (
          <ul className="historyList">
            {history.map((entry) => (
              <li className="historyRow" key={entry.id}>
                <span className={`historyDot kind-${entry.kind}`} aria-hidden="true" />
                <div className="historyText">
                  <b>{entry.title}</b>
                  <span>
                    {KIND_LABEL[entry.kind]} · {when(entry.at)}
                    {entry.detail ? ` · ${entry.detail}` : ''}
                  </span>
                </div>
                <span
                  className={`historyValue${entry.kind === 'sale' || entry.kind === 'bonus' || entry.kind === 'deposit' ? ' plus' : ''}`}
                >
                  {entry.kind === 'sale' || entry.kind === 'bonus' || entry.kind === 'deposit' ? '+' : ''}
                  {money(entry.value)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section">
        <div className="panel">
          <h2>Как проходит вывод</h2>
          <ol className="upgradeSteps">
            <li>Вы создаёте заявку — предмет закрепляется за ней и исчезает из свободного инвентаря.</li>
            <li>Бот отправляет Steam-оффер по вашей Trade-ссылке; статус меняется на «оффер отправлен».</li>
            <li>Вы принимаете обмен. Скин приходит с Trade Protection на 7 дней: играть можно сразу, обменивать — после.</li>
            <li>Если оффер не принят или бот не смог его отправить, заявка закрывается и предмет возвращается.</li>
          </ol>
          <div className="inlineActions">
            <button className="btn btnSm" onClick={() => setDepositOpen(true)}>
              Пополнить баланс
            </button>
            <Link className="btn btnSm" to="/legal">
              Правила вывода
            </Link>
          </div>
        </div>
      </section>

      {withdrawItemsSelected.length > 0 && withdrawBest && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label={withdrawBundle ? 'Вывод набора' : 'Вывод предмета'}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeWithdraw();
          }}
        >
          <div className="modalCard withdrawModal">
            <div className="modalHead">
              <div>
                <h2>{withdrawBundle ? 'Вывод набора' : 'Вывод в Steam'}</h2>
                <p className="modalSub">
                  {withdrawBundle
                    ? `${withdrawItemsSelected.length} предмета на ${money(withdrawTotal)} капель уйдут одним трейд-оффером по вашей Trade-ссылке.`
                    : 'Заявку обработает трейд-бот. Предмет уходит по вашей Trade-ссылке.'}
                </p>
              </div>
              <button className="closeBtn" onClick={closeWithdraw} aria-label="Закрыть">
                <X size={17} />
              </button>
            </div>

            <div
              className="withdrawPreview"
              style={{ ['--tier' as string]: RARITY_TINT[withdrawBest.item.rarity] }}
            >
              <img loading="lazy" decoding="async" src={withdrawBest.item.image} alt={withdrawBest.item.name} referrerPolicy="no-referrer" />
              <div>
                <span className="resultKicker">
                  {withdrawBundle ? `Набор · ${withdrawItemsSelected.length} шт.` : RARITY_RU[withdrawBest.item.rarity]}
                </span>
                <b>{shortName(withdrawBest.item.name)}</b>
                <Coins value={withdrawTotal} size={12} />
                {withdrawBundle && (
                  <small className="withdrawBundleNames">
                    {withdrawItemsSelected
                      .slice(1, 4)
                      .map((entry) => shortName(entry.item.name))
                      .join(' · ')}
                    {withdrawItemsSelected.length > 4 ? ` · ещё ${withdrawItemsSelected.length - 4}` : ''}
                  </small>
                )}
              </div>
            </div>

            <ul className="checkList">
              <li className={user.tradeUrl ? 'ok' : 'bad'}>
                {user.tradeUrl ? <Check size={14} /> : <X size={14} />}
                Trade-ссылка {user.tradeUrl ? 'сохранена' : 'не указана'}
              </li>
              <li className={withdrawTotal >= rules.minValue ? 'ok' : 'bad'}>
                {withdrawTotal >= rules.minValue ? <Check size={14} /> : <X size={14} />}
                Минимум {money(rules.minValue)} капель: в наборе {money(withdrawTotal)}
              </li>
              <li className={activeRequests.length < rules.maxActive ? 'ok' : 'bad'}>
                {activeRequests.length < rules.maxActive ? <Check size={14} /> : <X size={14} />}
                Активных заявок {activeRequests.length} из {rules.maxActive}
              </li>
              {rules.minDeposit > 0 && (
                <li className={user.depositedTotal >= rules.minDeposit ? 'ok' : 'bad'}>
                  {user.depositedTotal >= rules.minDeposit ? <Check size={14} /> : <X size={14} />}
                  Пополнено {money(user.depositedTotal)} из {money(rules.minDeposit)}
                </li>
              )}
              {rules.kycThreshold > 0 && withdrawTotal >= rules.kycThreshold && (
                <li className={kyc.status === 'verified' ? 'ok' : 'bad'}>
                  {kyc.status === 'verified' ? <Check size={14} /> : <X size={14} />}
                  Проверка личности: {KYC_LABEL[kyc.status]} (нужна от {money(rules.kycThreshold)})
                </li>
              )}
            </ul>

            {withdrawTotal < rules.minValue ? (
              <div className="withdrawAlternative">
                <p>
                  До минимума вывода не хватает {money(Math.max(0, rules.minValue - withdrawTotal))} капель.
                  {withdrawBundle
                    ? ' Добавьте к набору ещё предметы или продайте выбранные на баланс:'
                    : ' Этот предмет нельзя вывести, но можно продать на баланс:'}
                  {' '}
                  <b>{money(withdrawSaleValue)}</b> капель останутся на балансе и помогут добрать минимум.
                </p>
                <button
                  className="btn btnBlock"
                  onClick={() => void sellFromWithdraw()}
                  disabled={sellFromWithdrawBusy}
                >
                  {sellFromWithdrawBusy
                    ? 'Продаём…'
                    : `Продать ${withdrawBundle ? 'выбранное' : 'предмет'} за ${money(withdrawSaleValue)} капель`}
                </button>
              </div>
            ) : noTradeUrl ? (
              <div className="withdrawTradeForm">
                <label className="field">
                  <span>Вставьте Trade-ссылку</span>
                  <input
                    type="url"
                    value={withdrawTradeUrl}
                    onChange={(event) => setWithdrawTradeUrl(event.target.value)}
                    placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…"
                    spellCheck={false}
                  />
                </label>
                <button
                  className="btn btnPrimary btnBlock"
                  onClick={() => void saveTrade(withdrawTradeUrl)}
                  disabled={tradeBusy}
                >
                  {tradeBusy ? 'Сохраняем…' : 'Сохранить ссылку'}
                </button>
              </div>
            ) : (
              <button
                className="btn btnGreen btnBlock"
                onClick={() => void confirmWithdraw()}
                disabled={
                  withdrawBusy ||
                  withdrawTotal < rules.minValue ||
                  activeRequests.length >= rules.maxActive ||
                  (kycBlocked && withdrawTotal >= rules.kycThreshold)
                }
              >
                {withdrawBusy
                  ? 'Создаём заявку…'
                  : withdrawBundle
                    ? `Отправить ${withdrawItemsSelected.length} предмета на вывод`
                    : 'Отправить заявку на вывод'}
              </button>
            )}

            <p className="modalNote">
              Скины придут с Trade Protection Valve на 7 дней: пользоваться можно сразу, обменивать — после. Минимум и
              лимиты заданы в окружении сервера, поэтому правила одинаковы для всех.
            </p>
          </div>
        </div>
      )}

    </div>
  );
}
