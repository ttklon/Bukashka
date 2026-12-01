import { useEffect, useMemo, useState } from 'react';
import { LazyMotion, domAnimation, m, useReducedMotion } from 'motion/react';
import { Check, Gift, Heart, Search, Sparkles, X } from 'lucide-react';
import type { CaseSummary } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { DropGlyph } from '../components/Coins.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { partnerPercent } from '../../shared/partner.ts';
import { CASE_TAGS } from '../../shared/case-tags.ts';
import { readLocal, writeLocal } from '../lib/storage.ts';

type Sort = 'popular' | 'cheap' | 'rich' | 'new';

const SORTS: { key: Sort; label: string }[] = [
  { key: 'popular', label: 'Все' },
  { key: 'cheap', label: 'Дешевле' },
  { key: 'rich', label: 'Дороже' },
  { key: 'new', label: 'Новые' },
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
    <m.div
      className="caseCardWrap"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0.7, 0.1, 1] }}
    >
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
    </m.div>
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
  return {
    query: params.get('q') ?? '',
    sort: (SORTS.some((item) => item.key === sort) ? sort : 'popular') as Sort,
    minPrice: params.get('min') ?? '',
    maxPrice: params.get('max') ?? '',
    tag: CASE_TAGS.some((item) => item.id === tag) ? tag! : '',
  };
}

