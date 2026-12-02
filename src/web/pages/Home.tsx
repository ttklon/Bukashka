import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Crosshair, Eye, Flame, Search, Sparkles, Star, Swords, TrendingUp, X } from 'lucide-react';
import type { CaseDetails, CaseSummary, Item } from '../../shared/types.ts';
import { buildCaseTicketTable } from '../../shared/ticket-ranges.ts';
import { api } from '../lib/api.ts';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { Coins, DropGlyph } from '../components/Coins.tsx';

const PeekCaseContext = createContext<{
  onPeek: (caseId: string) => void;
  favIds: Set<string>;
  onToggleFav: (caseId: string) => void;
}>({
  onPeek: () => undefined,
  favIds: new Set(),
  onToggleFav: () => undefined,
});

type PriceBand = 'all' | 'flash' | 'low' | 'mid' | 'high';
type SortBy = 'popular' | 'price-asc' | 'price-desc' | 'max-desc';

const BANDS: { id: PriceBand; label: string }[] = [
  { id: 'all', label: 'Все полки' },
  { id: 'flash', label: 'Горячая ротация' },
  { id: 'low', label: 'До 65' },
  { id: 'mid', label: '65 — 250' },
  { id: 'high', label: 'Хайролл 250+' },
];

const SORTS: { id: SortBy; label: string }[] = [
  { id: 'popular', label: 'По подборке' },
  { id: 'price-asc', label: 'Дешевле' },
  { id: 'price-desc', label: 'Дороже' },
  { id: 'max-desc', label: 'Макс. нож/дроп' },
];

