import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Crosshair,
  Eye,
  Flame,
  Gift,
  Layers,
  Search,
  Sparkles,
  Star,
  Swords,
  Ticket,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import type { CaseDetails, CaseSummary } from '../../shared/types.ts';
import { buildCaseTicketTable } from '../../shared/ticket-ranges.ts';
import { inspectSkinPattern } from '../../shared/cs2-pattern.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { Coins } from '../components/Coins.tsx';

const PeekCaseContext = createContext<{
  onPeek: (caseId: string) => void;
  favIds: Set<string>;
  onToggleFav: (caseId: string) => void;
}>({
  onPeek: () => undefined,
  favIds: new Set(),
  onToggleFav: () => undefined,
});

type PriceBand = 'all' | 'flash' | 'knives' | 'rifles' | 'low' | 'high';
type SortBy = 'popular' | 'price-asc' | 'price-desc' | 'max-desc';

const BANDS: { id: PriceBand; label: string }[] = [
  { id: 'all', label: 'Все кейсы' },
  { id: 'flash', label: 'Скидки −%' },
  { id: 'knives', label: '★ Ножи и Перчатки' },
  { id: 'rifles', label: 'AWP · AK-47 · M4' },
  { id: 'low', label: 'До 100 ₽' },
  { id: 'high', label: 'Сейфы 250+ ₽' },
];

const SORTS: { id: SortBy; label: string }[] = [
  { id: 'popular', label: 'По подборке' },
  { id: 'price-asc', label: 'Сначала дешевле' },
  { id: 'price-desc', label: 'Сначала дороже' },
  { id: 'max-desc', label: 'По топ-скину' },
];