/**
 * Первые шаги нового игрока: 18+, бонус, первый кейс, инвентарь. Полоса исчезает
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
    { label: 'Подтвердить 18+', done: Boolean(user.ageConfirmedAt), to: null },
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
          <span>Четыре шага — и вы в игре. Ничего не сгорает, бонусы остаются на балансе.</span>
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

export function Home() {
  const economy = useEconomy();
  const reduceMotion = useReducedMotion();
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [favorites, setFavorites] = useState<string[]>(readFavorites);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [filters, setFilters] = useState(stateFromUrl);
  const { query, sort, minPrice, maxPrice, tag } = filters;
  const setQuery = (value: string) => setFilters((prev) => ({ ...prev, query: value }));
  const setSort = (value: Sort) => setFilters((prev) => ({ ...prev, sort: value }));
  const setMinPrice = (value: string) => setFilters((prev) => ({ ...prev, minPrice: value }));
  const setMaxPrice = (value: string) => setFilters((prev) => ({ ...prev, maxPrice: value }));
  const setTag = (value: string) => setFilters((prev) => ({ ...prev, tag: value }));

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
    const search = params.toString();
    if (window.location.pathname !== '/') return;
    if (window.location.search !== (search ? `?${search}` : '')) {
      window.history.replaceState({}, '', `/${search ? `?${search}` : ''}`);
    }
  }, [query, sort, minPrice, maxPrice, tag]);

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

  const ceiling = useMemo(() => Math.max(500, ...cases.map((item) => item.price)), [cases]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const from = Number(minPrice) || 0;
    const to = Number(maxPrice) || Number.POSITIVE_INFINITY;
    let list = cases.filter((item) => item.price >= from && item.price <= to);
    if (tag) list = list.filter((item) => item.tags?.includes(tag));
    if (onlyFavorites) list = list.filter((item) => favorites.includes(item.id));
    if (needle) list = list.filter((item) => item.name.toLowerCase().includes(needle));
    if (sort === 'cheap') list = [...list].sort((a, b) => a.price - b.price);
    if (sort === 'rich') list = [...list].sort((a, b) => b.topItem.price - a.topItem.price);
    if (sort === 'new') list = [...list].sort((a, b) => b.released.localeCompare(a.released));
    return list;
  }, [cases, query, sort, minPrice, maxPrice, tag, onlyFavorites, favorites]);

  const totalItems = cases.reduce((sum, item) => sum + item.items, 0);
  const featured = cases.find((item) => item.price <= 60) ?? cases[0] ?? null;
  const reset = () => {
    setFilters({ query: '', sort: 'popular', minPrice: '', maxPrice: '', tag: '' });
    setOnlyFavorites(false);
  };

  return (
    <LazyMotion features={domAnimation}>
      <div className="container page home">
        <Onboarding />
        <section className="homeHero" aria-labelledby="catalog-title">
          <div className="homeHeroCopy">
            <span className="homeHeroTag">BUBS DROP · CS2</span>
            <h1 id="catalog-title">
              Открой кейс.
              <br />
              <em>Забери скин.</em>
            </h1>
            <p>
              Скины из Counter-Strike 2, понятный состав и правила до открытия. Дроп считает сервер — вы видите
              результат, а не обещание.
            </p>
            <div className="homeHeroActions">
              <a className="btn btnPrimary" href="#catalog">
                Выбрать кейс
              </a>
              <Link className="btn" to="/fair">
                Как считается дроп
              </Link>
            </div>
            <div className="homeHeroProof">
              <span>
                <b>{cases.length || '—'}</b> кейсов
              </span>
              <span>
                <b>{Math.round(economy.targetRtp * 100)}%</b> возврат игрокам
              </span>
              <span>
                <b>{economy.firstCaseGuaranteePercent}%</b> возврат первого кейса
              </span>
              <span>
                <b>1 клик</b> продажа на баланс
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

      <section className="playModes" aria-label="Во что играть">
        <a className="playMode playModeCases" href="#catalog">
          <span className="playModeKicker">01 · кейсы</span>
          <b>Открывай кейсы</b>
          <p>{cases.length || 42} наборов: от дешёвых до ножей. Состав и цена видны до клика.</p>
          <em>Смотреть каталог</em>
        </a>
        <Link className="playMode playModeBattles" to="/battles">
          <span className="playModeKicker">02 · баттлы</span>
          <b>Один кейс на всех</b>
          <p>2–4 игрока, общий банк, победитель забирает скины.</p>
          <em>Собрать лобби</em>
        </Link>
        <Link className="playMode playModeUpgrade" to="/upgrade">
          <span className="playModeKicker">03 · апгрейд</span>
          <b>Меняй на дороже</b>
          <p>До четырёх скинов, видимый шанс и множитель до запуска.</p>
          <em>Собрать набор</em>
        </Link>
        <Link className="playMode playModeGames" to="/games">
          <span className="playModeKicker">04 · мини-игры</span>
          <b>Быстрые раунды</b>
          <p>Мины, плинко, кости, краш и колесо — без длинных сессий.</p>
          <em>Выбрать игру</em>
        </Link>
      </section>

      <nav className="quickRail" aria-label="Все режимы">
        <span className="quickRailLabel">ещё</span>
        <Link to="/mines">Мины</Link>
        <Link to="/plinko">Плинко</Link>
        <Link to="/dice">Кости</Link>
        <Link to="/crash">Краш</Link>
        <Link to="/wheel">Колесо</Link>
        <Link to="/daily">Кейс дня</Link>
        <Link to="/bonus">Бонусы</Link>
        <Link to="/race">Гонка</Link>
        <Link to="/vip">VIP</Link>
        <Link to="/partners">Партнёрам</Link>
        <Link to="/stream">Стримерам</Link>
      </nav>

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
            Между нажатием и дропом — шесть секунд рулетки. Результат известен серверу до начала анимации.
          </p>
        </div>
        <div className="steps">
          <article className="step">
            <span className="stepNum">01</span>
            <h3>Смотрите содержимое</h3>
            <p>
              В кейсе — реальные скины. Состав, цена и правила видны до открытия, без скрытых условий.
            </p>
          </article>
          <article className="step">
            <span className="stepNum">02</span>
            <h3>Открываете кейс</h3>
            <p>
              Результат определяет сервер в момент открытия. Рулетка показывает уже готовый дроп — в браузере ничего
              не подкручивается.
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
              Цена, состав и правила есть на странице каждого кейса. Результат считает сервер, история дропов и проверка
              сидов доступны в профиле — без мелкого шрифта.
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
