import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { CaseSummary } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { money, RARITY_TINT } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';

type Sort = 'popular' | 'cheap' | 'rich' | 'new';

const SORTS: { key: Sort; label: string }[] = [
  { key: 'popular', label: 'По умолчанию' },
  { key: 'cheap', label: 'Дешевле' },
  { key: 'rich', label: 'Дороже' },
  { key: 'new', label: 'Новые' },
];

function CaseCard({ item, featured }: { item: CaseSummary; featured: boolean }) {
  return (
    <Link
      to={`/case/${item.id}`}
      className={`caseCard${featured ? ' caseCardFeatured' : ''}`}
      style={{ ['--accent' as string]: item.accent }}
      aria-label={`${item.name}: открыть за ${money(item.price)} рублей`}
    >
      <span className="caseCardTop">топ {money(item.topItem.price)} ₽</span>
      <div className="caseArt">
        <img src={item.image} alt={item.name} loading={featured ? 'eager' : 'lazy'} referrerPolicy="no-referrer" />
      </div>
      <span className="caseName">{item.name}</span>
      <div className="caseFoot">
        <span className="casePrice">
          {money(item.price)}
          <span>₽</span>
        </span>
        <span className="caseItems">{item.items} предм.</span>
      </div>
    </Link>
  );
}

export function Home() {
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('popular');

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

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let list = needle ? cases.filter((item) => item.name.toLowerCase().includes(needle)) : [...cases];
    if (sort === 'cheap') list.sort((a, b) => a.price - b.price);
    if (sort === 'rich') list.sort((a, b) => b.topItem.price - a.topItem.price);
    if (sort === 'new') list.sort((a, b) => b.released.localeCompare(a.released));
    return list;
  }, [cases, query, sort]);

  const totalItems = cases.reduce((sum, item) => sum + item.items, 0);

  return (
    <>
      <section className="container hero">
        <div className="heroCopy">
          <span className="heroKicker">
            <span className="dot" aria-hidden="true" />
            демо · counter-strike 2
          </span>
          <h1 className="heroTitle">
            Скины из
            <br />
            кейсов
            <span>CS2</span>
          </h1>
          <p className="heroLead">
            Официальные шансы Valve, проверяемый дроп и мгновенная продажа. Цены и вероятности видны до открытия,
            а результат можно пересчитать по сидам.
          </p>
          <div className="heroActions">
            <a className="btn btnPrimary" href="#catalog">
              Выбрать кейс
            </a>
            <Link className="btn" to="/how">
              Как это работает
            </Link>
          </div>
          <div className="heroFacts">
            <div className="fact">
              <b>{cases.length || '—'}</b>
              <span>кейсов в каталоге</span>
            </div>
            <div className="fact">
              <b>{totalItems ? totalItems.toLocaleString('ru-RU') : '—'}</b>
              <span>предметов внутри</span>
            </div>
            <div className="fact">
              <b>0,26%</b>
              <span>шанс на ★ предмет</span>
            </div>
          </div>
        </div>

        <div className="heroArt">
          <img src="/art/mascot.png" alt="Бабс — героиня BUBS DROP — рядом с открытым кейсом" fetchPriority="high" />
          <span className="sticker">проверяемый дроп</span>
          <span className="sticker stickerSecond">18+ · без реальных ставок</span>
        </div>
      </section>

      <section className="container section" id="catalog" aria-labelledby="catalog-title">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">Каталог</span>
            <h2 className="sectionTitle" id="catalog-title">
              Все кейсы CS2
            </h2>
          </div>
          <p className="sectionNote">
            Цена кейса фиксированная, содержимое — только реальные предметы из этого кейса в игре.
          </p>
        </div>

        <div className="catalogBar">
          <label className="searchField">
            <Search size={16} aria-hidden="true" />
            <span className="visually-hidden">Поиск кейса по названию</span>
            <input
              type="search"
              placeholder="Найти кейс"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="segmented" role="group" aria-label="Сортировка кейсов">
            {SORTS.map((item) => (
              <button key={item.key} aria-pressed={sort === item.key} onClick={() => setSort(item.key)}>
                {item.label}
              </button>
            ))}
          </div>
          <span className="catalogCount">
            {loading ? 'загружаем…' : `${visible.length} из ${cases.length}`}
          </span>
        </div>

        <div className="caseGrid">
          {loading
            ? Array.from({ length: 8 }).map((_, index) => <div className="skeletonRow" key={index} />)
            : visible.map((item, index) => (
                <CaseCard key={item.id} item={item} featured={index === 0 && !query && sort === 'popular'} />
              ))}
        </div>

        {!loading && visible.length === 0 && (
          <div className="empty">
            <h2>Ничего не нашлось</h2>
            <p>Попробуйте другое название — например, «Chroma» или «Kilowatt».</p>
            <button className="btn btnSm" onClick={() => setQuery('')}>
              Сбросить поиск
            </button>
          </div>
        )}
      </section>

      <section className="container section" aria-labelledby="how-title">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">Механика</span>
            <h2 className="sectionTitle" id="how-title">
              От кейса до инвентаря
            </h2>
          </div>
          <p className="sectionNote">
            Никаких скрытых шагов: вы видите цену, шансы и результат. Между нажатием и дропом — шесть секунд рулетки.
          </p>
        </div>
        <div className="steps">
          <article className="step">
            <span className="stepNum">01</span>
            <h3>Смотрите содержимое</h3>
            <p>
              В каждом кейсе — реальный пул предметов с шансами по редкости и текущей ценой. Ожидаемая стоимость
              и преимущество площадки тоже открыты.
            </p>
          </article>
          <article className="step">
            <span className="stepNum">02</span>
            <h3>Открываете кейс</h3>
            <p>
              Сервер бросает кубик по вашему клиентскому сиду и хешу серверного. Рулетка только показывает уже
              посчитанный результат — подкрутить её из браузера нельзя.
            </p>
          </article>
          <article className="step">
            <span className="stepNum">03</span>
            <h3>Забираете или продаёте</h3>
            <p>
              Скин остаётся в инвентаре или уходит на баланс за 90% цены. Вывод в Steam подключим вместе с
              трейд-ботом — он помечен в плане работ.
            </p>
          </article>
        </div>
      </section>

      <section className="container section" aria-labelledby="fair-title">
        <div className="panel" style={{ display: 'grid', gap: '0.9rem' }}>
          <div>
            <span className="eyebrow">Честность</span>
            <h2 className="sectionTitle" id="fair-title" style={{ marginBlock: '0.3rem 0.5rem' }}>
              Дроп можно проверить
            </h2>
          </div>
          <p style={{ color: 'var(--muted)', maxWidth: '66ch' }}>
            До открытия вы видите хеш серверного сида. После ротации сида сервер раскрывает его целиком — и любой
            может пересчитать HMAC-SHA256 и убедиться, что предмет выпал именно из этого ролла.
          </p>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <Link className="btn btnSm" to="/fair">
              Открыть проверку сидов
            </Link>
            <span
              className="fairStrip"
              style={{ margin: 0, background: 'rgb(95 242 224 / 0.05)' }}
              aria-hidden="true"
            >
              <span
                className="swatch"
                style={{ ['--tier' as string]: RARITY_TINT.Extraordinary, width: 8, height: 8 }}
              />
              0,26% на ★ предмет · 79,92% на армейское · 3,20% на засекреченное
            </span>
          </div>
        </div>
      </section>
    </>
  );
}
