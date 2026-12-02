import { useEffect, useMemo, useState } from 'react';
import { LazyMotion, domAnimation, m } from 'motion/react';
import { Check, Gift, Heart, Search, Sparkles, X } from 'lucide-react';
import type { CaseSummary } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { money, percent, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { DropGlyph } from '../components/Coins.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { useFeed } from '../lib/feed.ts';
import { partnerPercent } from '../../shared/partner.ts';
import { CASE_TAGS } from '../../shared/case-tags.ts';
import { levelProgress } from '../../shared/level.ts';
import { readLocal, writeLocal } from '../lib/storage.ts';

type Sort = 'popular' | 'cheap' | 'rich' | 'new' | 'risk';
type RiskLevel = 'low' | 'mid' | 'high';

const RISK_FILTERS: { id: RiskLevel; label: string; hint: string }[] = [
  { id: 'low', label: 'ровный', hint: 'топ-дроп до ×60' },
  { id: 'mid', label: 'средний', hint: 'топ-дроп ×60–120' },
  { id: 'high', label: 'хайролл', hint: 'топ-дроп выше ×120' },
];

interface FairStats {
  opens: number;
  wagered: number;
  won: number;
  rtp: number | null;
  users: number;
  players: number;
  inventoryValue: number;
  biggest: number;
  payout?: { etaHours: number; source: 'rule' | 'observed'; medianHours: number | null; sample: number; minValue: number };
}

const SORTS: { key: Sort; label: string }[] = [
  { key: 'popular', label: 'Все' },
  { key: 'cheap', label: 'Дешевле' },
  { key: 'rich', label: 'Дороже' },
  { key: 'new', label: 'Новые' },
  { key: 'risk', label: 'Ровные' },
];

function CaseCard({
  item,
  wide,
  favorite,
  onToggleFavorite,
}: {
  item: CaseSummary;
  wide: boolean;
  favorite: boolean;
  onToggleFavorite: (id: string) => void;
}) {
  return (
    <div className="caseCardWrap">
      <Link
        to={`/case/${item.id}`}
        className={`caseCard${wide ? ' caseCardWide' : ''}`}
        style={{ ['--accent' as string]: item.accent }}
        aria-label={`${item.name}: открыть за ${money(item.price)} капель`}
      >
        <span className="caseArt">
          <img src={item.image} alt={item.name} loading={wide ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer" />
        </span>
        <span className="caseName">{item.name}</span>
        {item.topChance ? (
          <span className="caseTopChance">
            топ-дроп {percent(item.topChance)}
            {item.risk ? <em>×{item.risk.multiplier.toLocaleString('ru-RU')}</em> : null}
          </span>
        ) : null}
        <span className="casePricePill">
          <DropGlyph size={11} />
          {money(item.price)}
        </span>
      </Link>
      <button
        className={`caseFav${favorite ? ' isOn' : ''}`}
        onClick={() => onToggleFavorite(item.id)}
        aria-label={favorite ? `Убрать ${item.name} из избранного` : `Добавить ${item.name} в избранное`}
        aria-pressed={favorite}
        title={favorite ? 'В избранном' : 'В избранное'}
      >
        <Heart size={14} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
    </div>
  );
}

const FAV_KEY = 'bubs:favorites';

function readFavorites(): string[] {
  try {
    const raw = JSON.parse(readLocal(FAV_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((value) => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

function stateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const sort = params.get('sort');
  const tag = params.get('tag');
  const risk = params.get('risk');
  return {
    query: params.get('q') ?? '',
    sort: (SORTS.some((item) => item.key === sort) ? sort : 'popular') as Sort,
    minPrice: params.get('min') ?? '',
    maxPrice: params.get('max') ?? '',
    tag: CASE_TAGS.some((item) => item.id === tag) ? tag! : '',
    risk: (RISK_FILTERS.some((item) => item.id === risk) ? risk : '') as RiskLevel | '',
  };
}

/**
 * Первые шаги нового игрока: бонус, первый кейс, инвентарь. Полоса исчезает
 * сама после прохождения или по кнопке; состояние «скрыто» хранится локально,
 * а прогресс считается по серверным полям профиля, а не по кликам в браузере.
 */
function Onboarding() {
  const { user } = useApp();
  const economy = useEconomy();
  const [hidden, setHidden] = useState(() =>
    Boolean(user && readLocal(`bubs:onboarding:${user.id}`) === 'done'),
  );
  if (!user || hidden) return null;

  const steps = [
    { label: 'Забрать каплю дня', done: Boolean(user.dailyClaimedAt), to: '/bonus' },
    { label: `Открыть первый кейс · гарантия ${economy.firstCaseGuaranteePercent}%`, done: user.stats.opened > 0, to: '/' },
    { label: 'Заглянуть в инвентарь', done: user.inventory.length > 0, to: '/inventory' },
  ];
  const done = steps.filter((step) => step.done).length;
  if (done === steps.length) return null;

  const dismiss = () => {
    writeLocal(`bubs:onboarding:${user.id}`, 'done');
    setHidden(true);
  };

  return (
    <section className="onboard" aria-label="Первые шаги">
      <div className="onboardHead">
        <span className="onboardIcon" aria-hidden="true">
          <Sparkles size={16} />
        </span>
        <div>
          <b>Старт: {done} из {steps.length}</b>
          <span>Три шага — и вы в игре. Бонусы остаются на балансе, предметы не сгорают.</span>
        </div>
        <button className="iconBtn" onClick={dismiss} aria-label="Скрыть подсказку">
          <X size={15} />
        </button>
      </div>
      <ol className="onboardSteps">
        {steps.map((step) => (
          <li key={step.label} className={step.done ? 'isDone' : undefined}>
            <span aria-hidden="true">{step.done ? <Check size={13} /> : <Gift size={13} />}</span>
            {step.to && !step.done ? (
              <Link to={step.to}>{step.label}</Link>
            ) : (
              <span>{step.label}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

const ago = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return 'сейчас';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'сейчас';
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ч`;
};

const wearLine = (item: { name: string; wear: string; float: number }) =>
  `${/stattrak/i.test(item.name) ? 'ST · ' : ''}${item.wear} · ${Number(item.float || 0).toFixed(4)}`;

/** Живая лента прямо на витрине: деньги и дропы видно без перехода в профиль. */
function LiveWins() {
  const drops = useFeed(14);
  const best = drops.reduce((top, drop) => (drop.item.price > top ? drop.item.price : top), 0);
  if (drops.length === 0) return null;
  return (
    <section className="liveWins" aria-labelledby="live-wins-title">
      <div className="liveWinsHead">
        <div>
          <span className="liveWinsKicker">
            <i aria-hidden="true" /> в эфире
          </span>
          <h2 id="live-wins-title">Дропы за последние минуты</h2>
        </div>
        <span className="liveWinsBest">
          лучший в ленте <b>{money(best)}</b>
        </span>
      </div>
      <div className="liveWinsRail">
        {drops.map((drop) => (
          <article
            className="liveWin"
            key={drop.id}
            style={{ ['--tier' as string]: RARITY_TINT[drop.item.rarity] }}
          >
            <span className="liveWinTime">{ago(drop.at)}</span>
            <div className="liveWinArt">
              <img src={drop.item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            </div>
            <div className="liveWinCopy">
              <b title={drop.item.name}>{shortName(drop.item.name)}</b>
              <span>
                {drop.userName} · {drop.caseName}
              </span>
              <small>{wearLine(drop.item)}</small>
            </div>
            <span className="liveWinPrice">
              +{money(drop.item.price)}
              {drop.casePrice && drop.casePrice > 0 ? (
                <em>×{Math.max(0.1, Math.round((drop.item.price / drop.casePrice) * 10) / 10).toLocaleString('ru-RU')}</em>
              ) : null}
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}

/**
 * «Для вас» — не рекомендации из воздуха: баланс, последний кейс и лимит
 * берутся из профиля. Гость видит дешёвый старт, игрок — продолжение и
 * подборку, которая не съедает весь баланс за один клик.
 */
function ForYou({ cases }: { cases: CaseSummary[] }) {
  const { user } = useApp();
  if (cases.length === 0) return null;
  const history = user?.history ?? [];
  const lastOpen = history.find((entry) => entry.kind === 'open' && entry.caseId && entry.caseId !== 'daily');
  const lastCase = lastOpen?.caseId ? cases.find((item) => item.id === lastOpen.caseId) ?? null : null;
  const budget = user?.balance ?? 100;
  const target = Math.min(320, Math.max(45, Math.round(budget * 0.08)));
  const pool = cases
    .filter((item) => item.id !== lastCase?.id && item.price <= target * 1.8)
    .sort((a, b) => {
      const riskRank = (item: CaseSummary) => (item.risk?.level === 'low' ? 0 : item.risk?.level === 'mid' ? 1 : 2);
      return riskRank(a) - riskRank(b) || (b.topChance ?? 0) - (a.topChance ?? 0);
    });
  const picks = (pool.length >= 3 ? pool : [...cases].sort((a, b) => a.price - b.price)).slice(0, 3);
  const level = user ? levelProgress(user.xp) : null;
  const dailyReady = Boolean(user && !user.dailyClaimedAt);
  const firstGuarantee = Boolean(user && !user.firstCaseGuaranteeUsed && user.stats.opened === 0);

  return (
    <section className="forYou" aria-labelledby="for-you-title">
      <div className="forYouIntro">
        <span className="forYouKicker">{user ? 'под ваш баланс' : 'быстрый старт'}</span>
        <h2 id="for-you-title">{user ? 'Оптимальные кейсы на серию' : 'Стартовая тройка каталога'}</h2>
        <p>
          {user
            ? `На счету ${money(user.balance)} капель — подобрали кейсы до ${money(target)}, чтобы хватило на плотную серию открытий.`
            : 'Ровная волатильность, открытые шансы и билетная сетка 1–100 000 на каждом предмете.'}
        </p>
        {user && level ? (
          <div className="forYouMeta">
            <span>
              уровень <b>{level.level}</b>
            </span>
            <span>
              до следующего <b>{Math.max(0, level.nextAt - user.xp)} XP</b>
            </span>
            <span>
              открыто <b>{user.stats.opened}</b>
            </span>
          </div>
        ) : null}
        <div className="forYouActions">
          {lastCase ? (
            <Link className="btn btnSm" to={`/case/${lastCase.id}`}>
              Продолжить {shortName(lastCase.name)}
            </Link>
          ) : null}
          {dailyReady ? (
            <Link className="btn btnSm" to="/daily">
              <Gift size={14} /> забрать кейс дня
            </Link>
          ) : null}
          {firstGuarantee ? (
            <Link className="forYouGuarantee" to="/how">
              гарантия первого кейса
            </Link>
          ) : null}
        </div>
      </div>
      <div className="forYouCards">
        {picks.map((item, index) => (
          <Link
            className="forYouCard"
            key={item.id}
            to={`/case/${item.id}`}
            style={{ ['--accent' as string]: item.accent }}
          >
            <span className="forYouIndex">{String(index + 1).padStart(2, '0')}</span>
            <span className="forYouArt">
              <img src={item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            </span>
            <span className="forYouCopy">
              <b>{shortName(item.name)}</b>
              <small>
                топ {item.topChance ? percent(item.topChance) : '—'} · ×{item.risk?.multiplier ?? '—'}
              </small>
            </span>
            <span className="forYouPrice">{money(item.price)}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function Home() {
  const economy = useEconomy();
  // Единый переключатель «меньше движения»; стартовое значение учитывает систему, но выбор в настройках главнее.
  const { reduceMotion } = useApp();
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [fair, setFair] = useState<FairStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [favorites, setFavorites] = useState<string[]>(readFavorites);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [filters, setFilters] = useState(stateFromUrl);
  const { query, sort, minPrice, maxPrice, tag, risk } = filters;
  const setQuery = (value: string) => setFilters((prev) => ({ ...prev, query: value }));
  const setSort = (value: Sort) => setFilters((prev) => ({ ...prev, sort: value }));
  const setMinPrice = (value: string) => setFilters((prev) => ({ ...prev, minPrice: value }));
  const setMaxPrice = (value: string) => setFilters((prev) => ({ ...prev, maxPrice: value }));
  const setTag = (value: string) => setFilters((prev) => ({ ...prev, tag: value }));
  const setRisk = (value: RiskLevel | '') => setFilters((prev) => ({ ...prev, risk: value }));

  const toggleFavorite = (id: string) => {
    setFavorites((current) => {
      const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
      writeLocal(FAV_KEY, JSON.stringify(next));
      return next;
    });
  };

  // Фильтры живут в адресе: ссылку на подборку можно отправить другу, назад/вперёд работают.
  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (sort !== 'popular') params.set('sort', sort);
    if (minPrice) params.set('min', minPrice);
    if (maxPrice) params.set('max', maxPrice);
    if (tag) params.set('tag', tag);
    if (risk) params.set('risk', risk);
    const search = params.toString();
    if (window.location.pathname !== '/') return;
    if (window.location.search !== (search ? `?${search}` : '')) {
      window.history.replaceState({}, '', `/${search ? `?${search}` : ''}`);
    }
  }, [query, sort, minPrice, maxPrice, tag, risk]);

  useEffect(() => {
    const onPop = () => setFilters(stateFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    let alive = true;
    void api
      .get<{ cases: CaseSummary[] }>('/api/cases')
      .then((data) => {
        if (alive) setCases(data.cases);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void api
      .get<FairStats>('/api/fair/stats')
      .then((data) => {
        if (alive) setFair(data);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const ceiling = useMemo(() => Math.max(500, ...cases.map((item) => item.price)), [cases]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const from = Number(minPrice) || 0;
    const to = Number(maxPrice) || Number.POSITIVE_INFINITY;
    let list = cases.filter((item) => item.price >= from && item.price <= to);
    if (tag) list = list.filter((item) => item.tags?.includes(tag));
    if (risk) list = list.filter((item) => item.risk?.level === risk);
    if (onlyFavorites) list = list.filter((item) => favorites.includes(item.id));
    if (needle) list = list.filter((item) => item.name.toLowerCase().includes(needle));
    if (sort === 'cheap') list = [...list].sort((a, b) => a.price - b.price);
    if (sort === 'rich') list = [...list].sort((a, b) => b.topItem.price - a.topItem.price);
    if (sort === 'new') list = [...list].sort((a, b) => b.released.localeCompare(a.released));
    if (sort === 'risk') list = [...list].sort((a, b) => (a.risk?.multiplier ?? 999) - (b.risk?.multiplier ?? 999));
    return list;
  }, [cases, query, sort, minPrice, maxPrice, tag, risk, onlyFavorites, favorites]);

  const totalItems = cases.reduce((sum, item) => sum + item.items, 0);
  const featured = cases.find((item) => item.price <= 60) ?? cases[0] ?? null;
  const reset = () => {
    setFilters({ query: '', sort: 'popular', minPrice: '', maxPrice: '', tag: '', risk: '' });
    setOnlyFavorites(false);
  };

  return (
    <LazyMotion features={domAnimation}>
      <div className="container page home">
        <Onboarding />
        <section className="homeHero" aria-labelledby="catalog-title">
          <div className="homeHeroCopy">
            <span className="homeHeroTag">BUBS DROP · CS2 КЕЙСЫ И БАТТЛЫ</span>
            <h1 id="catalog-title">
              Кейсы CS2 с прозрачными шансами и выводом в Steam
            </h1>
            <p>
              {cases.length || 42} авторских и классических кейса, синхронные баттлы с режимом «Крейзи», апгрейд до
              ×50 и мгновенный выкуп любого дропа на баланс за {Math.round(economy.sellbackRate * 100)}%.
            </p>
            <div className="homeHeroActions">
              <a className="btn btnPrimary" href="#catalog">
                Смотреть кейсы
              </a>
              <Link className="btn" to="/battles">
                Войти в баттлы
              </Link>
              <Link className="btn" to="/daily">
                Кейс дня
              </Link>
            </div>
            <div className="homeHeroProof">
              <span>
                <b>{cases.length || 42}</b> кейса · {money(totalItems || 740)} скинов
              </span>
              <span>
                <b>{fair?.rtp ?? Math.round(economy.targetRtp * 100)}%</b> RTP · билеты 1–100 000
              </span>
              <span>
                <b>
                  {fair?.payout?.sample && fair.payout.medianHours !== null
                    ? `${fair.payout.medianHours} ч`
                    : `${Math.round(economy.sellbackRate * 100)}%`}
                </b>{' '}
                {fair?.payout?.sample ? 'медиана вывода в Steam' : 'выкуп дропа в 1 клик'}
              </span>
            </div>
          </div>

          <m.div
            className="heroCase"
            initial={reduceMotion ? false : { opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.2, 0.7, 0.1, 1] }}
            whileHover={reduceMotion ? undefined : { y: -5 }}
          >
            {featured ? (
              <>
                <div className="heroCaseTop">
                  <span>кейс на витрине</span>
                  <span className="heroCaseLive">
                    <i aria-hidden="true" /> доступен
                  </span>
                </div>
                <Link to={`/case/${featured.id}`} className="heroCaseArt" aria-label={`Открыть ${featured.name}`}>
                  <img src={featured.image} alt="" fetchPriority="high" decoding="async" />
                </Link>
                <div className="heroCaseInfo">
                  <div>
                    <b>{featured.name}</b>
                    <span>
                      топ · {featured.topItem.name} · {money(featured.topItem.price)}
                    </span>
                  </div>
                  <span className="heroCasePrice">
                    <DropGlyph size={12} /> {money(featured.price)}
                  </span>
                </div>
                <Link className="heroCaseCta" to={`/case/${featured.id}`}>
                  Открыть кейс <span aria-hidden="true">→</span>
                </Link>
              </>
            ) : (
              <div className="heroCaseSkeleton" aria-hidden="true" />
            )}
          </m.div>
        </section>

        <LiveWins />

        <ForYou cases={cases} />

      <section className="playModes" aria-label="Игровые режимы">
        <Link className="playMode playModeBattles" to="/battles">
          <img className="playModeArt" src="/art/modes/battles.jpg" alt="" loading="lazy" decoding="async" />
          <div className="playModeBody">
            <span className="playModeKicker">2–4 игрока · классика и крейзи</span>
            <b>Баттлы кейсов</b>
            <p>Открывайте один кейс синхронно — победитель забирает все скины стола.</p>
            <em>В лобби →</em>
          </div>
        </Link>
        <Link className="playMode playModeUpgrade" to="/upgrade">
          <img className="playModeArt" src="/art/modes/upgrade.jpg" alt="" loading="lazy" decoding="async" />
          <div className="playModeBody">
            <span className="playModeKicker">множитель ×1.5 – ×50</span>
            <b>Апгрейд скинов</b>
            <p>Ставьте до 4 дропов из инвентаря против дорогого ножа или перчаток с точным шансом.</p>
            <em>Выбрать цель →</em>
          </div>
        </Link>
        <Link className="playMode playModeCases" to="/contract">
          <img className="playModeArt" src="/art/modes/contract.jpg" alt="" loading="lazy" decoding="async" />
          <div className="playModeBody">
            <span className="playModeKicker">3–10 предметов</span>
            <b>Контракты</b>
            <p>Соберите мелкие дропы в один крупный скин с известной вилкой возврата.</p>
            <em>Собрать контракт →</em>
          </div>
        </Link>
        <Link className="playMode playModeGames" to="/games">
          <img className="playModeArt" src="/art/modes/mines.jpg" alt="" loading="lazy" decoding="async" />
          <div className="playModeBody">
            <span className="playModeKicker">мины · краш · плинко · колесо</span>
            <b>Быстрые режимы</b>
            <p>Раунды по 3 секунды на едином балансе с полным денежным разбором каждого хода.</p>
            <em>Открыть арену →</em>
          </div>
        </Link>
      </section>

      <section className="vaultBand" aria-labelledby="vault-title">
        <img className="vaultArt" src="/art/hero-vault.jpg" alt="" loading="lazy" decoding="async" />
        <div className="vaultCopy">
          <span className="vaultKicker">инвентарь и вывод</span>
          <h2 id="vault-title">Забирайте дроп в Steam или продавайте на баланс в один клик</h2>
          <p>
            Любой выигранный предмет хранится в вашем инвентаре с ценой рынка, float и квитанцией ролла. Мгновенная
            продажа возвращает {Math.round(economy.sellbackRate * 100)}% стоимости сразу на счёт, остальные скины
            уходят обменом по вашей трейд-ссылке.
          </p>
          <div className="vaultStats">
            <div>
              <b>{fair ? money(fair.inventoryValue) : '—'}</b>
              <span>в инвентарях игроков</span>
            </div>
            <div>
              <b>{fair ? money(fair.opens) : '—'}</b>
              <span>открытых кейсов</span>
            </div>
            <div>
              <b>{fair ? fair.players : '—'}</b>
              <span>игроков с дропами</span>
            </div>
          </div>
          <div className="vaultActions">
            <Link className="btn btnPrimary" to="/inventory">
              Открыть инвентарь
            </Link>
            <a className="vaultLink" href="#catalog">
              Выбрать кейс <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>
      </section>

      <section id="catalog" aria-label="Каталог кейсов">
        <div className="shelfTabs" role="tablist" aria-label="Подборки кейсов">
          <button
            role="tab"
            aria-selected={!minPrice && !maxPrice && !tag}
            onClick={() => {
              setMinPrice('');
              setMaxPrice('');
              setTag('');
            }}
          >
            Все кейсы <span>{cases.length}</span>
          </button>
          <button
            role="tab"
            aria-selected={!minPrice && maxPrice === '50'}
            onClick={() => {
              setMinPrice('');
              setMaxPrice('50');
              setTag('');
            }}
          >
            Стартовые <span>{cases.filter((item) => item.price <= 50).length}</span>
          </button>
          <button
            role="tab"
            aria-selected={minPrice === '50' && maxPrice === '100'}
            onClick={() => {
              setMinPrice('50');
              setMaxPrice('100');
              setTag('');
            }}
          >
            Средние <span>{cases.filter((item) => item.price > 50 && item.price <= 100).length}</span>
          </button>
          <button
            role="tab"
            aria-selected={minPrice === '100' && !maxPrice}
            onClick={() => {
              setMinPrice('100');
              setMaxPrice('');
              setTag('');
            }}
          >
            Премиум <span>{cases.filter((item) => item.price > 100).length}</span>
          </button>
          <button
            role="tab"
            aria-selected={onlyFavorites}
            onClick={() => setOnlyFavorites((value) => !value)}
          >
            Избранное{favorites.length > 0 ? ` · ${favorites.length}` : ''}
          </button>
        </div>

        <div className="collectionRail" role="group" aria-label="Подборки по оружию">
          <span className="collectionRailLabel">Оружие</span>
          {CASE_TAGS.map((entry) => {
            const count = cases.filter((item) => item.tags?.includes(entry.id)).length;
            if (!count) return null;
            return (
              <button
                key={entry.id}
                className={`collectionChip${tag === entry.id ? ' isOn' : ''}`}
                aria-pressed={tag === entry.id}
                onClick={() => setTag(tag === entry.id ? '' : entry.id)}
              >
                {entry.label} <span>{count}</span>
              </button>
            );
          })}
          {tag && (
            <button className="collectionClear" onClick={() => setTag('')}>
              Сбросить
            </button>
          )}
        </div>

        <div className="collectionRail riskRail" role="group" aria-label="Фильтр по риску">
          <span className="collectionRailLabel">Риск</span>
          {RISK_FILTERS.map((entry) => {
            const count = cases.filter((item) => item.risk?.level === entry.id).length;
            if (!count) return null;
            return (
              <button
                key={entry.id}
                className={`collectionChip riskChip is-${entry.id}${risk === entry.id ? ' isOn' : ''}`}
                aria-pressed={risk === entry.id}
                title={entry.hint}
                onClick={() => setRisk(risk === entry.id ? '' : entry.id)}
              >
                {entry.label} <span>{count}</span>
              </button>
            );
          })}
          {risk && (
            <button className="collectionClear" onClick={() => setRisk('')}>
              Сбросить
            </button>
          )}
        </div>

        <div className="catalogBar">
          <label className="searchField">
            <Search size={16} aria-hidden="true" />
            <span className="visually-hidden">Поиск кейса по названию</span>
            <input
              type="search"
              placeholder="Поиск по названию"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button className="searchClear" onClick={() => setQuery('')} aria-label="Очистить поиск">
                <X size={14} />
              </button>
            )}
          </label>

          <div className="priceInputs">
            <label>
              <span className="visually-hidden">Цена от</span>
              <input
                type="number"
                min={0}
                placeholder="от"
                value={minPrice}
                onChange={(event) => setMinPrice(event.target.value)}
              />
            </label>
            <span aria-hidden="true">—</span>
            <label>
              <span className="visually-hidden">Цена до</span>
              <input
                type="number"
                min={0}
                placeholder="до"
                value={maxPrice}
                onChange={(event) => setMaxPrice(event.target.value)}
              />
            </label>
          </div>

          <label className="rangeField">
            <span className="visually-hidden">Максимальная цена</span>
            <input
              type="range"
              min={0}
              max={Math.ceil(ceiling / 100) * 100}
              step={100}
              value={Number(maxPrice) || Math.ceil(ceiling / 100) * 100}
              onChange={(event) => setMaxPrice(event.target.value)}
            />
            <small>до {money(Number(maxPrice) || Math.ceil(ceiling / 100) * 100)}</small>
          </label>

          <div className="segmented" role="group" aria-label="Сортировка кейсов">
            {SORTS.map((item) => (
              <button key={item.key} aria-pressed={sort === item.key} onClick={() => setSort(item.key)}>
                {item.label}
              </button>
            ))}
          </div>

          <button
            className={`btn btnSm catalogFav${onlyFavorites ? ' isOn' : ''}`}
            aria-pressed={onlyFavorites}
            onClick={() => setOnlyFavorites((value) => !value)}
          >
            <Heart size={13} fill={onlyFavorites ? 'currentColor' : 'none'} aria-hidden="true" />
            Избранное{favorites.length > 0 ? ` · ${favorites.length}` : ''}
          </button>

          <button className="btn btnSm catalogReset" onClick={reset}>
            Сбросить
          </button>
        </div>

        <div className="catalogMeta">
          <span>
            {loading ? 'Загружаем каталог…' : `${visible.length} ${visible.length === 1 ? 'кейс' : 'кейсов'}`}
          </span>
          <span className="catalogHint">цена фиксированная · состав и правила внутри</span>
        </div>

        <div className="caseGrid">
          {loading
            ? Array.from({ length: 10 }).map((_, index) => <div className="skeletonRow" key={index} />)
            : visible.map((item, index) => (
                <CaseCard
                  key={item.id}
                  item={item}
                  wide={index === 2 && !query && !onlyFavorites}
                  favorite={favorites.includes(item.id)}
                  onToggleFavorite={toggleFavorite}
                />
              ))}
        </div>

        {!loading && visible.length === 0 && (
          <div className="empty">
            <h2>{onlyFavorites ? 'В избранном пусто' : 'Ничего не нашлось'}</h2>
            <p>
              {onlyFavorites
                ? 'Нажмите на сердечко у кейса — он появится здесь и переживёт перезагрузку страницы.'
                : 'Попробуйте другое название или расширьте диапазон цены.'}
            </p>
            <button className="btn btnSm" onClick={reset}>
              Сбросить фильтры
            </button>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="how-title">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">Механика</span>
            <h2 className="sectionTitle" id="how-title">
              От кейса до инвентаря
            </h2>
          </div>
          <p className="sectionNote">
            Между нажатием и дропом — шесть секунд рулетки. Предмет сразу падает в инвентарь.
          </p>
        </div>
        <div className="steps">
          <article className="step">
            <span className="stepNum">01</span>
            <h3>Смотрите содержимое</h3>
            <p>
              В кейсе — реальные скины. Состав, цена и шанс топ-дропа — на карточке кейса.
            </p>
          </article>
          <article className="step">
            <span className="stepNum">02</span>
            <h3>Открываете кейс</h3>
            <p>
              Рулетка показывает уже готовый дроп, а не решает исход на экране. Хеш и nonce сохраняются в профиле.
            </p>
          </article>
          <article className="step">
            <span className="stepNum">03</span>
            <h3>Забираете или продаёте</h3>
            <p>
              Скин остаётся в инвентаре или уходит на баланс за {Math.round(economy.sellbackRate * 100)}% цены. Вывод в Steam — по
              трейд-ссылке, со статусом каждой заявки.
            </p>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="fair-title">
        <div className="trustStrip">
          <div>
            <span className="eyebrow">Правила</span>
            <h2 className="sectionTitle" id="fair-title">
              Понятно до первого клика
            </h2>
            <p>
              Цена, состав и шансы — на странице каждого кейса. История дропов и проверка сидов доступны в профиле.
            </p>
            <Link className="btn btnSm" to="/fair">
              Правила и вероятности
            </Link>
          </div>
          <ul className="trustList">
            <li>
              <b>Цена без сюрпризов</b>
              <span>Фиксированная стоимость кейса, доплат на финальном шаге нет.</span>
            </li>
            <li>
              <b>Дроп считает сервер</b>
              <span>Анимация показывает готовый результат, а не выбирает его.</span>
            </li>
            <li>
              <b>Баланс и инвентарь</b>
              <span>Продажа в один клик, вывод — по трейд-ссылке со статусом заявки.</span>
            </li>
          </ul>
        </div>
      </section>
      </div>
    </LazyMotion>
  );
}
