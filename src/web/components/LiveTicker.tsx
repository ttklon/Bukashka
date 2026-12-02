import { Link } from '../lib/router.tsx';
import { useFeed } from '../lib/feed.ts';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';

/**
 * Верхняя лента дропов: один и тот же SSE-поток, что и на главной. Она не
 * выдумывает активность — если дропов нет, лента просто не рендерится.
 */
export function LiveTicker() {
  const drops = useFeed(8);
  if (drops.length === 0) return null;
  const row = drops.slice(0, 8);
  const loop = [...row, ...row];

  return (
    <div className="liveTicker" aria-label="Последние дропы">
      <span className="liveTickerLabel">
        <i aria-hidden="true" /> live
      </span>
      <div className="liveTickerViewport">
        <div className="liveTickerTrack" style={{ ['--ticker-count' as string]: row.length }}>
          {loop.map((drop, index) => (
            <span
              className="liveTickerItem"
              key={`${drop.id}-${index}`}
              style={{ ['--tier' as string]: RARITY_TINT[drop.item.rarity] }}
              aria-hidden={index >= row.length ? true : undefined}
            >
              <img src={drop.item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
              <b>{shortName(drop.item.name)}</b>
              <em>+{money(drop.item.price)}</em>
              {drop.casePrice && drop.casePrice > 0 ? (
                <small>
                  ×{Math.max(0.1, Math.round((drop.item.price / drop.casePrice) * 10) / 10).toLocaleString('ru-RU')}
                </small>
              ) : null}
              <span>{drop.userName}</span>
            </span>
          ))}
        </div>
      </div>
      <Link className="liveTickerMore" to="/top">
        все дропы <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}