function formatCountdown(endsAtIso: string | undefined, nowMs: number): string {
  if (!endsAtIso) return '03:59:59';
  const rem = Math.max(0, Math.floor((new Date(endsAtIso).getTime() - nowMs) / 1000));
  const h = String(Math.floor(rem / 3600)).padStart(2, '0');
  const m = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
  const s = String(rem % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function caseRiskMeta(item: CaseSummary): { label: string; cls: string } {
  const topPrice = item.topItem?.price ?? item.price;
  const mult = item.risk?.multiplier ?? (item.price > 0 ? topPrice / item.price : 1);
  if (item.risk?.level === 'high' || mult >= 35 || item.price >= 300) return { label: 'ХАЙРОЛЛ', cls: 'isHigh' };
  if (item.risk?.level === 'mid' || mult >= 14) return { label: 'СРЕДНИЙ', cls: 'isMid' };
  return { label: 'РОВНЫЙ', cls: 'isSteady' };
}

export function Home() {
  const { user, setAuthOpen, setDepositOpen, refresh, toast } = useApp();
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [peekDetail, setPeekDetail] = useState<CaseDetails | null>(null);
  const [favIds, setFavIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('bubs_fav_cases');
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });

  const toggleFav = (id: string) => {
    setFavIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem('bubs_fav_cases', JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const pinGoalSkin = async (skin: { id: string; name: string }) => {
    if (!user) {
      setPeekDetail(null);
      setAuthOpen(true);
      return;
    }
    try {
      await api.post('/api/me/goal', { itemId: skin.id });
      await refresh();
      toast(`Закреплено в «Моя цель CS2»: ${shortName(skin.name)}`, 'ok');
    } catch {
      toast('Не удалось закрепить цель', 'error');
    }
  };

  const openPeek = (id: string) => {
    void api
      .get<CaseDetails>(`/api/cases/${encodeURIComponent(id)}`)
      .then((detail) => {
        if (detail && Array.isArray(detail.contents)) setPeekDetail(detail);
      })
      .catch(() => undefined);
  };
  const [band, setBand] = useState<PriceBand>('all');
  const [sort, setSort] = useState<SortBy>('popular');
  const [query, setQuery] = useState('');
  const [hideRecent, setHideRecent] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<{ cases: CaseSummary[] }>('/api/cases')
      .then((data) => alive && setCases(data.cases))
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const flashCases = useMemo(() => cases.filter((c) => Boolean(c.flash)), [cases]);
  const flashTimer = formatCountdown(flashCases[0]?.flash?.endsAt, nowMs);

  const featured = useMemo(() => {
    if (flashCases.length > 0) {
      return [...flashCases].sort((a, b) => (b.topItem?.price ?? 0) - (a.topItem?.price ?? 0))[0] ?? null;
    }
    if (!cases.length) return null;
    return [...cases].sort((a, b) => b.price - a.price)[Math.min(2, cases.length - 1)] ?? cases[0]!;
  }, [cases, flashCases]);

  const starterCase = useMemo(() => {
    if (!user || user.stats.opened > 0 || cases.length === 0) return null;
    const affordable = cases.filter((c) => c.price <= Math.max(40, user.balance));
    if (affordable.length === 0) return null;
    return [...affordable].sort((a, b) => Math.abs(a.price - 75) - Math.abs(b.price - 75))[0] ?? null;
  }, [cases, user]);

  const personalDrops = useMemo(() => {
    if (hideRecent || !user) return [];
    return user.history.filter((entry) => entry.kind === 'open' && entry.item).slice(0, 6);
  }, [user, hideRecent]);

  const isFiltering = band !== 'all' || sort !== 'popular' || query.trim().length > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = cases.filter((item) => {
      if (band === 'flash' && !item.flash) return false;
      if (band === 'low' && item.price > 65) return false;
      if (band === 'mid' && (item.price <= 65 || item.price > 250)) return false;
      if (band === 'high' && item.price <= 250) return false;
      if (q && !item.name.toLowerCase().includes(q) && !(item.topItem?.name.toLowerCase().includes(q) ?? false)) {
        return false;
      }
      return true;
    });
    if (sort === 'price-asc') list.sort((a, b) => a.price - b.price);
    if (sort === 'price-desc') list.sort((a, b) => b.price - a.price);
    if (sort === 'max-desc') list.sort((a, b) => (b.topItem?.price ?? 0) - (a.topItem?.price ?? 0));
    return list;
  }, [cases, band, sort, query]);

  const shelves = useMemo(() => {
    if (isFiltering || cases.length === 0) return null;
    const used = new Set<string>();
    const take = (predicate: (c: CaseSummary) => boolean, limit?: number) => {
      const matched = cases.filter((c) => !used.has(c.id) && predicate(c));
      const slice = typeof limit === 'number' ? matched.slice(0, limit) : matched;
      for (const c of slice) used.add(c.id);
      return slice;
    };

    const favorites = cases.filter((c) => favIds.has(c.id));
    const flash = take((c) => Boolean(c.flash));
    const custom = take((c) => c.custom === true);
    const knives = take(
      (c) =>
        (c.topItem?.price ?? 0) >= 1800 ||
        c.price >= 240 ||
        /нож|перчат|karambit|doppler|butterfly|bayonet|shadow|dragon|gold|luxury/i.test(
          `${c.name} ${c.topItem?.name ?? ''}`,
        ),
      8,
    );
    const fast = take((c) => c.price <= 65, 8);
    const arenaHits = take((c) => c.price > 65 && c.price < 240, 12);
    const classic = take(() => true);

    return { favorites, flash, custom, knives, fast, arenaHits, classic };
  }, [cases, isFiltering, favIds]);

  const clearFilters = () => {
    setBand('all');
    setSort('popular');
    setQuery('');
  };

  const peekTicketsMap = useMemo(() => {
    if (!peekDetail) return new Map<string, string>();
    const rows = buildCaseTicketTable([...peekDetail.contents].sort((a, b) => b.price - a.price));
    return new Map(rows.map((r) => [r.skinId, r.rangeLabel]));
  }, [peekDetail]);

  return (
    <PeekCaseContext.Provider value={{ onPeek: openPeek, favIds, onToggleFav: toggleFav }}>
    <div className="container page homePage">
      {/* Компактная боевая шапка арены: ивент горячей ротации + флагманский кейс */}
      <section className="arenaTopDeck">
        <div className="arenaBannerCard">
          <img className="arenaBannerArt" src="/art/modes/flash.jpg" alt="" decoding="async" />
          <div className="arenaBannerBody">
            <div className="arenaBannerKicker">
              <span className="flashLiveBadge">
                <Flame size={13} /> Горячая ротация · {flashTimer}
              </span>
              <span className="arenaMetaPill">{cases.length || 42} кейса · 2 508 скинов CS2 · вывод в Steam</span>
            </div>
            <h1>Открывай редкие коллекции CS2, рубись с ботами и меняй дроп на нужный скин</h1>
            <div className="arenaBannerActions">
              {starterCase ? (
                <Link className="btn btnGreen" to={`/case/${starterCase.id}`}>
                  Открыть {starterCase.name} · {money(starterCase.price)}
                  <ArrowRight size={15} />
                </Link>
              ) : featured ? (
                <Link className="btn btnPrimary" to={`/case/${featured.id}`}>
                  Крутить {featured.name}
                  <ArrowRight size={15} />
                </Link>
              ) : (
                <a className="btn btnPrimary" href="#catalog">
                  К кейсам
                </a>
              )}
              {!user ? (
                <button className="btn" onClick={() => setAuthOpen(true)}>
                  Войти и открыть кейс
                </button>
              ) : (
                <Link className="btn" to="/daily">
                  Ежедневный кейс
                </Link>
              )}
              <Link className="btn" to="/changer">
                Обменник скинов
              </Link>
            </div>
          </div>
        </div>

        {featured && (
          <Link className="heroCase arenaSpotlight" to={`/case/${featured.id}`}>
            <div className="arenaSpotlightTop">
              <span className="eyebrow">
                {featured.flash ? `Скидка −${featured.flash.discountPct}% · ×2 XP` : 'Флагман арены'}
              </span>
              {featured.topItem && (
                <span className="spotlightTopPrice">Топ до {money(featured.topItem.price)}</span>
              )}
            </div>
            <div className="heroCaseArt">
              <img src={featured.image} alt={featured.name} referrerPolicy="no-referrer" />
              {featured.topItem && (
                <div
                  className="spotlightFloatingDrop"
                  style={{ ['--tier' as string]: featured.accent || '#f2c14e' }}
                >
                  <img src={featured.topItem.image} alt="" referrerPolicy="no-referrer" />
                  <span>{shortName(featured.topItem.name)}</span>
                </div>
              )}
            </div>
            <div className="heroCaseFoot">
              <div>
                <b>{featured.name}</b>
                <span>{featured.items} скинов внутри</span>
              </div>
              <div className="priceStack">
                {featured.flash && <s className="oldPriceStrike">{money(featured.flash.oldPrice)}</s>}
                <Coins value={featured.price} />
              </div>
            </div>
          </Link>
        )}
      </section>

      {/* Пять боевых режимов с кастомной графикой */}
      <nav className="playModes modeArtStrip" aria-label="Игровые режимы">
        <Link className="playMode modeArtTile" to="/battles">
          <img className="modeTileBg" src="/art/modes/bot-arena.jpg" alt="" loading="lazy" decoding="async" />
          <div className="modeTileContent">
            <span>
              <Swords size={13} /> Дуэли 1v1 — 4p
            </span>
            <b>Баттлы + Боты</b>
            <small>Мгновенный старт без ожидания</small>
          </div>
        </Link>
        <Link className="playMode modeArtTile" to="/upgrade">
          <img className="modeTileBg" src="/art/modes/knife-hunt.jpg" alt="" loading="lazy" decoding="async" />
          <div className="modeTileContent">
            <span>
              <TrendingUp size={13} /> От ×1.2 до ×50
            </span>
            <b>Апгрейд скина</b>
            <small>Точный сектор шанса на круге</small>
          </div>
        </Link>
        <Link className="playMode modeArtTile" to="/changer">
          <img className="modeTileBg" src="/art/modes/changer.jpg" alt="" loading="lazy" decoding="async" />
          <div className="modeTileContent">
            <span>
              <Sparkles size={13} /> Без рандома
            </span>
            <b>Обменник скинов</b>
            <small>Сложи дроп → забери конкретный скин</small>
          </div>
        </Link>
        <Link className="playMode modeArtTile" to="/event">
          <img className="modeTileBg" src="/art/modes/event-pass.jpg" alt="" loading="lazy" decoding="async" />
          <div className="modeTileContent">
            <span>
              <Flame size={13} /> Сезон I · 8 рубежей
            </span>
            <b>Операция АРЕНА</b>
            <small>Капли и VIP-купоны +30% за оборот</small>
          </div>
        </Link>
        <Link className="playMode modeArtTile" to="/bonus">
          <img className="modeTileBg" src="/art/modes/bonus-drum.jpg" alt="" loading="lazy" decoding="async" />
          <div className="modeTileContent">
            <span>Каждые 24 часа</span>
            <b>Барабан бонусов</b>
            <small>Спин бустов до +30% и капли</small>
          </div>
        </Link>
      </nav>

      {/* Недавние личные выбитые скины */}
      {personalDrops.length > 0 && (
        <section className="recentStrip" aria-label="Недавние дропы">
          <div className="recentStripHead">
            <span>Ваш свежий улов</span>
            <button type="button" onClick={() => setHideRecent(true)}>
              Скрыть
            </button>
          </div>
          <div className="recentStripTrack">
            {personalDrops.map((drop) => (
              <Link
                key={drop.id}
                to="/inventory"
                className="recentChip"
                style={{ ['--tier' as string]: drop.item ? RARITY_TINT[drop.item.rarity] : '#f2c14e' }}
              >
                {drop.item && <img src={drop.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                <div>
                  <b>{shortName(drop.item?.name ?? drop.title)}</b>
                  <span>
                    <DropGlyph size={10} /> {money(drop.value)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Панель поиска и полок */}
      <section id="catalog" className="catalogBar">
        <div className="segmented" role="tablist" aria-label="Полки кейсов">
          {BANDS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={band === item.id}
              className={band === item.id ? 'isActive' : ''}
              onClick={() => setBand(item.id)}
            >
              {item.id === 'flash' && <Flame size={13} />}
              {item.label}
            </button>
          ))}
        </div>
        <div className="catalogTools">
          <label className="searchField">
            <Search size={15} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              placeholder="Кейс или скин (Karambit, AWP, Fade)…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {!query && (
              <kbd className="searchHint" aria-hidden="true">
                /
              </kbd>
            )}
          </label>
          <select value={sort} onChange={(event) => setSort(event.target.value as SortBy)} aria-label="Сортировка">
            {SORTS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          {user && user.balance < 40 && (
            <button type="button" className="btn btnGreen btnSm" onClick={() => setDepositOpen(true)}>
              + Пополнить
            </button>
          )}
        </div>
      </section>

      {/* Витрина кейсов: тематические полки или результаты фильтра */}
      {loading ? (
        <div className="caseGrid" aria-busy="true">
          {Array.from({ length: 12 }).map((_, index) => (
            <div className="caseSkeleton" key={index} />
          ))}
        </div>
      ) : isFiltering ? (
        filtered.length === 0 ? (
          <div className="emptyState">
            <p>По запросу «{query || band}» кейсов не нашлось.</p>
            <button className="btn btnSm" onClick={clearFilters}>
              Показать все полки
            </button>
          </div>
        ) : (
          <div className="caseGrid">
            {filtered.map((item, idx) => (
              <CaseCard key={item.id} item={item} priority={idx < 4} />
            ))}
          </div>
        )
      ) : shelves ? (
        <div className="caseShelvesStack">
          {shelves.favorites.length > 0 && (
            <CaseShelf
              id="shelf-favorites"
              kicker="Закреплено вами · Быстрый доступ"
              title="Избранные кейсы"
              subtitle="Ваша личная подборка коллекций для мгновенного открытия и серийных баттлов"
              accent="gold"
              items={shelves.favorites}
              priority
            />
          )}

          {shelves.flash.length > 0 && (
            <CaseShelf
              id="shelf-flash"
              kicker={`Обновление через ${flashTimer} · Двойной XP`}
              title="Горячая ротация"
              subtitle="4 акционных кейса со сниженной ценой открытия и ускоренной прокачкой уровня"
              accent="flash"
              items={shelves.flash}
              priority
            />
          )}

          {shelves.custom.length > 0 && (
            <CaseShelf
              id="shelf-custom"
              kicker="Эксклюзив BUBS DROP"
              title="Авторские сборки"
              subtitle="Фирменные пулы редких скинов, собранные специально под арену"
              accent="gold"
              items={shelves.custom}
            />
          )}

          {shelves.knives.length > 0 && (
            <CaseShelf
              id="shelf-knives"
              kicker="Высокий потолок выигрыша"
              title="Охота за ножами и перчатками"
              subtitle="Кейсы с максимальным мультипликатором и топовыми клинками CS2"
              accent="crimson"
              bannerArt="/art/modes/knife-hunt.jpg"
              items={shelves.knives}
            />
          )}

          {shelves.arenaHits.length > 0 && (
            <CaseShelf
              id="shelf-hits"
              kicker="Золотая середина"
              title="Боевой арсенал арены"
              subtitle="Плотные оружейные серии AK-47, M4A1-S, AWP и USP-S для одиночных спинов и баттлов"
              items={shelves.arenaHits}
            />
          )}

          {shelves.fast.length > 0 && (
            <CaseShelf
              id="shelf-fast"
              kicker="До 65 капель · Мульти-спин ×5"
              title="Быстрый разогрев"
              subtitle="Лёгкие кейсы для серий по 3–5 открытий подряд, контрактов и разгона в апгрейдере"
              items={shelves.fast}
            />
          )}

          {shelves.classic.length > 0 && (
            <CaseShelf
              id="shelf-classic"
              kicker="Оригинальные тиражи"
              title="Классические коллекции CS2"
              subtitle="Проверенные временем оружейные кейсы с полной таблицей шансов"
              items={shelves.classic}
            />
          )}
        </div>
      ) : null}

      {peekDetail && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Состав кейса ${peekDetail.name}`}
          onClick={(e) => e.target === e.currentTarget && setPeekDetail(null)}
        >
          <div className="modalCard modalWide">
            <div className="modalHead">
              <div>
                <span className="eyebrow">Быстрый просмотр дропа · {peekDetail.contents.length} скинов</span>
                <h2>{peekDetail.name}</h2>
              </div>
              <button className="iconBtn" onClick={() => setPeekDetail(null)} aria-label="Закрыть">
                <X size={18} />
              </button>
            </div>
            <div className="peekDropsGrid">
              {[...peekDetail.contents]
                .sort((a, b) => b.price - a.price)
                .slice(0, 8)
                .map((entry) => (
                  <div key={entry.skin.id} className="peekDropTile" style={{ ['--tier' as string]: RARITY_TINT[entry.tier] }}>
                    <img src={entry.skin.image} alt={entry.skin.name} loading="lazy" referrerPolicy="no-referrer" />
                    <b>{shortName(entry.skin.name)}</b>
                    <div className="peekDropMeta">
                      <span title="Диапазон билетов из 100 000">
                        {peekTicketsMap.get(entry.skin.id) ?? `${(entry.chance * 100).toFixed(2)}%`}
                      </span>
                      <Coins value={entry.price} size={10} />
                    </div>
                    <button
                      type="button"
                      className="peekPinGoalBtn"
                      onClick={() => void pinGoalSkin(entry.skin)}
                    >
                      <Crosshair size={11} /> В цель CS2
                    </button>
                  </div>
                ))}
            </div>
            <div className="modalActions">
              <button className="btn btnSm" onClick={() => setPeekDetail(null)}>
                Закрыть
              </button>
              <Link className="btn btnGreen btnSm" to={`/case/${peekDetail.id}`} onClick={() => setPeekDetail(null)}>
                Открыть за {money(peekDetail.price)} капель <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
    </PeekCaseContext.Provider>
  );
}

function CaseShelf({
  id,
  kicker,
  title,
  subtitle,
  items,
  accent,
  bannerArt,
  priority = false,
}: {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  items: CaseSummary[];
  accent?: 'flash' | 'gold' | 'crimson';
  bannerArt?: string;
  priority?: boolean;
}) {
  return (
    <section id={id} className={`caseShelf${accent ? ` is-${accent}` : ''}`}>
      <header className="caseShelfHead">
        {bannerArt && <img className="caseShelfArt" src={bannerArt} alt="" loading="lazy" decoding="async" />}
        <div className="caseShelfTitleGroup">
          <span className="eyebrow">{kicker}</span>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <span className="caseShelfCount">{items.length} шт.</span>
      </header>
      <div className="caseGrid">
        {items.map((item, index) => (
          <CaseCard key={item.id} item={item} priority={priority && index < 4} />
        ))}
      </div>
    </section>
  );
}

function CaseCard({ item, priority = false }: { item: CaseSummary; priority?: boolean }) {
  const { reduceMotion } = useApp();
  const { onPeek, favIds, onToggleFav } = useContext(PeekCaseContext);
  const isFav = favIds.has(item.id);
  const topTint = item.accent || 'var(--gold)';
  const risk = caseRiskMeta(item);

  return (
    <motion.div
      className="caseCardWrap"
      whileHover={reduceMotion ? undefined : { y: -5 }}
      whileTap={reduceMotion ? undefined : { scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
    >
      <button
        type="button"
        className={`caseFavTrigger${isFav ? ' isFav' : ''}`}
        title={isFav ? 'Убрать из избранного' : 'В избранные кейсы'}
        aria-label={isFav ? 'Убрать из избранного' : 'Добавить в избранное'}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onToggleFav(item.id);
        }}
      >
        <Star size={12} fill={isFav ? 'currentColor' : 'none'} />
      </button>
      <button
        type="button"
        className="casePeekTrigger"
        title={`Быстрый просмотр состава ${item.name}`}
        aria-label={`Состав кейса ${item.name}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onPeek(item.id);
        }}
      >
        <Eye size={13} />
      </button>
      <Link
        to={`/case/${item.id}`}
        className={`caseCard${item.flash ? ' isFlashCase' : ''}`}
        style={{ ['--case-tint' as string]: topTint }}
      >
        <div className="caseCardBadges">
          {item.flash ? (
            <span className="caseFlashBadge">−{item.flash.discountPct}% · ×2 XP</span>
          ) : item.custom ? (
            <span className="caseCustomBadge">АВТОРСКИЙ</span>
          ) : (
            <span className={`caseRiskTag ${risk.cls}`}>{risk.label}</span>
          )}
          {item.topItem && <span className="caseCardMax">до {money(item.topItem.price)}</span>}
        </div>

        <div className="caseCardArt">
          <img
            src={item.image}
            alt={item.name}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding="async"
            referrerPolicy="no-referrer"
          />
          {item.topItem && (
            <div className="caseTopSkinPeek" title={`Топ-предмет: ${item.topItem.name}`}>
              <img src={item.topItem.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
            </div>
          )}
        </div>

        <div className="caseCardBody">
          <b className="caseCardName">{item.name}</b>
          {item.topItem ? (
            <span className="caseCardTopItem">{shortName(item.topItem.name)}</span>
          ) : (
            <span className="caseCardTopItem">{item.items} предметов</span>
          )}
        </div>

        <div className="caseCardPrice">
          {item.flash && <s className="oldPriceStrike">{money(item.flash.oldPrice)}</s>}
          <DropGlyph size={14} />
          <span>{money(item.price)}</span>
        </div>
      </Link>
    </motion.div>
  );
}
