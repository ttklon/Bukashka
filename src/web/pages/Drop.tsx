import { useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, Link2, Sparkles } from 'lucide-react';
import type { Item } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { floatText, money, RARITY_RU, RARITY_TINT, shortName, WEAR_RU } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';

interface PublicDrop {
  id: string;
  item: Item;
  caseId: string;
  caseName: string;
  at: string;
  userName: string;
  avatar: string;
}

export function Drop({ id }: { id: string }) {
  const { toast } = useApp();
  const [drop, setDrop] = useState<PublicDrop | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    setMissing(false);
    setDrop(null);
    void api
      .get<{ drop: PublicDrop }>(`/api/drops/${encodeURIComponent(id)}`)
      .then((data) => {
        if (alive) setDrop(data.drop);
      })
      .catch(() => {
        if (alive) setMissing(true);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  const share = async () => {
    const url = `${window.location.origin}/drop/${id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: drop?.item.name ?? 'Дроп BUBS DROP', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast('Ссылка на дроп скопирована', 'ok');
    } catch {
      toast('Не удалось поделиться — скопируйте адрес из строки браузера', 'error');
    }
  };

  if (missing) {
    return (
      <div className="container page">
        <div className="empty">
          <h2>Дроп не найден</h2>
          <p>Ссылка устарела, предмет продан или выведен из инвентаря.</p>
          <Link className="btn btnPrimary" to="/">
            В каталог кейсов
          </Link>
        </div>
      </div>
    );
  }

  if (!drop) {
    return (
      <div className="container page">
        <div className="dropCard dropSkeleton" aria-busy="true">
          <div className="dropArt" />
          <div className="dropInfo">
            <span className="dropLine" />
            <span className="dropLine dropLineShort" />
          </div>
        </div>
      </div>
    );
  }

  const tint = RARITY_TINT[drop.item.rarity];
  return (
    <div className="container page dropPage">
      <Link className="dropBack" to={`/case/${drop.caseId}`}>
        <ArrowLeft size={15} /> к кейсу «{drop.caseName}»
      </Link>

      <article className="dropCard" style={{ ['--tier' as string]: tint }}>
        <div className="dropArt">
          <img loading="eager" decoding="async" src={drop.item.image} alt={drop.item.name} referrerPolicy="no-referrer" />
        </div>
        <div className="dropInfo">
          <span className="dropKicker">
            <Sparkles size={13} /> дроп из кейса
          </span>
          <h1>{shortName(drop.item.name)}</h1>
          <p className="dropCase">
            {drop.caseName} · {RARITY_RU[drop.item.rarity]}
          </p>

          <dl className="dropFacts">
            <div>
              <dt>Износ</dt>
              <dd>{WEAR_RU[drop.item.wear] ?? drop.item.wear}</dd>
            </div>
            <div>
              <dt>Float</dt>
              <dd>{floatText(drop.item.float)}</dd>
            </div>
            <div>
              <dt>Цена</dt>
              <dd>
                <DropGlyph size={12} /> {money(drop.item.price)}
              </dd>
            </div>
            <div>
              <dt>Когда</dt>
              <dd>
                {new Date(drop.at).toLocaleString('ru-RU', {
                  day: '2-digit',
                  month: 'long',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </dd>
            </div>
          </dl>

          <div className="dropOwner">
            <span className={`dropAvatar${drop.avatar ? ' dropAvatarImage' : ''}`} aria-hidden="true">
              {drop.avatar ? (
                <img loading="lazy" decoding="async" src={drop.avatar} alt="" referrerPolicy="no-referrer" />
              ) : (
                (drop.userName[0] ?? 'B').toUpperCase()
              )}
            </span>
            <span>
              выбил <b>{drop.userName}</b>
            </span>
          </div>

          <div className="dropActions">
            <Link className="btn btnPrimary" to={`/case/${drop.caseId}`}>
              Открыть этот кейс
            </Link>
            <button className="btn" onClick={() => void share()}>
              <Link2 size={15} /> Поделиться
            </button>
            <Link className="btn" to="/inventory">
              <Bookmark size={15} /> Мой инвентарь
            </Link>
          </div>

          <p className="dropNote">
            Ссылка постоянная, пока предмет лежит в инвентаре. Цена — снимок рынка на момент дропа, 18+.
          </p>
        </div>
      </article>
    </div>
  );
}
