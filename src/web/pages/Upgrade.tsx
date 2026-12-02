import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Plus, Search, X } from 'lucide-react';
import type { InventoryItem, Item, UpgradeResult } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, percent, RARITY_RU, RARITY_TINT, shortName, WEAR_RU } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { loseSound, tick, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { Coins, DropGlyph } from '../components/Coins.tsx';
import { ItemRoundBar } from '../components/RoundMoneyBar.tsx';
import { inspectSkinPattern } from '../../shared/cs2-pattern.ts';

const MIN_CHANCE = 0.01;
const MAX_CHANCE = 0.9;
const MULTIPLIERS = [1.5, 2, 5, 10];
const CHANCE_PRESETS = [0.75, 0.5, 0.3];

function tintForChance(chance: number) {
  if (chance >= 0.5) return 'var(--mint)';
  if (chance >= 0.2) return 'var(--gold)';
  return 'var(--pink)';
}

function ChanceDial({
  chance,
  live,
  direction,
  needleDeg,
}: {
  chance: number;
  live: boolean;
  direction: 'under' | 'over';
  needleDeg: number | null;
}) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const value = Math.min(1, Math.max(0, chance));
  const arcRotation = direction === 'over' ? -90 + (1 - value) * 360 : -90;
  return (
    <div className={`dial${live ? ' dialLive' : ''}`}>
      <svg viewBox="0 0 140 140" aria-hidden="true">
        <circle cx="70" cy="70" r={radius} className="dialTrack" />
        <circle
          cx="70"
          cy="70"
          r={radius}
          className="dialValue"
          style={{
            stroke: tintForChance(value),
            strokeDasharray: `${circumference * value} ${circumference}`,
            strokeDashoffset: 0,
            transform: `rotate(${arcRotation}deg)`,
            transformOrigin: '70px 70px',
          }}
        />
        {needleDeg !== null && (
          <g
            style={{
              transform: `rotate(${needleDeg}deg)`,
              transformOrigin: '70px 70px',
            }}
          >
            <line x1="70" y1="70" x2="70" y2="12" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="70" cy="14" r="4.2" fill="var(--gold)" stroke="#0e1118" strokeWidth="1.5" />
            <circle cx="70" cy="70" r="4" fill="#ffffff" />
          </g>
        )}
      </svg>
      <div className="dialCenter">
        <b style={{ color: tintForChance(value) }}>{percent(value)}</b>
        <span>{direction === 'over' ? 'сектор в конце' : 'шанс апгрейда'}</span>
      </div>
    </div>
  );
}

function TargetPicker({
  stakeValue,
  onPick,
  onClose,
}: {
  stakeValue: number;
  onPick: (item: Item) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(48);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (query.trim()) params.set('q', query.trim());
      if (stakeValue > 0) {
        params.set('min', String(Math.max(1, Math.round(stakeValue))));
        params.set('max', String(Math.round(stakeValue * 80)));
      }
      void api
        .get<{ items: Item[]; total: number }>(`/api/items?${params}`)
        .then((data) => {
          if (!alive) return;
          setItems(data.items);
          setTotal(data.total);
        })
        .catch(() => undefined)
        .finally(() => alive && setLoading(false));
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, limit, stakeValue]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Выбор желаемого предмета" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="pickerPanel">
        <div className="pickerHead">
          <div>
            <h2>Желаемый предмет</h2>
            <p>
              {stakeValue > 0
                ? `Показываем предметы от ${money(stakeValue)} до ${money(stakeValue * 80)} ₽`
                : 'Выберите предметы слева — список подстроится под их стоимость'}
            </p>
          </div>
          <button className="closeBtn" onClick={onClose} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <label className="searchField pickerSearch">
          <Search size={16} aria-hidden="true" />
          <span className="visually-hidden">Поиск предмета</span>
          <input
            type="search"
            placeholder="AK-47, AWP, Karambit…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoFocus
          />
        </label>

        <div className="pickerGrid">
          {loading
            ? Array.from({ length: 12 }).map((_, index) => <div className="skeletonRow" key={index} />)
            : items.map((item) => (
                <button
                  className="lootCard pickerCard"
                  key={item.id}
                  style={{ ['--tier' as string]: RARITY_TINT[item.rarity] }}
                  onClick={() => onPick(item)}
                >
                  <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  <span className="lootName">{shortName(item.name)}</span>
                  <Coins value={item.price} size={10} />
                </button>
              ))}
        </div>

        {!loading && items.length === 0 && (
          <p className="pickerEmpty">Ничего не нашлось. Попробуйте другое название.</p>
        )}

        {!loading && items.length < total && (
          <button className="btn btnSm pickerMore" onClick={() => setLimit((value) => value + 48)}>
            Показать ещё ({total - items.length})
          </button>
        )}
      </div>
    </div>
  );
}

