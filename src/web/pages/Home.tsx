import { useEffect, useMemo, useState } from 'react';
import { Check, Gift, Heart, Search, Sparkles, X } from 'lucide-react';
import type { CaseSummary } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { DropGlyph } from '../components/Coins.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { partnerPercent } from '../../shared/partner.ts';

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
    const raw = JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((value) => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

function stateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const sort = params.get('sort');
  return {
    query: params.get('q') ?? '',
    sort: (SORTS.some((item) => item.key === sort) ? sort : 'popular') as Sort,
    minPrice: params.get('min') ?? '',
    maxPrice: params.get('max') ?? '',
  };
}

/**
 * Первые шаги нового игрока: 18+, бонус, первый кейс, инвентарь. Полоса исчезает
 * сама после прохождения или по кнопке; состояние «скрыто» хранится локально,
 * а прогресс считается по серверным полям профиля, а не по кликам в браузере.
 */
function Onboarding() {
  const { user } = useApp();
  const [hidden, setHidden] = useState(() =>
    Boolean(user && localStorage.getItem(`bubs:onboarding:${user.id}`) === 'done'),
  );
  if (!user || hidden) return null;

  const steps = [
    { label: 'Подтвердить 18+', done: Boolean(user.ageConfirmedAt), to: null },
    { label: 'Забрать каплю дня', done: Boolean(user.dailyClaimedAt), to: '/bonus' },
    { label: 'Открыть первый кейс', done: user.stats.opened > 0, to: '/' },
    { label: 'Заглянуть в инвентарь', done: user.inventory.length > 0, to: '/inventory' },
  ];
  const done = steps.filter((step) => step.done).length;
  if (done === steps.length) return null;

  const dismiss = () => {
    localStorage.setItem(`bubs:onboarding:${user.id}`, 'done');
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
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [favorites, setFavorites] = useState<string[]>(readFavorites);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [filters, setFilters] = useState(stateFromUrl);
  const { query, sort, minPrice, maxPrice } = filters;
  const setQuery = (value: string) => setFilters((prev) => ({ ...prev, query: value }));
  const setSort = (value: Sort) => setFilters((prev) => ({ ...prev, sort: value }));
  const setMinPrice = (value: string) => setFilters((prev) => ({ ...prev, minPrice: value }));
  const setMaxPrice = (value: string) => setFilters((prev) => ({ ...prev, maxPrice: value }));

  const toggleFavorite = (id: string) => {
    setFavorites((current) => {
      const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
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
    const search = params.toString();
    if (window.location.pathname !== '/') return;
    if (window.location.search !== (search ? `?${search}` : '')) {
      window.history.replaceState({}, '', `/${search ? `?${search}` : ''}`);
    }
  }, [query, sort, minPrice, maxPrice]);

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
    if (onlyFavorites) list = list.filter((item) => favorites.includes(item.id));
    if (needle) list = list.filter((item) => item.name.toLowerCase().includes(needle));
    if (sort === 'cheap') list = [...list].sort((a, b) => a.price - b.price);
    if (sort === 'rich') list = [...list].sort((a, b) => b.topItem.price - a.topItem.price);
    if (sort === 'new') list = [...list].sort((a, b) => b.released.localeCompare(a.released));
    return list;
  }, [cases, query, sort, minPrice, maxPrice, onlyFavorites, favorites]);

  const totalItems = cases.reduce((sum, item) => sum + item.items, 0);
  const reset = () => {
    setFilters({ query: '', sort: 'popular', minPrice: '', maxPrice: '' });
    setOnlyFavorites(false);
  };

  return (
    <div className="container page home">
      <Onboarding />
      <section className="banner" aria-labelledby="catalog-title">
        <div className="bannerCopy">
          <span className="bannerTag">Counter-Strike 2</span>
          <h1 id="catalog-title">
            Кейсы <em>CS2</em>
          </h1>
          <p>
            Официальные шансы Valve, проверяемый дроп и мгновенная продажа. Цена и содержимое видны до открытия,
            результат считается на сервере.
          </p>
          <div className="bannerActions">
            <a className="btn btnPrimary" href="#catalog">
              Открыть кейс
            </a>
            <Link className="btn" to="/fair">
              Как проверяем дроп
            </Link>
          </div>
          <div className="bannerStats">
            <span>
              <b>{cases.length || '—'}</b> кейсов
            </span>
            <span>
              <b>{totalItems ? totalItems.toLocaleString('ru-RU') : '—'}</b> предметов
            </span>
            <span>
              <b>0,26%</b> на ★
            </span>
          </div>
        </div>
        <div className="bannerArt" aria-hidden="true">
          <img src="/art/mascot.png" alt="" fetchPriority="high" />
          <span className="bannerSticker">проверяемый дроп</span>
        </div>
      </section>

      <section className="modeRail" aria-label="Режимы">
        <Link className="modeCard modeCardMain" to="/upgrade">
          <span className="modeKicker">апгрейд</span>
          <b>Обменять несколько скинов на один дорогой</b>
          <p>До четырёх предметов, шанс и множитель видны до запуска, ролл считает сервер.</p>
          <span className="modeCta">Собрать набор</span>
        </Link>
        <Link className="modeCard modeCardMines" to="/mines">
          <span className="modeKicker">мины</span>
          <b>Поле 5×5 и выплата в один клик</b>
          <p>Открывайте клетки, забирайте до финала. Множитель и RTP видны до старта.</p>
          <span className="modeCta">Открыть поле</span>
        </Link>
        <Link className="modeCard modeCardPlinko" to="/plinko">
          <span className="modeKicker">плинко</span>
          <b>Шарик, 12 рядов и 13 слотов</b>
          <p>Три уровня риска, честная монета на каждом шаге и мгновенная выплата.</p>
          <span className="modeCta">Бросить шарик</span>
        </Link>
        <Link className="modeCard modeCardDice" to="/dice">
          <span className="modeKicker">кости</span>
          <b>Шанс и множитель под контролем</b>
          <p>Выберите, что выпадет — меньше или больше. Низкий шанс платит больше.</p>
          <span className="modeCta">Бросить кость</span>
        </Link>
        <Link className="modeCard modeCardCrash" to="/crash">
          <span className="modeKicker">краш</span>
          <b>Множитель растёт — заберите вовремя</b>
          <p>Авто-кэшаут, график и раскрытие сида после раунда. Прогноз честности в один клик.</p>
          <span className="modeCta">В раунд</span>
        </Link>
        <Link className="modeCard modeCardWheel" to="/wheel">
          <span className="modeKicker">колесо</span>
          <b>Восемь секторов, один спин</b>
          <p>Ширина сектора — это шанс. От «мимо» до ×10, выплата сразу и проверяемый HMAC-ролл.</p>
          <span className="modeCta">Крутить</span>
        </Link>
        <Link className="modeCard modeCardDaily" to="/daily">
          <span className="modeKicker">кейс дня</span>
          <b>Один бесплатный кейс в сутки</b>
          <p>После депозита и оборота — предмет без списания баланса. EV ограничен, условия видны заранее.</p>
          <span className="modeCta">Открыть кейс</span>
        </Link>
        <Link className="modeCard" to="/bonus">
          <span className="modeKicker">бонусы</span>
          <b>Капля дня</b>
          <p>Ежедневные капли и промокоды без условий по депозиту.</p>
          <span className="modeCta">Забрать</span>
        </Link>
        <Link className="modeCard modeCardBattles" to="/battles">
          <span className="modeKicker">баттлы</span>
          <b>Один кейс — победитель забирает всё</b>
          <p>Лобби на 2–4 игрока, приватные комнаты и живые зрители. Сид раскрывается после финала.</p>
          <span className="modeCta">Собрать лобби</span>
        </Link>
        <Link className="modeCard modeCardRace" to="/race">
          <span className="modeKicker">гонка недели</span>
          <b>Фонд за оборот</b>
          <p>Доля маржи недели — первым трём игрокам. Фонд растёт в реальном времени.</p>
          <span className="modeCta">Смотреть таблицу</span>
        </Link>
        <Link className="modeCard modeCardVip" to="/vip">
          <span className="modeKicker">vip-клуб</span>
          <b>Статус за пополнения</b>
          <p>Рейкбек и капля дня растут с каждым уровнем. Без подписки, квестов и сгорающих статусов.</p>
          <span className="modeCta">Открыть клуб</span>
        </Link>
        <Link className="modeCard modeCardPartners" to="/partners">
          <span className="modeKicker">партнёрам</span>
          <b>{partnerPercent(economy.referralPercent, 0)}–{partnerPercent(economy.referralPercent, 20)} % с первого депозита</b>
          <p>UTM-ссылка, воронка по каналам и автоматические комиссии в леджере.</p>
          <span className="modeCta">Открыть дашборд</span>
        </Link>
        <Link className="modeCard modeCardStreamers" to="/stream">
          <span className="modeKicker">стримерам</span>
          <b>Живые дропы в OBS</b>
          <p>Прозрачная плашка с реальными открытиями, без плагинов и чтения игры. URL собирается за минуту.</p>
          <span className="modeCta">Собрать оверлей</span>
        </Link>
      </section>

      <section id="catalog" aria-label="Каталог кейсов">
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
          <span className="catalogHint">цена фиксированная · шансы внутри кейса</span>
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
              В кейсе — реальные предметы с шансами по редкости и ценой Steam. Ожидаемая стоимость и маржа открыты.
            </p>
          </article>
          <article className="step">
            <span className="stepNum">02</span>
            <h3>Открываете кейс</h3>
            <p>
              Сервер бросает кубик по вашему клиентскому сиду и хешу серверного. Рулетка показывает уже посчитанный
              результат.
            </p>
          </article>
          <article className="step">
            <span className="stepNum">03</span>
            <h3>Забираете или продаёте</h3>
            <p>
              Скин остаётся в инвентаре или уходит на баланс за {Math.round(economy.sellbackRate * 100)}% цены. Вывод в Steam подключим вместе с
              трейд-ботом.
            </p>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="fair-title">
        <div className="honesty">
          <div>
            <span className="eyebrow">Честность</span>
            <h2 className="sectionTitle" id="fair-title">
              Дроп можно проверить
            </h2>
            <p>
              До открытия вы видите хеш серверного сида. После ротации сервер раскрывает его целиком — и любой может
              пересчитать HMAC-SHA256 и убедиться, что предмет выпал именно из этого ролла.
            </p>
            <Link className="btn btnSm" to="/fair">
              Открыть проверку сидов
            </Link>
          </div>
          <dl className="oddsTable">
            <div>
              <dt>Армейское</dt>
              <dd>79,92%</dd>
            </div>
            <div>
              <dt>Запрещённое</dt>
              <dd>15,98%</dd>
            </div>
            <div>
              <dt>Засекреченное</dt>
              <dd>3,20%</dd>
            </div>
            <div>
              <dt>Тайное</dt>
              <dd>0,64%</dd>
            </div>
            <div>
              <dt>★ редкое</dt>
              <dd>0,26%</dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}
