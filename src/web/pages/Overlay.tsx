import { useEffect, useMemo } from 'react';
import { DropGlyph } from '../components/Coins.tsx';
import { useFeed } from '../lib/feed.ts';
import { money, shortName, RARITY_TINT } from '../lib/format.ts';
import { overlayDrops, parseOverlayOptions } from '../../shared/overlay.ts';

/**
 * OBS-оверлей: прозрачная страница без шапки, футера и модалок. Показывает
 * только реальные дропы из общей ленты — без ботов, демо-записей и «почти
 * выиграл». Всё управление — несколько query-параметров, чтобы стример не путался.
 */
export function Overlay() {
  const options = useMemo(() => parseOverlayOptions(window.location.search), []);
  const host = window.location.hostname.replace(/^www\./, '');
  const feed = useFeed(24);
  const drops = overlayDrops(feed, options);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('isStreamOverlay');
    return () => root.classList.remove('isStreamOverlay');
  }, []);

  return (
    <div className="streamOverlay">
      {options.title && (
        <div className="streamOverlayTop">
          <span className="streamOverlayMark">
            BUBS<em>DROP</em>
          </span>
          <span className="streamOverlayLive">
            <i aria-hidden="true" /> live drops
          </span>
        </div>
      )}

      <section className="streamOverlayBoard" aria-label="Последние дропы">
        <header className="streamOverlayHead">
          <span>{options.label}</span>
          <em>{drops.length ? `${drops.length} / ${options.limit}` : 'ожидание'}</em>
        </header>

        {drops.length > 0 ? (
          <ul className="streamOverlayList" aria-live="polite">
            {drops.map((drop) => (
              <li
                key={drop.id}
                className="streamOverlayDrop"
                style={{ ['--tier' as string]: RARITY_TINT[drop.item.rarity] }}
              >
                <div className="streamOverlayImage">
                  {drop.item.image ? <img src={drop.item.image} alt="" loading="eager" /> : <DropGlyph size={22} />}
                </div>
                <div className="streamOverlayCopy">
                  <b title={drop.item.name}>{shortName(drop.item.name)}</b>
                  <span>
                    {drop.caseName} · {drop.userName}
                  </span>
                </div>
                <em className="streamOverlayPrice">{money(drop.item.price)}</em>
              </li>
            ))}
          </ul>
        ) : (
          <div className="streamOverlayIdle">
            <span className="streamOverlayIdleDot" aria-hidden="true" />
            <div>
              <b>Ждём первый дроп</b>
              <p>Когда на площадке откроют кейс, он появится здесь сам.</p>
            </div>
          </div>
        )}

        <footer className="streamOverlayFoot">
          <span>только реальные открытия</span>
          <span>18+</span>
          <span>{host}</span>
        </footer>
      </section>
    </div>
  );
}
