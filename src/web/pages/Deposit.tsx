import { useCallback, useEffect, useRef, useState } from 'react';
import { CreditCard, Landmark, Loader2, Lock, RefreshCw, Wallet } from 'lucide-react';
import type { DepositStage, Invoice, SkinDeposit, SteamAsset } from '../../shared/types.ts';
import type { DepositTimeline } from '../../shared/deposit-status.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { rubToCrypto } from '../../shared/crypto.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { Coins } from '../components/Coins.tsx';
import { FTD_COPY } from '../../shared/experiments.ts';
import { computeTieredDepositBonus } from '../../shared/promos.ts';

const METHODS = [
  { id: 'sbp', name: 'СБП', note: 'по QR или номеру телефона', fee: '0%', icon: <Landmark size={17} /> },
  { id: 'card', name: 'Карта РФ', note: 'Мир, Visa, Mastercard', fee: '0%', icon: <CreditCard size={17} /> },
  { id: 'crypto', name: 'Крипта', note: 'USDT TRC-20 через Crypto Pay', fee: 'сеть', icon: <Wallet size={17} /> },
];

const PRESETS = [500, 1000, 2500, 5000, 10000];

const INVOICE_STATUS: Record<Invoice['status'], string> = {
  pending: 'ждёт оплаты',
  paid: 'оплачен',
  cancelled: 'отменён',
};

const DEPOSIT_STATUS: Record<SkinDeposit['status'], string> = {
  pending: 'проверяем',
  accepted: 'принят',
  rejected: 'отклонён',
};

type Tab = 'balance' | 'skins';
type PaymentProvider = 'yookassa' | 'cryptopay';
type ProviderInfo = { id: PaymentProvider; configured: boolean; label: string; asset?: string; rubPerUnit?: number };
type PricedAsset = SteamAsset & {
  price: number;
  matched: boolean;
  fairLiquidMedianRub?: number;
  rawSteamPriceRub?: number;
  manipulated?: boolean;
  shieldReason?: string | null;
};
type DepositView = SkinDeposit & { timeline: DepositTimeline };

function statusClass(status: string) {
  return status === 'paid' || status === 'accepted' ? 'ok' : status === 'cancelled' || status === 'rejected' ? 'bad' : 'wait';
}

