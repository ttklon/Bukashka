import { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Check, Search, Sparkles } from 'lucide-react';
import type { InventoryItem, Item } from '../../shared/types.ts';
import { CHANGER_MAX_ITEMS, quoteSkinExchange } from '../../shared/skin-changer.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_RU, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { Coins, DropGlyph } from '../components/Coins.tsx';
import { WearFloatBar } from '../components/WearFloatBar.tsx';

export function Changer() {
  const { user, setAuthOpen, setDepositOpen, refresh, toast } = useApp();
  const economy = useEconomy();
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [fitBudgetOnly, setFitBudgetOnly] = useState(false);
  const [targets, setTargets] = useState<Item[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [target, setTarget] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [swapped, setSwapped] = useState<{ item: InventoryItem; cashTopUp: number; cashChange: number } | null>(null);

  const inventory = useMemo(
    () => [...(user?.inventory ?? [])].sort((a, b) => b.item.price - a.item.price),
    [user?.inventory],
  );

  useEffect(() => {
    const valid = new Set(inventory.map((entry) => entry.uid));
    setSelectedUids((prev) => prev.filter((uid) => valid.has(uid)));
  }, [inventory]);

  const selectedEntries = useMemo(
    () => inventory.filter((entry) => selectedUids.includes(entry.uid)),
    [inventory, selectedUids],
  );

  const changerEdge = (economy as { changerEdge?: number }).changerEdge ?? 0.08;
  const grossSelected = selectedEntries.reduce((sum, entry) => sum + entry.item.price, 0);
  const exchangeCredit = Math.floor(grossSelected * (1 - changerEdge));
  const maxAffordableWithBalance = exchangeCredit + Math.max(0, Math.round(user?.balance ?? 0));

  useEffect(() => {
    let alive = true;
    setLoadingTargets(true);
    const params = new URLSearchParams();
    params.set('limit', '48');
    if (query.trim()) params.set('q', query.trim());
    if (fitBudgetOnly && maxAffordableWithBalance > 0) {
      params.set('max', String(maxAffordableWithBalance));
      if (exchangeCredit >= 20) params.set('min', String(Math.max(10, Math.ceil(exchangeCredit * 0.5))));
    } else if (exchangeCredit >= 40) {
      params.set('min', String(Math.max(10, Math.ceil(exchangeCredit * 0.5))));
    }
    const timer = window.setTimeout(() => {
      void api
        .get<{ items: Item[] }>(`/api/items?${params.toString()}`)
        .then((data) => {
          if (!alive) return;
          setTargets(data.items);
          if (!target && data.items.length > 0) setTarget(data.items[0]!);
        })
        .catch(() => undefined)
        .finally(() => alive && setLoadingTargets(false));
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, fitBudgetOnly, exchangeCredit, maxAffordableWithBalance]);

  const quote = useMemo(() => {
    if (!target) return null;
    return quoteSkinExchange({
      sourcePrices: selectedEntries.map((e) => e.item.price),
      targetPrice: target.price,
      userBalance: user?.balance ?? 0,
      changerEdge,
      sellbackRate: economy.sellbackRate,
    });
  }, [target, selectedEntries, user?.balance, changerEdge, economy.sellbackRate]);

  const toggleUid = (uid: string) => {
    setSwapped(null);
    setSelectedUids((current) => {
      if (current.includes(uid)) return current.filter((id) => id !== uid);
      if (current.length >= CHANGER_MAX_ITEMS) {
        toast(`Максимум ${CHANGER_MAX_ITEMS} предметов за один обмен`, 'error');
        return current;
      }
      return [...current, uid];
    });
  };

  const selectCheapest = () => {
    const asc = [...inventory].sort((a, b) => a.item.price - b.item.price).slice(0, Math.min(6, CHANGER_MAX_ITEMS));
    setSelectedUids(asc.map((entry) => entry.uid));
    setSwapped(null);
  };

  useEffect(() => {
    const auto = new URLSearchParams(window.location.search).get('auto');
    if (auto !== 'knife' || inventory.length === 0 || selectedUids.length > 0) return;
    const bundle = [...inventory].sort((a, b) => b.item.price - a.item.price).slice(0, CHANGER_MAX_ITEMS);
    setSelectedUids(bundle.map((entry) => entry.uid));
    setFitBudgetOnly(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory.length]);

  const executeSwap = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (!target || selectedEntries.length === 0) return;
    setBusy(true);
    try {
      const res = await api.post<{
        item: InventoryItem;
        quote: { cashTopUp: number; cashChange: number };
        balance: number;
      }>('/api/inventory/exchange', {
        uids: selectedEntries.map((e) => e.uid),
        targetId: target.id,
      });
      setSwapped({
        item: res.item,
        cashTopUp: res.quote.cashTopUp,
        cashChange: res.quote.cashChange,
      });
      setSelectedUids([]);
      toast(`Получен скин ${shortName(res.item.item.name)}`, 'ok');
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'insufficient_funds') {
        setDepositOpen(true);
      }
      toast(error instanceof ApiError ? error.message : 'Обмен не выполнен', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container page changerPage">
      <div className="modeHeroBand">
        <img className="modeHeroBandArt" src="/art/modes/changer.jpg" alt="" loading="eager" decoding="async" />
        <div className="modeHeroBandBody">
          <div>
            <span className="eyebrow">Гарантированный обмен без рандома</span>
            <h1>Обменник скинов</h1>
            <p>
              Сложите до {CHANGER_MAX_ITEMS} дропов из инвентаря и заберите любой конкретный скин из каталога CS2.
              Обменная сила ваших предметов — {Math.round((1 - changerEdge) * 100)}%, недостающую разницу можно добрать с
              баланса.
            </p>
          </div>
          <div className="changerHeroBadges">
            <span>
              <b>{Math.round((1 - changerEdge) * 100)}%</b> зачёт скинами
            </span>
            <span>
              <b>100%</b> точный выбор предмета
            </span>
          </div>
        </div>
      </div>

      {swapped && (
        <section
          className="changerSuccessCard"
          style={{ ['--tier' as string]: RARITY_TINT[swapped.item.item.rarity] }}
          aria-live="polite"
        >
          <img src={swapped.item.item.image} alt={swapped.item.item.name} referrerPolicy="no-referrer" />
          <div className="changerSuccessBody">
            <span className="eyebrow">Сделка закрыта · в вашем инвентаре</span>
            <h2>{swapped.item.item.name}</h2>
            <WearFloatBar
              uid={swapped.item.uid}
              name={swapped.item.item.name}
              floatValue={swapped.item.item.float}
              compact
            />
            <p>
              Стоимость предмета: <b>{money(swapped.item.item.price)}</b> капель
              {swapped.cashTopUp > 0 ? ` · доплата с баланса ${money(swapped.cashTopUp)}` : ''}
              {swapped.cashChange > 0 ? ` · сдача +${money(swapped.cashChange)} на баланс` : ''}
            </p>
          </div>
          <div className="changerSuccessActions">
            <Link className="btn btnGreen btnSm" to="/inventory">
              Открыть склад
            </Link>
            <button className="btn btnSm" onClick={() => setSwapped(null)}>
              Новый обмен
            </button>
          </div>
        </section>
      )}

      <div className="changerWorkbench">
        {/* Левая колонка — ваши скины */}
        <section className="panel changerCol">
          <div className="changerColHead">
            <div>
              <span className="eyebrow">Шаг 1 · Отдаёте</span>
              <h2>Ваш инвентарь ({selectedEntries.length}/{CHANGER_MAX_ITEMS})</h2>
            </div>
            <div className="changerQuickBtns">
              {inventory.length > 0 && (
                <button type="button" className="btn btnSm" onClick={selectCheapest}>
                  Мелкие ×6
                </button>
              )}
              {selectedEntries.length > 0 && (
                <button type="button" className="btn btnSm" onClick={() => setSelectedUids([])}>
                  Сбросить
                </button>
              )}
            </div>
          </div>

          <div className="changerBudgetStrip">
            <div>
              <span>Выбрано скинов</span>
              <b>
                <DropGlyph size={12} /> {money(grossSelected)}
              </b>
            </div>
            <div>
              <span>Обменный кредит ({Math.round((1 - changerEdge) * 100)}%)</span>
              <b className="isPositive">
                <DropGlyph size={12} /> {money(exchangeCredit)}
              </b>
            </div>
            <div>
              <span>Доступно со счётом</span>
              <b>
                <DropGlyph size={12} /> {money(maxAffordableWithBalance)}
              </b>
            </div>
          </div>

          {!user ? (
            <div className="changerEmpty">
              <p>Войдите в аккаунт, чтобы обменивать дропы на нужные вам скины.</p>
              <button className="btn btnGreen btnSm" onClick={() => setAuthOpen(true)}>
                Войти
              </button>
            </div>
          ) : inventory.length === 0 ? (
            <div className="changerEmpty">
              <p>На складе пока нет предметов — откройте любой кейс и соберите сет мечты.</p>
              <Link className="btn btnPrimary btnSm" to="/">
                К кейсам
              </Link>
            </div>
          ) : (
            <div className="changerItemGrid">
              {inventory.map((entry) => {
                const picked = selectedUids.includes(entry.uid);
                return (
                  <button
                    type="button"
                    key={entry.uid}
                    className={`changerItemTile${picked ? ' isPicked' : ''}`}
                    style={{ ['--tier' as string]: RARITY_TINT[entry.item.rarity] }}
                    onClick={() => toggleUid(entry.uid)}
                    aria-pressed={picked}
                  >
                    {picked && (
                      <span className="changerPickedDot" aria-hidden="true">
                        <Check size={12} />
                      </span>
                    )}
                    <img src={entry.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span className="changerTileName">{shortName(entry.item.name)}</span>
                    <b className="changerTilePrice">
                      <DropGlyph size={10} /> {money(entry.item.price)}
                    </b>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Центральный расчёт сделки */}
        <aside className="panel changerSummaryCard">
          <span className="eyebrow">Сводка сделки</span>
          <div className="changerPreviewPair">
            <div className="changerSideBox">
              <span>Отдаёте</span>
              <b>{selectedEntries.length} шт.</b>
              <small>{money(grossSelected)} капель</small>
            </div>
            <ArrowRightLeft size={18} className="changerSwapArrow" aria-hidden="true" />
            <div className="changerSideBox isTarget">
              <span>Получаете</span>
              <b>{target ? shortName(target.name) : 'Выберите скин'}</b>
              <small>{target ? `${money(target.price)} капель` : 'справа в каталоге'}</small>
            </div>
          </div>

          {target && (
            <div className="changerTargetSpotlight" style={{ ['--tier' as string]: RARITY_TINT[target.rarity] }}>
              <img src={target.image} alt={target.name} referrerPolicy="no-referrer" />
              <div>
                <span>{RARITY_RU[target.rarity]}</span>
                <b>{target.name}</b>
                <Coins value={target.price} size={13} />
              </div>
            </div>
          )}

          {quote && selectedEntries.length > 0 && (
            <ul className="changerMathRows">
              <li>
                <span>Оценка ваших скинов</span>
                <b>{money(quote.grossIn)}</b>
              </li>
              <li>
                <span>Зачёт в обмен ({Math.round((1 - quote.feeRate) * 100)}%)</span>
                <b>{money(quote.exchangeCredit)}</b>
              </li>
              {quote.cashTopUp > 0 && (
                <li className="isWarn">
                  <span>Доплата с баланса</span>
                  <b>+{money(quote.cashTopUp)}</b>
                </li>
              )}
              {quote.cashChange > 0 && (
                <li className="isOk">
                  <span>Сдача на ваш баланс</span>
                  <b>+{money(quote.cashChange)}</b>
                </li>
              )}
            </ul>
          )}

          {quote && !quote.ok && selectedEntries.length > 0 && (
            <p className="changerReasonNote">
              {quote.reason === 'target_too_cheap'
                ? `Минимальная цена цели для выбранного набора — от ${money(Math.ceil(quote.exchangeCredit * 0.5))} капель.`
                : quote.reason === 'insufficient_balance'
                  ? `Не хватает ${money(quote.cashTopUp - (user?.balance ?? 0))} капель на счёте для доплаты.`
                  : 'Проверьте выбранные предметы.'}
            </p>
          )}

          <button
            type="button"
            className="btn btnGreen btnBlock"
            disabled={busy || !target || selectedEntries.length === 0 || (quote ? !quote.ok && quote.reason !== 'insufficient_balance' : true)}
            onClick={() => {
              if (quote?.reason === 'insufficient_balance') {
                setDepositOpen(true);
                return;
              }
              void executeSwap();
            }}
          >
            <Sparkles size={15} />
            {busy
              ? 'Обмениваем…'
              : quote?.reason === 'insufficient_balance'
                ? `Пополнить на ${money(quote.cashTopUp - (user?.balance ?? 0))}`
                : quote?.cashTopUp
                  ? `Обменять + доплатить ${money(quote.cashTopUp)}`
                  : 'Обменять мгновенно'}
          </button>
        </aside>

        {/* Правая колонка — витрина скинов CS2 */}
        <section className="panel changerCol">
          <div className="changerColHead">
            <div>
              <span className="eyebrow">Шаг 2 · Забираете</span>
              <h2>Каталог скинов CS2</h2>
            </div>
            <label className="changerFitToggle">
              <input
                type="checkbox"
                checked={fitBudgetOnly}
                onChange={(e) => setFitBudgetOnly(e.target.checked)}
              />
              <span>Под мой баланс</span>
            </label>
          </div>

          <label className="searchField changerSearch">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="AK-47, AWP, Karambit, Перчатки…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          {loadingTargets && targets.length === 0 ? (
            <p className="changerEmpty">Загружаем витрину скинов…</p>
          ) : targets.length === 0 ? (
            <div className="changerEmpty">
              <p>По этому фильтру скинов не найдено — снимите галочку бюджета или измените запрос.</p>
            </div>
          ) : (
            <div className="changerItemGrid">
              {targets.map((item) => {
                const active = target?.id === item.id;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`changerItemTile${active ? ' isPicked' : ''}`}
                    style={{ ['--tier' as string]: RARITY_TINT[item.rarity] }}
                    onClick={() => {
                      setTarget(item);
                      setSwapped(null);
                    }}
                    aria-pressed={active}
                  >
                    {active && (
                      <span className="changerPickedDot" aria-hidden="true">
                        <Check size={12} />
                      </span>
                    )}
                    <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span className="changerTileName">{shortName(item.name)}</span>
                    <b className="changerTilePrice">
                      <DropGlyph size={10} /> {money(item.price)}
                    </b>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
