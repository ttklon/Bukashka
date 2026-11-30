import { useCallback, useEffect, useState } from 'react';
import { Crown, Flame, Sparkles } from 'lucide-react';
import type { Item } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { money, RARITY_RU, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';

interface TopDrop {
  uid: string;
  userName: string;
  avatar: string;
  item: Item;
  caseId: string;
  caseName: string;
  at: string;
  value: number;
}

interface LeaderboardPayload {
  days: number;
  drops: number;
  value: number;
  top: TopDrop[];
  updatedAt: string;
}

const RANGES = [
  { days: 1, label: 'Сутки' },
  { days: 7, label: 'Неделя' },
  { days: 30, label: 'Месяц' },
];

const when = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function Owner({ drop }: { drop: TopDrop }) {
  return (
    <span className="topOwner">
      <span className={`topAvatar${drop.avatar ? ' topAvatarImage' : ''}`} aria-hidden="true">
        {drop.avatar ? <img loading="lazy" decoding="async" src={drop.avatar} alt="" referrerPolicy="no-referrer" /> : (drop.userName[0] ?? 'B').toUpperCase()}
      </span>
      {drop.userName}
    </span>
  );
}

export function Top() {
  const { user } = useApp();
  const [days, setDays] = useState(7);
  const [data, setData] = useState<LeaderboardPayload | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async (span: number) => {
    setError(false);
    try {
      setData(await api.get<LeaderboardPayload>(`/api/leaderboard?days=${span}`));
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load(days);
  }, [days, load]);

  const podium = data?.top.slice(0, 3) ?? [];
  const rest = data?.top.slice(3) ?? [];

  return (
    <div className="container page topPage">
      <section className="topHero">
        <div>
          <span className="eyebrow">
            <Flame size={14} /> Топ дропов
          </span>
          <h1>Кто выбил больше всех</h1>
          <p>
            Реальные предметы реальных игроков. В топ попадают только скины, которые сейчас лежат в инвентаре:
            продал или вывел — дроп исчезает. Накрутить нельзя, потому что каждая карточка ведёт на страницу
            предмета с его ценой и владельцем.
          </p>
        </div>
        <div className="topHeroStats">
          <div>
            <span>Дропов за период</span>
            <b>{data ? data.drops : '—'}</b>
          </div>
          <div>
            <span>Суммарно</span>
            <b>{data ? `${money(data.value)} ₽` : '—'}</b>
          </div>
          <div>
            <span>Обновлено</span>
            <b className="topUpdated">{data ? new Date(data.updatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '—'}</b>
          </div>
        </div>
      </section>

      <div className="topToolbar">
        <div className="topRanges" role="group" aria-label="Период">
          {RANGES.map((range) => (
            <button
              key={range.days}
              className={`chip${days === range.days ? ' isOn' : ''}`}
              aria-pressed={days === range.days}
              onClick={() => setDays(range.days)}
            >
              {range.label}
            </button>
          ))}
        </div>
        <Link className="topHint" to="/fair">
          как проверяется честность
        </Link>
      </div>

      {error && (
        <div className="empty">
          <h2>Не удалось загрузить топ</h2>
          <p>Сервер не ответил. Обновите страницу — данные считаются заново каждый запрос.</p>
        </div>
      )}

      {!error && data && data.top.length === 0 && (
        <div className="empty topEmpty">
          <Sparkles size={26} />
          <h2>Пока пусто</h2>
          <p>
            За {days === 1 ? 'сутки' : days === 7 ? 'неделю' : 'месяц'} никто не оставил скин в инвентаре. Откройте
            кейс — и первая строка топа будет вашей.
          </p>
          <Link className="btn btnPrimary" to="/">
            К кейсам
          </Link>
        </div>
      )}

      {podium.length > 0 && (
        <div className="topPodium">
          {podium.map((drop, index) => (
            <Link
              key={drop.uid}
              className={`topPod topPod${index + 1}`}
              to={`/drop/${drop.uid}`}
              style={{ ['--tier' as string]: RARITY_TINT[drop.item.rarity] }}
            >
              <span className="topRank">
                {index === 0 ? <Crown size={16} /> : null}
                {index + 1}
              </span>
              <img src={drop.item.image} alt={drop.item.name} loading="lazy" referrerPolicy="no-referrer" />
              <b className="topItemName">{shortName(drop.item.name)}</b>
              <span className="topRarity">{RARITY_RU[drop.item.rarity]}</span>
              <span className="topPrice">
                <DropGlyph size={12} /> {money(drop.value)}
              </span>
              <span className="topPodMeta">
                <Owner drop={drop} />
                <em>{drop.caseName}</em>
              </span>
            </Link>
          ))}
        </div>
      )}

      {rest.length > 0 && (
        <div className="topTable" role="table" aria-label="Топ дропов">
          <div className="topRow topRowHead" role="row">
            <span role="columnheader">#</span>
            <span role="columnheader">Предмет</span>
            <span role="columnheader">Владелец</span>
            <span role="columnheader">Кейс</span>
            <span role="columnheader">Цена</span>
            <span role="columnheader">Время</span>
          </div>
          {rest.map((drop, index) => (
            <Link
              key={drop.uid}
              className="topRow"
              to={`/drop/${drop.uid}`}
              role="row"
              style={{ ['--tier' as string]: RARITY_TINT[drop.item.rarity] }}
            >
              <span className="topNum" role="cell">
                {index + 4}
              </span>
              <span className="topItem" role="cell">
                <img src={drop.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                <span>
                  <b>{shortName(drop.item.name)}</b>
                  <em>{RARITY_RU[drop.item.rarity]}</em>
                </span>
              </span>
              <span role="cell">
                <Owner drop={drop} />
              </span>
              <span className="topCase" role="cell">
                {drop.caseName}
              </span>
              <span className="topValue" role="cell">
                {money(drop.value)} ₽
              </span>
              <span className="topTime" role="cell">
                {when(drop.at)}
              </span>
            </Link>
          ))}
        </div>
      )}

      {!data && !error && <div className="topTable topSkeleton" aria-busy="true" />}

      <p className="topFoot">
        {user ? `Вы в топе, если ваш скин дороже порога и лежит в инвентаре. ` : ''}
        Цены — снимок рынка на момент дропа. Топ обновляется раз в 30 секунд, 18+.
      </p>
    </div>
  );
}