function formatCountdown(endsAtIso: string | undefined, nowMs: number): string {
  if (!endsAtIso) return '03:59:59';
  const rem = Math.max(0, Math.floor((new Date(endsAtIso).getTime() - nowMs) / 1000));
  const h = String(Math.floor(rem / 3600)).padStart(2, '0');
  const m = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
  const s = String(rem % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function caseSpecialtyBadge(item: CaseSummary): { label: string; cls: string } | null {
  const tags = item.tags ?? [];
  const topName = (item.topItem?.name ?? '').toLowerCase();
  if (tags.includes('knives') || topName.includes('karambit') || topName.includes('butterfly') || topName.includes('knife') || topName.includes('bayonet')) {
    return { label: '★ НОЖИ', cls: 'isKnifeTag' };
  }
  if (tags.includes('gloves') || topName.includes('gloves') || topName.includes('wraps')) {
    return { label: '★ ПЕРЧАТКИ', cls: 'isGloveTag' };
  }
  return null;
}

export function Home() {
  const { user, setAuthOpen, setDepositOpen, refresh, toast } = useApp();
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [peekDetail, setPeekDetail] = useState<CaseDetails | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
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

  const activateShowcasePromo = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if ((user.promos ?? []).includes('ARENA15')) {
      setDepositOpen(true);
      return;
    }
    if (promoBusy) return;
    setPromoBusy(true);
    try {
      const res = await api.post<{ percent?: number; freeDrumSpin?: boolean }>('/api/bonus/promo', {
        code: 'ARENA15',
      });
      await refresh();
      toast(
        `Промокод ARENA15 активирован: +${res.percent ?? 15}% к пополнению${res.freeDrumSpin ? ' + спин Барабана' : ''}`,
        'ok',
      );
      setDepositOpen(true);
    } catch (err) {
      if (err instanceof ApiError) toast(err.message, 'info');
      setDepositOpen(true);
    } finally {
      setPromoBusy(false);
    }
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

  const [band, setBand] = useState<PriceBand>(() => {
    const raw = new URLSearchParams(window.location.search).get('band');
    return BANDS.some((b) => b.id === raw) ? (raw as PriceBand) : 'all';
  });

  const selectBand = (next: PriceBand) => {
    setBand(next);
    const params = new URLSearchParams(window.location.search);
    if (next === 'all') params.delete('band');
    else params.set('band', next);
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  };
  const [sort, setSort] = useState<SortBy>('popular');
  const [query, setQuery] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sprint, setSprint] = useState<{
    title: string;
    endsAt: string;
    prizePool: number;
    leaders: { rank: number; name: string; points: number; reward: number }[];
    me: { name: string; points: number } | null;
  } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<{ cases: CaseSummary[] }>('/api/cases')
      .then((data) => alive && setCases(data.cases))
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    api
      .get<{
        title: string;
        endsAt: string;
        prizePool: number;
        leaders: { rank: number; name: string; points: number; reward: number }[];
        me: { name: string; points: number } | null;
      }>('/api/drop-sprint')
      .then((data) => alive && setSprint(data))
      .catch(() => undefined);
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

  const isFiltering = band !== 'all' || sort !== 'popular' || query.trim().length > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = cases.filter((item) => {
      const topName = (item.topItem?.name ?? '').toLowerCase();
      const fullText = `${item.name.toLowerCase()} ${topName} ${(item.tags ?? []).join(' ').toLowerCase()}`;
      if (band === 'flash' && !item.flash) return false;
      if (band === 'knives') {
        const hasKnifeOrGlove =
          topName.includes('★') ||
          fullText.includes('нож') ||
          fullText.includes('перчат') ||
          fullText.includes('karambit') ||
          fullText.includes('butterfly') ||
          fullText.includes('bayonet') ||
          fullText.includes('gloves') ||
          item.price >= 220;
        if (!hasKnifeOrGlove) return false;
      }
      if (band === 'rifles') {
        const hasRifle =
          fullText.includes('awp') ||
          fullText.includes('ak-47') ||
          fullText.includes('m4a1') ||
          fullText.includes('m4a4') ||
          fullText.includes('снайп') ||
          fullText.includes('винтов');
        if (!hasRifle) return false;
      }
      if (band === 'low' && item.price > 100) return false;
      if (band === 'high' && item.price < 250) return false;
      if (q && !item.name.toLowerCase().includes(q) && !topName.includes(q)) {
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
    const vipSyndicates = take((c) => c.price >= 250, 8);
    const knives = take(
      (c) =>
        (c.topItem?.price ?? 0) >= 1800 ||
        /нож|перчат|karambit|doppler|butterfly|bayonet|shadow|dragon|gold|luxury/i.test(
          `${c.name} ${c.topItem?.name ?? ''}`,
        ),
      8,
    );
    const fast = take((c) => c.price <= 100, 8);
    const arenaHits = take((c) => c.price > 100 && c.price < 250, 12);
    const classic = take(() => true);

    return { favorites, flash, custom, vipSyndicates, knives, fast, arenaHits, classic };
  }, [cases, isFiltering, favIds]);

  const clearFilters = () => {
    selectBand('all');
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
        {/* Компактная тактическая панель арены в 1 ряд — кейсы сразу на первом экране */}
        <section className="showcaseCommandDeck" aria-label="События и игровые режимы CS2">
          <div className="showcasePromoCluster">
            <button
              type="button"
              className="showcasePromoChip"
              onClick={() => void activateShowcasePromo()}
              disabled={promoBusy}
              title="Активировать промокод к пополнению"
            >
              <Ticket size={14} aria-hidden="true" />
              <b>ARENA15</b>
              <span>+15% + Барабан</span>
            </button>

            {sprint && (
              <Link className="showcaseSprintChip" to="/race" title="Турнир дня Дроп-Спринт">
                <Trophy size={14} aria-hidden="true" />
                <span>Спринт 24ч</span>
                <b>{money(sprint.prizePool)} ₽</b>
                <small>{formatCountdown(sprint.endsAt, nowMs)}</small>
              </Link>
            )}

            {featured && (
              <Link className="showcaseFeaturedChip" to={`/case/${featured.id}`}>
                <Flame size={13} aria-hidden="true" />
                <span>{featured.name}</span>
                <b>{money(featured.price)} ₽</b>
              </Link>
            )}
          </div>

          <nav className="showcaseModePills" aria-label="Быстрый переход в режимы">
            <Link className="showcaseModePill" to="/battles">
              <Swords size={14} /> Баттлы
            </Link>
            <Link className="showcaseModePill" to="/upgrade">
              <TrendingUp size={14} /> Апгрейд
            </Link>
            <Link className="showcaseModePill" to="/contract">
              <Layers size={14} /> Контракты
            </Link>
            <Link className="showcaseModePill" to="/changer">
              <Sparkles size={14} /> Обменник
            </Link>
            <Link className="showcaseModePill" to="/daily">
              <Gift size={14} /> Сейф дня
            </Link>
            <Link className="showcaseModePill" to="/event">
              <Flame size={14} /> Операция
            </Link>
          </nav>
        </section>

        {/* Панель фильтрации по оружию и бюджету */}
        <section id="catalog" className="catalogBar">
          <div className="segmented" role="tablist" aria-label="Полки кейсов">
            {BANDS.map((item) => (
              <button
                key={item.id}
                role="tab"
                aria-selected={band === item.id}
                className={band === item.id ? 'isActive' : ''}
                onClick={() => selectBand(item.id)}
              >
                {item.id === 'flash' && <Flame size={13} />}
                {item.id === 'all' && cases.length > 0 ? `Все (${cases.length})` : item.label}
              </button>
            ))}
          </div>
          <div className="catalogTools">
            <label className="searchField">
              <Search size={15} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                placeholder="Поиск кейса или скина (Karambit, AWP, Fade)…"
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
            {!user ? (
              <button type="button" className="btn btnGreen btnSm" onClick={() => setAuthOpen(true)}>
                Войти
              </button>
            ) : (
              user.balance < 80 && (
                <button type="button" className="btn btnGreen btnSm" onClick={() => setDepositOpen(true)}>
                  + Пополнить
                </button>
              )
            )}
          </div>
        </section>

        {/* Витрина коллекций CS2 */}
        {loading ? (
          <div className="caseGrid" aria-busy="true">
            {Array.from({ length: 12 }).map((_, index) => (
              <div className="caseSkeleton" key={index} />
            ))}
          </div>
        ) : isFiltering ? (
          filtered.length === 0 ? (
            <div className="emptyState">
              <p>По запросу «{query || band}» коллекций не найдено.</p>
              <button className="btn btnSm" onClick={clearFilters}>
                Сбросить фильтр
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
                tag="Избранное"
                title="Закреплённые кейсы"
                accent="gold"
                items={shelves.favorites}
                priority
              />
            )}

            {shelves.flash.length > 0 && (
              <CaseShelf
                id="shelf-flash"
                tag={`Скидка · ${flashTimer}`}
                title="Горячая ротация ×2 XP"
                accent="flash"
                items={shelves.flash}
                priority
              />
            )}

            {shelves.custom.length > 0 && (
              <CaseShelf
                id="shelf-custom"
                tag="Эксклюзив"
                title="Авторские сборки BUBS"
                accent="gold"
                items={shelves.custom}
              />
            )}

            {shelves.vipSyndicates.length > 0 && (
              <CaseShelf
                id="shelf-vip"
                tag="Хайролл 250+ ₽ · без ширпотреба"
                title="★ VIP Синдикаты и Про-сборки"
                accent="gold"
                items={shelves.vipSyndicates}
                priority
              />
            )}

            {shelves.knives.length > 0 && (
              <CaseShelf
                id="shelf-knives"
                tag="★ Rare Special"
                title="Ножи и перчатки CS2"
                accent="crimson"
                items={shelves.knives}
              />
            )}

            {shelves.arenaHits.length > 0 && (
              <CaseShelf
                id="shelf-hits"
                tag="AWP · AK-47 · M4A1-S"
                title="Боевой арсенал арены"
                items={shelves.arenaHits}
              />
            )}

            {shelves.fast.length > 0 && (
              <CaseShelf
                id="shelf-fast"
                tag="До 100 ₽"
                title="Быстрый старт"
                items={shelves.fast}
              />
            )}

            {shelves.classic.length > 0 && (
              <CaseShelf
                id="shelf-classic"
                tag="Valve Series"
                title="Классические коллекции CS2"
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
                  <span className="eyebrow">Состав коллекции · {peekDetail.contents.length} предметов</span>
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
                  .map((entry) => {
                    const pat = inspectSkinPattern({
                      name: entry.skin.name,
                      float: 0.03,
                    });
                    const ftRub = Math.max(1, Math.round(entry.price * 0.78));
                    const mwRub = entry.price;
                    const fnRub = Math.round(entry.price * 1.24);
                    return (
                      <div
                        key={entry.skin.id}
                        className="peekDropTile"
                        style={{ ['--tier' as string]: RARITY_TINT[entry.tier] }}
                      >
                        {pat.kind !== 'standard' && (
                          <span className={`cs2PatternBadge is-${pat.tierTone}`} style={{ alignSelf: 'flex-start', fontSize: 10 }}>
                            {pat.label}
                          </span>
                        )}
                        <img src={entry.skin.image} alt={entry.skin.name} loading="lazy" referrerPolicy="no-referrer" />
                        <b>{shortName(entry.skin.name)}</b>
                        <div className="peekDropMeta">
                          <span title="Диапазон билетов из 100 000">
                            {peekTicketsMap.get(entry.skin.id) ?? `${(entry.chance * 100).toFixed(2)}%`}
                          </span>
                          <Coins value={entry.price} size={10} />
                        </div>
                        <small style={{ fontSize: 10, color: 'var(--ink-dim)', display: 'block', marginBottom: 4 }}>
                          FT {money(ftRub)} · MW {money(mwRub)} · FN {money(fnRub)} ₽
                        </small>
                        <button
                          type="button"
                          className="peekPinGoalBtn"
                          onClick={() => void pinGoalSkin(entry.skin)}
                        >
                          <Crosshair size={11} /> В цель CS2
                        </button>
                      </div>
                    );
                  })}
              </div>
              <div className="modalActions">
                <button className="btn btnSm" onClick={() => setPeekDetail(null)}>
                  Закрыть
                </button>
                <Link className="btn btnGreen btnSm" to={`/case/${peekDetail.id}`} onClick={() => setPeekDetail(null)}>
                  Открыть за {money(peekDetail.price)} ₽ <ArrowRight size={14} />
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
  tag,
  title,
  items,
  accent,
  priority = false,
}: {
  id: string;
  tag: string;
  title: string;
  items: CaseSummary[];
  accent?: 'flash' | 'gold' | 'crimson';
  priority?: boolean;
}) {
  return (
    <section id={id} className={`caseShelf${accent ? ` is-${accent}` : ''}`}>
      <header className="caseShelfHead isCompact">
        <div className="caseShelfInlineHead">
          <h2>{title}</h2>
          <span className="caseShelfTagPill">{tag}</span>
        </div>
        <span className="caseShelfCount">{items.length} кейсов</span>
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
  const badge = caseSpecialtyBadge(item);

  return (
    <motion.div
      className="caseCardWrap"
      whileHover={reduceMotion ? undefined : { y: -4 }}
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
            <span className="caseFlashBadge">−{item.flash.discountPct}%</span>
          ) : item.custom ? (
            <span className="caseCustomBadge">BUBS</span>
          ) : badge ? (
            <span className={`caseSpecialtyTag ${badge.cls}`}>{badge.label}</span>
          ) : (
            <span />
          )}
          {item.topItem && <span className="caseCardMax">до {money(item.topItem.price)} ₽</span>}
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
            <div className="caseTopSkinPeek" title={`Топ-скин: ${item.topItem.name}`}>
              <img src={item.topItem.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
            </div>
          )}
        </div>

        <div className="caseCardBody">
          <b className="caseCardName">{item.name}</b>
          {item.topItem ? (
            <span className="caseCardTopItem">{shortName(item.topItem.name)}</span>
          ) : (
            <span className="caseCardTopItem">{item.items} скинов</span>
          )}
        </div>

        <div className="caseCardPrice">
          {item.flash && <s className="oldPriceStrike">{money(item.flash.oldPrice)} ₽</s>}
          <span className="casePriceDefault">{money(item.price)} ₽</span>
          <span className="casePriceHover">Открыть →</span>
        </div>
      </Link>
    </motion.div>
  );
}