export function Deposit() {
  const { user, toast, setAuthOpen, refresh, devLoginAvailable } = useApp();
  const [tab, setTab] = useState<Tab>('balance');
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [activeInvoice, setActiveInvoice] = useState<Invoice | null>(null);
  const [payConfigured, setPayConfigured] = useState<boolean | null>(null);
  const [depositBonus, setDepositBonus] = useState<{ percent: number; max: number } | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [provider, setProvider] = useState<PaymentProvider>('yookassa');
  const [selectedMethod, setSelectedMethod] = useState<'sbp' | 'card' | 'crypto'>('sbp');
  const [ftdVariant, setFtdVariant] = useState<string>('control');
  const [reactivation, setReactivation] = useState<{
    active: boolean;
    bonusPct: number;
    maxBonusRub: number;
    promoCode: string;
  } | null>(null);

  useEffect(() => {
    if (!user) {
      setReactivation(null);
      return;
    }
    void api
      .get<{ active: boolean; bonusPct: number; maxBonusRub: number; promoCode: string }>('/api/me/reactivation-offer')
      .then((res) => setReactivation(res))
      .catch(() => undefined);
  }, [user?.id, user?.balance]);

  const [assets, setAssets] = useState<PricedAsset[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [deposits, setDeposits] = useState<DepositView[]>([]);
  const [skinLoading, setSkinLoading] = useState(false);
  const [skinError, setSkinError] = useState<string | null>(null);
  const polling = useRef<number | null>(null);
  const sourceRef = useRef('direct');

  /** Канал нужен воронке, но он не влияет на баланс или шансы. */
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get('utm_source') || params.get('ref');
      if (fromUrl) localStorage.setItem('bubs_deposit_source', fromUrl);
      sourceRef.current = fromUrl || localStorage.getItem('bubs_deposit_source') || 'direct';
    } catch {
      sourceRef.current = 'direct';
    }
  }, []);

  const track = useCallback(
    (stage: DepositStage, payload: { amount?: number; items?: number } = {}) => {
      if (!user) return;
      void api
        .post('/api/me/deposit-intent', { stage, source: sourceRef.current, ...payload })
        .catch(() => {
          /* аналитика не должна мешать оплате */
        });
    },
    [user],
  );

  useEffect(() => {
    if (user) track('page_view');
    // Один просмотр на вход: повторный mount не должен раздувать воронку.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const loadInvoices = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.get<{ invoices: Invoice[] }>('/api/wallet/invoices');
      setInvoices(data.invoices);
    } catch {
      /* гость */
    }
  }, [user]);

  const loadDeposits = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.get<{ deposits: DepositView[] }>('/api/deposits');
      setDeposits(data.deposits);
    } catch {
      /* гость */
    }
  }, [user]);

  useEffect(() => {
    void api
      .get<{ payments: { configured: boolean; providers?: ProviderInfo[] }; depositBonus?: { percent: number; max: number } }>(
        '/api/stats',
      )
      .then((data) => {
        const list = data.payments.providers ?? [];
        setProviders(list);
        setPayConfigured(data.payments.configured);
        setDepositBonus(data.depositBonus ?? null);
        const firstReady = list.find((entry) => entry.id === 'yookassa' && entry.configured) ?? list.find((entry) => entry.configured);
        if (firstReady) setProvider(firstReady.id);
      })
      .catch(() => setPayConfigured(false));
  }, []);

  const yookassaReady = providers.find((entry) => entry.id === 'yookassa')?.configured ?? payConfigured === true;
  const cryptoProvider = providers.find((entry) => entry.id === 'cryptopay');
  const cryptoReady = Boolean(cryptoProvider?.configured);
  const cryptoRate = cryptoProvider?.rubPerUnit ?? 0;

  useEffect(() => {
    void loadInvoices();
    void loadDeposits();
  }, [loadInvoices, loadDeposits]);

  useEffect(() => {
    if (!user) return;
    void api
      .get<{ ftd?: { variant?: string } }>('/api/me/experiments')
      .then((data) => setFtdVariant(data.ftd?.variant ?? 'control'))
      .catch(() => setFtdVariant('control'));
  }, [user]);

  /* Возврат с оплаты: ?invoice=<id> — опрашиваем статус, пока провайдер не подтвердит. */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invoiceId = params.get('invoice');
    const preset = Number(params.get('amount'));
    if (preset) setAmount(Math.min(50_000, Math.max(100, Math.round(preset))));
    if (!invoiceId) return;

    let cancelled = false;
    const check = async () => {
      try {
        const data = await api.get<{ invoice: Invoice; balance: number }>(`/api/wallet/invoices/${invoiceId}`);
        if (cancelled) return;
        setActiveInvoice(data.invoice);
        if (data.invoice.status === 'paid') {
          toast(`Баланс пополнен на ${money(data.invoice.amount)} ₽`, 'ok');
          void refresh();
          void loadInvoices();
          if (polling.current) window.clearInterval(polling.current);
        } else if (data.invoice.status === 'cancelled') {
          toast('Платёж отменён провайдером', 'error');
          if (polling.current) window.clearInterval(polling.current);
        }
      } catch {
        /* сеть */
      }
    };
    void check();
    polling.current = window.setInterval(check, 3000);
    const stopAt = window.setTimeout(() => {
      if (polling.current) window.clearInterval(polling.current);
    }, 120_000);

    const clean = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${clean ? `?${clean}` : ''}`);
    return () => {
      cancelled = true;
      if (polling.current) window.clearInterval(polling.current);
      window.clearTimeout(stopAt);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (amount < 100) {
      toast('Минимум 100 рублей', 'error');
      return;
    }
    setBusy(true);
    try {
      if (payConfigured === false && devLoginAvailable) {
        const demo = await api.post<{ amount: number; bonus: number; balance: number }>('/api/wallet/demo-topup', {
          amount,
        });
        await refresh();
        toast(
          demo.bonus > 0
            ? `Зачислено ${money(demo.amount)} ₽ + бонус ${money(demo.bonus)} ₽`
            : `Зачислено ${money(demo.amount)} ₽ на баланс`,
          'ok',
        );
        return;
      }
      const data = await api.post<{ invoice: Invoice; payUrl: string | null }>('/api/wallet/invoices', { amount, provider });
      setActiveInvoice(data.invoice);
      void loadInvoices();
      if (data.payUrl) {
        window.location.href = data.payUrl;
        return;
      }
      toast('Счёт создан, ссылка на оплату обновляется', 'error');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось создать счёт', 'error');
    } finally {
      setBusy(false);
    }
  };

  const applyPromo = async (overrideCode?: string) => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    const clean = (overrideCode ?? promoCode).trim().toUpperCase();
    if (!clean) return;
    setPromoBusy(true);
    try {
      const res = await api.post<{
        kind?: 'balance' | 'deposit_percent';
        amount: number;
        percent?: number;
        freeDrumSpin?: boolean;
        code: string;
      }>('/api/bonus/promo', { code: clean });
      setPromoCode('');
      await refresh();
      if (res.kind === 'deposit_percent') {
        toast(
          `Промокод ${res.code} активирован: +${res.percent}% к пополнению${res.freeDrumSpin ? ' + бесплатный спин Барабана!' : '!'}`,
          'ok',
        );
      } else {
        toast(`Промокод активирован: +${money(res.amount)} ₽`, 'ok');
      }
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Промокод не подошёл', 'error');
    } finally {
      setPromoBusy(false);
    }
  };

  const reloadAssets = async () => {
    setSkinLoading(true);
    setSkinError(null);
    try {
      const data = await api.get<{ assets: PricedAsset[] }>('/api/steam/inventory');
      setAssets(data.assets);
      setSelected([]);
      track('inventory_loaded', { items: data.assets.length });
    } catch (error) {
      setSkinError(error instanceof ApiError ? error.message : 'Steam не ответил');
    } finally {
      setSkinLoading(false);
    }
  };

  const createDeposit = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (selected.length === 0) {
      toast('Выберите хотя бы один предмет', 'error');
      return;
    }
    setBusy(true);
    try {
      const data = await api.post<{ deposit: SkinDeposit }>('/api/deposits', {
        assetIds: selected,
        source: sourceRef.current,
      });
      toast(`Заявка на ${data.deposit.items.length} предметов создана`, 'ok');
      setSelected([]);
      void loadDeposits();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось создать заявку', 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectedAssets = assets.filter((asset) => selected.includes(asset.assetId));
  const selectedValue = selectedAssets.reduce((sum, asset) => sum + asset.price, 0);

  return (
    <div className="container page depositPage">
      <div className="upgradeHead">
        <div>
          <span className="eyebrow">Касса BUBS DROP</span>
          <h1>Пополнение баланса</h1>
          <p>
            Мгновенное зачисление через СБП, банковские карты МИР/РФ, USDT TRC-20 или прямым обменом скинов CS2 из Steam.
          </p>
        </div>
        <Link className="btn btnSm" to="/legal">
          Правила сервиса
        </Link>
      </div>

      {reactivation?.active && (
        <div
          className="noticeBar"
          style={{
            borderColor: 'rgba(200, 255, 46, 0.4)',
            background: 'rgba(200, 255, 46, 0.06)',
            marginBottom: 14,
          }}
        >
          <span>
            <b>Второе дыхание +{reactivation.bonusPct}%:</b> персональный буст к пополнению до +{money(reactivation.maxBonusRub)} ₽
            при балансе ниже 50 ₽.
          </span>
          <button
            type="button"
            className="btn btnGreen btnSm"
            onClick={() => {
              setPromoCode(reactivation.promoCode);
              toast(`Промокод ${reactivation.promoCode} подставлен`, 'ok');
            }}
          >
            Применить {reactivation.promoCode}
          </button>
        </div>
      )}

      <div className="depositTabs" role="tablist" aria-label="Способ пополнения">
        <button
          role="tab"
          aria-selected={tab === 'balance'}
          className={tab === 'balance' ? 'isOn' : ''}
          onClick={() => {
            setTab('balance');
            track('method_selected', { amount });
          }}
        >
          Деньги
        </button>
        <button
          role="tab"
          aria-selected={tab === 'skins'}
          className={tab === 'skins' ? 'isOn' : ''}
          onClick={() => {
            setTab('skins');
            track('method_selected');
          }}
        >
          Скины из Steam
        </button>
      </div>

      {tab === 'balance' ? (
        <>
          {activeInvoice && activeInvoice.status === 'pending' && (
            <div className="invoiceBar" role="status">
              <span className="invoiceSpinner" aria-hidden="true" />
              <span>
                Счёт на {money(activeInvoice.amount)} ₽ ждёт подтверждения. Средства зачислятся на баланс автоматически сразу после оплаты.
              </span>
              {activeInvoice.confirmationUrl && (
                <a className="btn btnSm" href={activeInvoice.confirmationUrl}>
                  Открыть кассу
                </a>
              )}
            </div>
          )}

          <div className="depositLayout">
            <section className="panel depositForm">
              <div className="depositFormHead">
                <div>
                  <span className="eyebrow">Сумма</span>
                  <h2>Сколько зачислить</h2>
                </div>
                {user && (
                  <span className="depositBalance">
                    сейчас <Coins value={user.balance} size={12} />
                  </span>
                )}
              </div>

              <label className="field">
                <span>Сумма, ₽</span>
                <input
                  type="number"
                  min={100}
                  max={50000}
                  step={100}
                  value={amount}
                  onChange={(event) => setAmount(Math.min(50000, Math.max(0, Number(event.target.value))))}
                />
              </label>

              <div className="amountRow">
                {PRESETS.map((value) => (
                  <button
                    key={value}
                    aria-pressed={amount === value}
                    onClick={() => {
                      setAmount(value);
                      track('amount_selected', { amount: value });
                    }}
                  >
                    {money(value)} ₽
                  </button>
                ))}
              </div>

              {(() => {
                const validCoupon =
                  user?.activeDepositCoupon && new Date(user.activeDepositCoupon.expiresAt).getTime() > Date.now()
                    ? user.activeDepositCoupon
                    : null;
                const tiered = validCoupon
                  ? computeTieredDepositBonus(amount, validCoupon.percent, depositBonus?.max ?? 2500)
                  : null;
                return (
                  <>
                    <div className="convertLine">
                      <span>К оплате: {money(amount)} ₽</span>
                      <span aria-hidden="true">→</span>
                      <b>На баланс: {money(amount + (tiered ? tiered.bonusRub : 0))} ₽</b>
                    </div>

                    {tiered && (
                      <div className="depositBonus">
                        <b>
                          Активен ступенчатый буст +{tiered.effectivePercent}% (+{money(tiered.bonusRub)} ₽
                          {tiered.grantsFreeDrumSpin ? ' + спин Барабана' : ''})
                        </b>
                        <span>
                          {tiered.nextTierThresholdRub
                            ? `Поднимите сумму до ${money(tiered.nextTierThresholdRub)} ₽ — бонус автоматически вырастет до +${Math.min(25, tiered.basePercent + tiered.nextTierExtraPercent)}%${tiered.nextTierThresholdRub >= 3000 ? ' + бесплатный спин Барабана' : ''}.`
                            : 'Максимальная ступень хайролл-буста активна — бонус и спин Барабана начисляются мгновенно.'}
                        </span>
                      </div>
                    )}
                  </>
                );
              })()}

              {depositBonus && depositBonus.percent > 0 && (!user || user.depositedTotal === 0) && (
                <div className={`depositBonus ftd-${ftdVariant}`}>
                  <b>
                    +{depositBonus.percent}% {FTD_COPY[ftdVariant]?.title ?? FTD_COPY.control.title}
                  </b>
                  <span>
                    {(FTD_COPY[ftdVariant] ?? FTD_COPY.control).note(
                      money(Math.min(depositBonus.max, Math.round((amount * depositBonus.percent) / 100))),
                    )}
                  </span>
                </div>
              )}

              <div className="depositPromoInline">
                <input
                  type="text"
                  placeholder="Промокод (ARENA15 / START20 / VIP25)"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  maxLength={24}
                  onKeyDown={(e) => e.key === 'Enter' && void applyPromo()}
                />
                <button
                  type="button"
                  className="btn btnSm"
                  disabled={promoBusy || !promoCode.trim()}
                  onClick={() => void applyPromo()}
                >
                  {promoBusy ? 'Проверяем…' : 'Применить'}
                </button>
              </div>
              <div className="promoQuickChips">
                {[
                  { code: 'ARENA15', label: '+15% + Барабан' },
                  { code: 'START20', label: '+20% к пополнению' },
                  { code: 'VIP25', label: '+25% от 2500 ₽' },
                ]
                  .filter((p) => !(user?.promos ?? []).includes(p.code))
                  .map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      className="promoQuickChip"
                      disabled={promoBusy}
                      onClick={() => void applyPromo(p.code)}
                    >
                      <b>{p.code}</b> {p.label}
                    </button>
                  ))}
              </div>

              {payConfigured && yookassaReady && cryptoReady && (
                <div className="payChoice" role="group" aria-label="Чем платить">
                  <button
                    type="button"
                    className={provider === 'yookassa' ? 'isOn' : ''}
                    aria-pressed={provider === 'yookassa'}
                    disabled={!yookassaReady}
                    onClick={() => setProvider('yookassa')}
                  >
                    <CreditCard size={14} /> Карта / СБП
                  </button>
                  <button
                    type="button"
                    className={provider === 'cryptopay' ? 'isOn' : ''}
                    aria-pressed={provider === 'cryptopay'}
                    disabled={!cryptoReady}
                    onClick={() => setProvider('cryptopay')}
                  >
                    <Wallet size={14} /> USDT TRC-20
                  </button>
                </div>
              )}

              {provider === 'cryptopay' && cryptoReady && cryptoRate > 0 && (
                <p className="payRate">
                  {money(amount)} ₽ ≈ {rubToCrypto(amount, cryptoRate).toFixed(2)} {cryptoProvider?.asset ?? 'USDT'} · курс{' '}
                  {money(cryptoRate)} ₽ за 1 {cryptoProvider?.asset ?? 'USDT'}
                </p>
              )}

              <button
                className="btn btnGreen btnBlock depositCta"
                onClick={() => void submit()}
                disabled={
                  busy ||
                  amount < 100 ||
                  (payConfigured === false
                    ? !devLoginAvailable
                    : provider === 'cryptopay'
                      ? !cryptoReady
                      : !yookassaReady)
                }
              >
                {busy ? 'Зачисляем…' : `Пополнить баланс на ${money(amount)} ₽`}
              </button>

              {payConfigured === false && !devLoginAvailable && (
                <p className="depositWarn">
                  Платёжный шлюз переключается на резервный канал — временно используйте пополнение скинами CS2 из Steam.
                </p>
              )}

              <p className="depositFine">
                <Lock size={13} aria-hidden="true" />
                Защищённый платёжный шлюз · мгновенное зачисление средств и промо-бонусов без скрытых комиссий.
              </p>
            </section>

            <aside className="depositSide">
              <section className="panel">
                <h2>Способ оплаты</h2>
                <p className="depositSideNote">
                  Выберите удобный платёжный канал — зачисление счёта и активация промокода происходят автоматически.
                </p>
                <ul className="payMethods">
                  {METHODS.map((method) => {
                    const isSelected = selectedMethod === method.id;
                    return (
                      <li
                        className={`payMethod${isSelected ? ' isSelectedMethod' : ''}`}
                        key={method.id}
                        style={{
                          cursor: 'pointer',
                          borderColor: isSelected ? 'rgba(200, 255, 46, 0.48)' : undefined,
                          background: isSelected ? 'rgba(200, 255, 46, 0.06)' : undefined,
                        }}
                        onClick={() => {
                          const next = method.id as 'sbp' | 'card' | 'crypto';
                          setSelectedMethod(next);
                          setProvider(next === 'crypto' ? 'cryptopay' : 'yookassa');
                          track('method_selected', { amount });
                        }}
                      >
                        <span className="payIcon" aria-hidden="true">
                          {method.icon}
                        </span>
                        <span className="payBody">
                          <b>{method.name}</b>
                          <em>{method.note}</em>
                        </span>
                        <span className="payFee">{method.fee}</span>
                        <span className="paySoon payLive">
                          {isSelected ? 'Выбрано' : '0% · Авто'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section className="panel">
                <h2>Условия зачисления</h2>
                <dl className="depositFacts">
                  <div>
                    <dt>Минимальная сумма</dt>
                    <dd>100 ₽</dd>
                  </div>
                  <div>
                    <dt>За одну операцию</dt>
                    <dd>до 50 000 ₽</dd>
                  </div>
                  <div>
                    <dt>Зачисление</dt>
                    <dd>мгновенно 24/7</dd>
                  </div>
                  <div>
                    <dt>Вывод призов</dt>
                    <dd>скины CS2 в Steam</dd>
                  </div>
                </dl>
              </section>
            </aside>
          </div>

          {user && invoices.length > 0 && (
            <section className="section">
              <div className="sectionHead">
                <div>
                  <span className="eyebrow">Счета</span>
                  <h2 className="sectionTitle">История платежей</h2>
                </div>
                <button className="btn btnSm" onClick={() => void loadInvoices()}>
                  <RefreshCw size={13} /> Обновить
                </button>
              </div>
              <ul className="invoiceList">
                {invoices.map((invoice) => (
                  <li className="invoiceRow" key={invoice.id}>
                    <code>{invoice.id.slice(0, 8)}</code>
                    <span>{new Date(invoice.createdAt).toLocaleString('ru-RU')}</span>
                    <span className={`statusPill ${statusClass(invoice.status)}`}>{INVOICE_STATUS[invoice.status]}</span>
                    <b>
                      <Coins value={invoice.amount} size={11} />
                    </b>
                    {invoice.status === 'pending' && invoice.confirmationUrl && (
                      <a className="btn btnSm" href={invoice.confirmationUrl}>
                        Оплатить
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <>
          <section className="panel skinPanel">
            <div className="skinHead">
              <div>
                <span className="eyebrow">Steam-инвентарь CS2 · P2P-оценка</span>
                <h2>Пополнение скинами из Steam</h2>
                <p className="skinNote">
                  Принимаем передаваемые предметы CS2 по объёмно-взвешенной медиане ликвидных маркетов с автоматической
                  защитой от искусственных ценовых скачков. Зачисление на баланс — сразу после подтверждения трейда.
                </p>
              </div>
              {user ? (
                <button className="btn btnSm" onClick={() => void reloadAssets()} disabled={skinLoading}>
                  {skinLoading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} Загрузить инвентарь
                </button>
              ) : null}
            </div>

            {!user ? (
              <div className="empty small">
                <p>Войдите в профиль, чтобы загрузить доступные скины CS2 для пополнения.</p>
                <button className="btn btnSm" onClick={() => setAuthOpen(true)}>
                  Войти
                </button>
              </div>
            ) : !user.steamId && !devLoginAvailable ? (
              <div className="empty small">
                <p>Авторизуйтесь через Steam, чтобы загрузить предметы CS2.</p>
                <a className="btn btnSm" href="/auth/steam">
                  Войти через Steam
                </a>
              </div>
            ) : assets.length === 0 ? (
              <div className="empty small">
                <p>
                  Нажмите «Загрузить инвентарь» для сканирования доступных к обмену скинов CS2 и мгновенного расчёта суммы зачисления.
                </p>
                {skinError && <p className="depositWarn">{skinError}</p>}
              </div>
            ) : (
              <>
                <div className="skinGrid">
                  {assets.map((asset) => {
                    const active = selected.includes(asset.assetId);
                    const disabled = !asset.matched || asset.price <= 0;
                    return (
                      <button
                        key={asset.assetId}
                        className={`skinCard${active ? ' isOn' : ''}${disabled ? ' isDisabled' : ''}`}
                        onClick={() => {
                          if (!active && selected.length === 0) {
                            track('items_selected', { amount: asset.price, items: 1 });
                          }
                          setSelected((current) =>
                            current.includes(asset.assetId)
                              ? current.filter((id) => id !== asset.assetId)
                              : [...current, asset.assetId],
                          );
                        }}
                        disabled={disabled}
                        aria-pressed={active}
                        title={asset.shieldReason || (disabled ? 'Нет в каталоге' : asset.marketHashName)}
                      >
                        <img src={asset.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                        <span>{asset.marketHashName}</span>
                        {asset.manipulated && (
                          <small style={{ fontSize: 10, color: 'var(--gold)' }}>Анти-памп медиана</small>
                        )}
                        {disabled ? <em>вне приёма</em> : <Coins value={asset.price} size={10} />}
                      </button>
                    );
                  })}
                </div>
                <div className="skinFoot">
                  <span>
                    выбрано <b>{selected.length}</b> · <Coins value={selectedValue} size={11} />
                    {selectedValue > 0 && selectedValue < 10 && <em className="depositMinHint"> минимум 10 ₽</em>}
                  </span>
                  <button className="btn btnGreen" onClick={() => void createDeposit()} disabled={busy || selected.length === 0}>
                    Отправить заявку
                  </button>
                </div>
              </>
            )}
          </section>

          {user && deposits.length > 0 && (
            <section className="section">
              <div className="sectionHead">
                <div>
                  <span className="eyebrow">Заявки</span>
                  <h2 className="sectionTitle">Депозиты</h2>
                </div>
                <button className="btn btnSm" onClick={() => void loadDeposits()}>
                  <RefreshCw size={13} /> Обновить
                </button>
              </div>
              <ul className="depositUserList">
                {deposits.map((deposit) => (
                  <li className={`depositUserRow status-${deposit.status}`} key={deposit.id}>
                    <div className="depositUserHead">
                      <code>{deposit.id.slice(0, 8)}</code>
                      <span>{new Date(deposit.createdAt).toLocaleString('ru-RU')}</span>
                      <span>{deposit.items.length} шт.</span>
                      <span className={`statusPill ${statusClass(deposit.status)}`}>{DEPOSIT_STATUS[deposit.status]}</span>
                      <b>
                        <Coins value={deposit.totalValue} size={11} />
                      </b>
                    </div>
                    <ol className="depositSteps" aria-label="Этапы заявки">
                      {deposit.timeline.steps.map((step) => (
                        <li key={step.key} className={`depositStep is-${step.state}`}>
                          <span className="depositStepDot" aria-hidden="true" />
                          <div>
                            <b>{step.label}</b>
                            <p>{step.detail}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                    <p className={`depositEta${deposit.timeline.stale ? ' isWarn' : ''}`}>
                      {deposit.timeline.etaLabel} · {deposit.timeline.etaDetail}
                      {deposit.timeline.stale && (
                        <>
                          {' '}
                          <Link to="/support">Написать в поддержку</Link>
                        </>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="historyHint">
                Предметы попадают в инвентарь только после подтверждения обмена. До этого они остаются в Steam.
                Мы не просим пароль Steam и не просим переводить предметы «на доверии» вне обмена.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
