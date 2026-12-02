import { useMemo, useState } from 'react';
import { Flame } from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { useFeed } from '../lib/feed.ts';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';

/**
 * Единая живая лента дропов (как на Key-Drop / Skin.Club / Clash.GG):
 * каждый предмет кликабелен (ведёт прямо в кейс, из которого он выпал),
 * есть быстрый фильтр «Все / Топ», а множители показываются только для окупа (×1.5+).
 */
export function LiveTicker() {
  const drops = useFeed(16);
  const [topOnly, setTopOnly] = useState(false);

  const cleanDrops = useMemo(
    () =>
      drops.filter(
        (d) =>
          !/^Смоук/i.test(d.userName) &&
          !/^Гость\s+\d+/i.test(d.userName) &&
          !d.caseName.includes('· баттл'),
      ),
    [drops],
  );

  const filtered = useMemo(() => {
    if (!topOnly) return cleanDrops;
    const highs = cleanDrops.filter((d) => {
      const mult = d.casePrice && d.casePrice > 0 ? d.item.price / d.casePrice : 0;
      return (
        mult >= 1.8 ||
        d.item.price >= 500 ||
        d.item.rarity === 'Covert' ||
        d.item.rarity === 'Extraordinary' ||
        d.item.rarity === 'Contraband'
      );
    });
    return highs.length > 0 ? highs : cleanDrops.slice(0, 6);
  }, [cleanDrops, topOnly]);

  if (cleanDrops.length === 0) return null;
  const row = filtered.slice(0, 10);
  const loop = row.length >= 4 ? [...row, ...row] : row;

  return (
    <div className="liveTicker" aria-label="Живая лента выигрышей">
      <div className="liveTickerControls">
        <button
          type="button"
          className={`liveTickerFilter${!topOnly ? ' isActive' : ''}`}
          onClick={() => setTopOnly(false)}
          aria-pressed={!topOnly}
        >
          <i className="livePulseDot" aria-hidden="true" /> Все
        </button>
        <button
          type="button"
          className={`liveTickerFilter isTop${topOnly ? ' isActive' : ''}`}
          onClick={() => setTopOnly(true)}
          aria-pressed={topOnly}
          title="Только крупные выигрыши, Тайное и Ножи"
        >
          <Flame size={11} aria-hidden="true" /> Топ
        </button>
      </div>

      <div className="liveTickerViewport">
        <div
          className={`liveTickerTrack${row.length < 4 ? ' isStatic' : ''}`}
          style={{ ['--ticker-count' as string]: Math.max(4, row.length) }}
        >
          {loop.map((drop, index) => {
            const mult =
              drop.casePrice && drop.casePrice > 0
                ? Math.round((drop.item.price / drop.casePrice) * 10) / 10
                : 0;
            const targetHref = drop.caseId ? `/case/${encodeURIComponent(drop.caseId)}` : '/top';
            return (
              <Link
                to={targetHref}
                className="liveTickerItem"
                key={`${drop.id}-${index}`}
                style={{ ['--tier' as string]: RARITY_TINT[drop.item.rarity] }}
                aria-hidden={index >= row.length ? true : undefined}
                title={`${drop.item.name} · ${drop.caseName} (${drop.userName})`}
              >
                <img
                  src={drop.item.image}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
                <span className="liveTickerMeta">
                  <b>{shortName(drop.item.name)}</b>
                  <em>{money(drop.item.price)}</em>
                </span>
                {mult >= 1.5 ? <small className="liveTickerMult">×{mult.toLocaleString('ru-RU')}</small> : null}
              </Link>
            );
          })}
        </div>
      </div>

      <Link className="liveTickerMore" to="/top">
        топ <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}