export function Upgrade() {
  const { user, requireUser, refresh, toast, setAuthOpen, setDepositOpen } = useApp();
  const economy = useEconomy();
  const [stakeMode, setStakeMode] = useState<'items' | 'balance'>('items');
  const [cashStake, setCashStake] = useState(150);
  const [comboTopUp, setComboTopUp] = useState(0);
  const [direction, setDirection] = useState<'under' | 'over'>('under');
  const [needleDeg, setNeedleDeg] = useState<number | null>(0);
  const [stake, setStake] = useState<InventoryItem[]>([]);
  const [target, setTarget] = useState<Item | null>(null);

  useEffect(() => {
    if (user && user.inventory.length === 0 && user.balance >= 25 && stake.length === 0) {
      setStakeMode('balance');
      setCashStake(Math.min(250, Math.max(25, Math.floor(user.balance * 0.5))));
    }
  }, [user?.id]);

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('target');
    if (wanted) {
      void api
        .get<{ item: Item }>(`/api/items/${encodeURIComponent(wanted)}`)
        .then((data) => setTarget(data.item))
        .catch(() => undefined);
      return;
    }
    if (!target && user?.goalItem) {
      setTarget(user.goalItem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.goalItem?.id]);

  const pinGoal = async (item: Item | null) => {
    if (!user) return setAuthOpen(true);
    try {
      await api.post('/api/me/goal', { itemId: item ? item.id : null });
      toast(item ? `Цель закреплена: ${shortName(item.name)}` : 'Цель снята', 'ok');
      void refresh();
    } catch {
      toast('Не удалось сохранить цель', 'error');
    }
  };
  const [pickerOpen, setPickerOpen] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'rolling'>('idle');
  const [displayChance, setDisplayChance] = useState(0);
  const [result, setResult] = useState<UpgradeResult | null>(null);
  const [edge, setEdge] = useState(0.05);
  const [hotTargets, setHotTargets] = useState<Item[]>([]);
  const frameRef = useRef(0);

  useEffect(() => {
    void api
      .get<{ upgrade?: { edge: number } }>('/api/stats')
      .then((data) => {
        if (typeof data.upgrade?.edge === 'number') setEdge(data.upgrade.edge);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  const itemStakeValue = useMemo(() => stake.reduce((sum, entry) => sum + entry.item.price, 0), [stake]);
  const effectiveTopUp = stakeMode === 'items' && stake.length > 0 ? Math.max(0, Math.round(comboTopUp)) : 0;
  const stakeValue = stakeMode === 'balance' ? Math.max(0, Math.round(cashStake)) : itemStakeValue + effectiveTopUp;
  const fairChance = target && stakeValue > 0 ? stakeValue / target.price : 0;
  const rawChance = fairChance * (1 - edge);
  const chance = rawChance > 0 ? Math.min(MAX_CHANCE, Math.max(MIN_CHANCE, rawChance)) : 0;
  const targetTooPricey = rawChance > 0 && rawChance < MIN_CHANCE;

  useEffect(() => {
    setDisplayChance(chance);
  }, [chance]);

  useEffect(() => {
    const base = Math.max(80, stakeValue || 150);
    const params = new URLSearchParams({
      min: String(Math.round(base * 1.4)),
      max: String(Math.round(base * 12)),
      limit: '6',
    });
    let alive = true;
    void api
      .get<{ items: Item[] }>(`/api/items?${params}`)
      .then((res) => {
        if (alive) setHotTargets(res.items.slice(0, 6));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [stakeValue]);

  const toggleStake = (entry: InventoryItem) => {
    if (phase === 'rolling') return;
    setStakeMode('items');
    setStake((current) => {
      if (current.some((item) => item.uid === entry.uid)) {
        return current.filter((item) => item.uid !== entry.uid);
      }
      if (current.length >= 4) {
        toast('В апгрейде участвуют максимум 4 предмета', 'error');
        return current;
      }
      return [...current, entry];
    });
  };

  const pickMultiplier = async (multiplier: number) => {
    if (!stakeValue) {
      toast(stakeMode === 'balance' ? 'Укажите сумму с баланса' : 'Сначала выберите предметы', 'error');
      return;
    }
    try {
      const data = await api.get<{ item: Item }>(`/api/items/nearest?price=${Math.round(stakeValue * multiplier)}`);
      setTarget(data.item);
    } catch {
      toast('Не нашли подходящий предмет', 'error');
    }
  };

  const pickChancePreset = async (desiredChance: number) => {
    if (!stakeValue) {
      toast(stakeMode === 'balance' ? 'Укажите сумму с баланса' : 'Сначала выберите предметы', 'error');
      return;
    }
    const targetPrice = Math.max(20, Math.round((stakeValue * (1 - edge)) / desiredChance));
    try {
      const data = await api.get<{ item: Item }>(`/api/items/nearest?price=${targetPrice}`);
      setTarget(data.item);
    } catch {
      toast('Не нашли подходящий предмет', 'error');
    }
  };

  const animateNeedleTo = useCallback((finalUnit: number, onDone: () => void) => {
    if (document.documentElement.dataset.motion === 'reduced') {
      setNeedleDeg(finalUnit * 360);
      onDone();
      return;
    }
    const startDeg = 0;
    const endDeg = 1800 + finalUnit * 360;
    const duration = 2250;
    const start = performance.now();
    let lastTick = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3.1);
      setNeedleDeg(startDeg + (endDeg - startDeg) * eased);
      if (progress < 0.92 && now - lastTick > 85) {
        lastTick = now;
        tick(0.55);
      }
      if (progress < 1) frameRef.current = requestAnimationFrame(step);
      else onDone();
    };
    frameRef.current = requestAnimationFrame(step);
  }, []);

  const hasValidStake = stakeMode === 'balance' ? stakeValue >= 15 : stake.length > 0;

  const runUpgrade = async () => {
    if (!requireUser()) return;
    if (!target || !hasValidStake) {
      toast(stakeMode === 'balance' ? 'Выберите цель и ставку от 15 ₽' : 'Нужны предметы и цель', 'error');
      return;
    }
    if ((stakeMode === 'balance' && user && user.balance < stakeValue) || (effectiveTopUp > 0 && user && user.balance < effectiveTopUp)) {
      setDepositOpen(true);
      return;
    }
    if (phase === 'rolling') return;
    if (targetTooPricey) {
      toast('Шанс ниже 1%: цель слишком дорогая', 'error');
      return;
    }

    setPhase('rolling');
    setResult(null);
    const reduced = document.documentElement.dataset.motion === 'reduced';

    try {
      const body =
        stakeMode === 'balance'
          ? { stakeAmount: stakeValue, targetId: target.id, direction }
          : {
              stakeUids: stake.map((entry) => entry.uid),
              ...(effectiveTopUp >= 5 ? { stakeAmount: effectiveTopUp } : {}),
              targetId: target.id,
              direction,
            };
      const payload = await api.post<UpgradeResult>(
        '/api/upgrade',
        body,
        { 'Idempotency-Key': crypto.randomUUID() },
      );

      const finalUnit = typeof payload.rollUnit === 'number' ? payload.rollUnit : payload.won ? payload.chance * 0.5 : Math.min(0.99, payload.chance + 0.15);
      const finish = () => {
        setPhase('idle');
        setDisplayChance(payload.chance);
        setNeedleDeg(finalUnit * 360);
        setResult(payload);
        if (stakeMode === 'items') {
          setStake([]);
          setComboTopUp(0);
        }
        if (payload.won) winSound(payload.target.rarity);
        else loseSound();
        void refresh();
      };

      if (reduced) finish();
      else animateNeedleTo(finalUnit, finish);
    } catch (error) {
      setPhase('idle');
      const message = error instanceof ApiError ? error.message : 'Сервер не ответил';
      toast(message, 'error');
      if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      }
    }
  };

  const inv = user?.inventory ?? [];

  return (
    <div className="container page upgradePage">
      <div className="upgradeHead modeHeroBand">
        <img className="modeHeroArt" src="/art/modes/upgrade.jpg" alt="" loading="eager" decoding="async" />
        <div className="modeHeroCopy">
          <span className="eyebrow">Апгрейд скинов</span>
          <h1>Обмен на скин дороже</h1>
          <p>
            Соберите до четырёх предметов и выберите цель. Шанс и множитель видны в кольце, потолок —{' '}
            {Math.round(MAX_CHANCE * 100)}%.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          Проверить ролл
        </Link>
      </div>

      {!user && (
        <div className="noticeBar">
          <span>Для апгрейда нужен профиль — предметы берутся из инвентаря.</span>
          <button className="btn btnSm" onClick={() => setAuthOpen(true)}>
            Войти
          </button>
        </div>
      )}

      <div className="upgradeBoard">
        <section className="upgradeSide" aria-label="Ваша ставка">
          <header className="upgradeSideHead">
            <div className="upgradeModeSwitch" role="tablist" aria-label="Источник ставки">
              <button
                type="button"
                role="tab"
                aria-selected={stakeMode === 'items'}
                className={stakeMode === 'items' ? 'isActive' : ''}
                onClick={() => setStakeMode('items')}
              >
                Скинами ({stake.length}/4)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={stakeMode === 'balance'}
                className={stakeMode === 'balance' ? 'isActive' : ''}
                onClick={() => setStakeMode('balance')}
              >
                С баланса
              </button>
            </div>
          </header>

          {stakeMode === 'balance' ? (
            <div className="upgradeBalanceBox">
              <label className="upgradeBalInputRow">
                <span>Ставка, ₽</span>
                <input
                  type="number"
                  min={15}
                  max={100000}
                  step={10}
                  value={cashStake}
                  onChange={(e) => setCashStake(Math.max(15, Math.min(100000, Number(e.target.value) || 15)))}
                />
              </label>
              <input
                type="range"
                min={15}
                max={Math.max(1000, user?.balance ?? 2500)}
                value={Math.min(cashStake, Math.max(1000, user?.balance ?? 2500))}
                onChange={(e) => setCashStake(Number(e.target.value))}
                aria-label="Ползунок ставки с баланса"
              />
              <div className="upgradeBalPresets">
                {[50, 150, 500, 1500].map((preset) => (
                  <button key={preset} type="button" onClick={() => setCashStake(preset)}>
                    {preset}
                  </button>
                ))}
                {user && user.balance >= 15 && (
                  <button type="button" onClick={() => setCashStake(Math.min(100000, Math.floor(user.balance)))}>
                    MAX
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="stakeSlots">
                {[0, 1, 2, 3].map((index) => {
                  const entry = stake[index];
                  return entry ? (
                    <button
                      key={entry.uid}
                      className="stakeSlot filled"
                      style={{ ['--tier' as string]: RARITY_TINT[entry.item.rarity] }}
                      onClick={() => toggleStake(entry)}
                      aria-label={`Убрать ${entry.item.name}`}
                    >
                      <img loading="lazy" decoding="async" src={entry.item.image} alt="" referrerPolicy="no-referrer" />
                      <span>{shortName(entry.item.name)}</span>
                      <Coins value={entry.item.price} size={10} />
                      <i className="stakeRemove" aria-hidden="true">
                        <X size={11} />
                      </i>
                    </button>
                  ) : (
                    <div className="stakeSlot empty" key={`empty-${index}`} aria-hidden="true">
                      <Plus size={18} />
                    </div>
                  );
                })}
              </div>
              {stake.length > 0 && user && user.balance >= 10 && (
                <div className="upgradeBalanceBox" style={{ marginTop: 10 }}>
                  <label className="upgradeBalInputRow">
                    <span>Доплата с баланса (+шанс), ₽</span>
                    <input
                      type="number"
                      min={0}
                      max={Math.min(100000, Math.floor(user.balance))}
                      step={10}
                      value={comboTopUp}
                      onChange={(e) =>
                        setComboTopUp(
                          Math.max(0, Math.min(100000, Math.floor(user.balance), Number(e.target.value) || 0)),
                        )
                      }
                    />
                  </label>
                  <div className="upgradeBalPresets">
                    {[
                      { label: '0 ₽', val: 0 },
                      { label: '+10%', val: Math.floor(user.balance * 0.1) },
                      { label: '+25%', val: Math.floor(user.balance * 0.25) },
                      { label: '+50%', val: Math.floor(user.balance * 0.5) },
                      { label: 'MAX', val: Math.min(25000, Math.floor(user.balance)) },
                    ].map((p) => (
                      <button key={p.label} type="button" onClick={() => setComboTopUp(p.val)}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          <div className="upgradeSumline">
            <span>
              {stakeMode === 'balance'
                ? 'Сумма ставки'
                : effectiveTopUp > 0
                  ? `Скины ${money(itemStakeValue)} + баланс ${money(effectiveTopUp)} ₽`
                  : 'Стоимость набора'}
            </span>
            <b>
              <DropGlyph size={12} />
              {money(stakeValue)}
            </b>
          </div>
        </section>

        <section className="upgradeCenter" aria-label="Шанс и запуск">
          <ChanceDial chance={displayChance} live={phase === 'rolling'} direction={direction} needleDeg={needleDeg} />
          <div className="upgradeSectorToggle" role="group" aria-label="Положение победного сектора">
            <button
              type="button"
              className={`chip${direction === 'under' ? ' chipActive' : ''}`}
              onClick={() => setDirection('under')}
              disabled={phase === 'rolling'}
            >
              Сектор в начале
            </button>
            <button
              type="button"
              className={`chip${direction === 'over' ? ' chipActive' : ''}`}
              onClick={() => setDirection('over')}
              disabled={phase === 'rolling'}
            >
              Сектор в конце
            </button>
          </div>
          <div className="multipliers" role="group" aria-label="Быстрый выбор цели">
            {CHANCE_PRESETS.map((pct) => (
              <button
                key={`pct-${pct}`}
                className="multiplier"
                onClick={() => void pickChancePreset(pct)}
                disabled={!stakeValue || phase === 'rolling'}
                title={`Подобрать скин под шанс ${Math.round(pct * 100)}%`}
              >
                {Math.round(pct * 100)}%
              </button>
            ))}
            {MULTIPLIERS.map((multiplier) => (
              <button
                key={multiplier}
                className="multiplier"
                onClick={() => void pickMultiplier(multiplier)}
                disabled={!stakeValue || phase === 'rolling'}
              >
                ×{multiplier}
              </button>
            ))}
          </div>
          <button
            className="btn btnPrimary btnBlock upgradeCta"
            onClick={() => void runUpgrade()}
            disabled={phase === 'rolling' || !target || !hasValidStake || targetTooPricey}
          >
            {phase === 'rolling'
              ? 'Крутим стрелку…'
              : stakeMode === 'balance' && user && user.balance < stakeValue
                ? `Пополнить для апгрейда (${money(stakeValue)})`
                : 'Запустить апгрейд'}
          </button>
          <p className="upgradeHint">
            {targetTooPricey
              ? 'Цель дороже набора больше чем в 100 раз — шанс ниже 1%. Возьмите цель подешевле.'
              : target
                ? `Цель: ${shortName(target.name)} · ${money(target.price)} ₽`
                : 'Выберите цель справа или множитель'}
          </p>
        </section>

        <section className="upgradeSide" aria-label="Желаемый предмет">
          <header className="upgradeSideHead">
            <span>Желаемый предмет</span>
            {target && (
              <button className="linkBtn" onClick={() => setTarget(null)}>
                сбросить
              </button>
            )}
          </header>
          {target ? (
            <div className="targetCard" style={{ ['--tier' as string]: RARITY_TINT[target.rarity] }}>
              <img loading="lazy" decoding="async" src={target.image} alt={target.name} referrerPolicy="no-referrer" />
              <b>{shortName(target.name)}</b>
              <span className="targetMeta">
                {RARITY_RU[target.rarity]} · {WEAR_RU[target.wear] ?? target.wear} · {inspectSkinPattern(target).label}
              </span>
              <Coins value={target.price} size={12} />
              <button
                type="button"
                className="linkBtn"
                style={{ marginTop: 6, fontSize: 12 }}
                onClick={() => void pinGoal(user?.goalItemId === target.id ? null : target)}
              >
                {user?.goalItemId === target.id ? '★ Закреплено в Моей цели' : '☆ Закрепить как Мою цель'}
              </button>
            </div>
          ) : (
            <div className="targetEmpty">
              <ArrowRight size={20} aria-hidden="true" />
              <p>Цель не выбрана</p>
            </div>
          )}
          <button className="btn btnBlock" onClick={() => setPickerOpen(true)}>
            {target ? 'Сменить цель' : 'Выбрать предмет'}
          </button>
        </section>
      </div>

      <div className="upgradePanels">
        <section className="panel upgradePanel" aria-label="Инвентарь">
          <div className="upgradePanelHead">
            <h2>Инвентарь</h2>
            <span>{inv.length} предметов</span>
          </div>
          {inv.length === 0 ? (
            <div className="empty small">
              <p>Пока пусто — откройте кейс, и предмет появится здесь.</p>
              <Link className="btn btnSm" to="/">
                В каталог
              </Link>
            </div>
          ) : (
            <div className="invPicker">
              {inv.map((entry) => {
                const active = stake.some((item) => item.uid === entry.uid);
                return (
                  <button
                    key={entry.uid}
                    className={`pickItem${active ? ' active' : ''}`}
                    style={{ ['--tier' as string]: RARITY_TINT[entry.item.rarity] }}
                    onClick={() => toggleStake(entry)}
                    aria-pressed={active}
                  >
                    <img src={entry.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span>{shortName(entry.item.name)}</span>
                    <Coins value={entry.item.price} size={9} />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel upgradePanel" aria-label="Быстрые цели под вашу ставку">
          <div className="upgradePanelHead">
            <h2>Подходящие скины CS2</h2>
            <span>в 1 клик под вашу ставку</span>
          </div>
          {hotTargets.length === 0 ? (
            <div className="empty small">
              <p>Откройте полный каталог из 2 500+ скинов и выберите точную цель.</p>
              <button type="button" className="btn btnSm" onClick={() => setPickerOpen(true)}>
                Открыть каталог целей
              </button>
            </div>
          ) : (
            <div className="invPicker">
              {hotTargets.map((item) => {
                const pat = inspectSkinPattern(item);
                const selected = target?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`pickItem${selected ? ' active' : ''}`}
                    style={{ ['--tier' as string]: RARITY_TINT[item.rarity] }}
                    onClick={() => setTarget(item)}
                  >
                    <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span>{shortName(item.name)}</span>
                    <small style={{ fontSize: 10, color: 'var(--muted)' }}>{pat.label}</small>
                    <Coins value={item.price} size={9} />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {pickerOpen && (
        <TargetPicker
          stakeValue={stakeValue}
          onPick={(item) => {
            setTarget(item);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {result && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Результат апгрейда" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setResult(null);
        }}>
          <div className={`modalCard resultModal${result.won ? ' won' : ' lost'}`}>
            <div className="modalHead">
              <div>
                <h2>{result.won ? 'Апгрейд прошёл' : 'Не прошло'}</h2>
                <p className="modalSub">
                  Шанс {percent(result.chance)} · результат зафиксирован сервером
                </p>
              </div>
              <button className="closeBtn" onClick={() => setResult(null)} aria-label="Закрыть">
                <X size={17} />
              </button>
            </div>

            <div className={`resultItem${result.won ? '' : ' dimmed'}`} style={{ ['--tier' as string]: RARITY_TINT[result.target.rarity] }}>
              <img loading="lazy" decoding="async" src={result.target.image} alt={result.target.name} referrerPolicy="no-referrer" />
              <div>
                <span className="resultKicker">{RARITY_RU[result.target.rarity]}</span>
                <b>{shortName(result.target.name)}</b>
                <Coins value={result.target.price} size={12} />
              </div>
            </div>

            {typeof result.stakeValue === 'number' && (
              <ItemRoundBar
                spent={result.stakeValue}
                itemValue={result.won ? result.target.price : 0}
                sellbackRate={economy.sellbackRate}
                spentLabel="отдали"
                gotLabel="скином"
              />
            )}

            <p className="modalNote">
              {result.won
                ? 'Предмет уже на складе — можно сразу вывести в Steam, продать или пустить в следующий апгрейд.'
                : result.consolationCashback
                  ? `Утешительный кэшбэк +${money(result.consolationCashback)} ₽ мгновенно зачислен на ваш баланс.`
                  : 'В следующем раунде используйте пресеты 50% / 75% или доплату балансом для повышенного шанса.'}
            </p>

            <div className="resultActions">
              {result.won ? (
                <Link className="btn btnGreen btnSm" to="/inventory" onClick={() => setResult(null)}>
                  В инвентарь
                </Link>
              ) : (
                <button className="btn btnPrimary btnSm" onClick={() => setResult(null)}>
                  Понятно
                </button>
              )}
              <Link className="btn btnSm" to="/" onClick={() => setResult(null)}>
                Открыть кейс
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
