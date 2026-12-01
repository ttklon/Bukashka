import { useEffect, useMemo, useRef } from 'react';
import { DropGlyph } from '../components/Coins.tsx';
import { useFeed } from '../lib/feed.ts';
import { money, shortName, RARITY_TINT } from '../lib/format.ts';
import { overlayChimeAllowed, overlayDrops, parseOverlayOptions } from '../../shared/overlay.ts';

/**
 * OBS-оверлей: прозрачная страница без шапки, футера и модалок. Показывает
 * только реальные дропы из общей ленты — без ботов, демо-записей и «почти
 * выиграл». Всё управление — несколько query-параметров, чтобы стример не путался.
 */

let audio: AudioContext | null = null;

/** Короткий двухнотный сигнал без внешнего файла: OBS не должен тянуть лишнее. */
function playChime() {
  try {
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    audio ??= new Ctor();
    const ctx = audio;
    void ctx.resume().catch(() => undefined);
    const at = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.045, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.24);
    gain.connect(ctx.destination);
    for (const [frequency, offset] of [[880, 0], [1174.7, 0.07]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency, at + offset);
      osc.connect(gain);
      osc.start(at + offset);
      osc.stop(at + offset + 0.2);
    }
  } catch {
    /* Автовоспроизведение может быть запрещено — оверлей остаётся беззвучным. */
  }
}

export function Overlay() {
  const options = useMemo(() => parseOverlayOptions(window.location.search), []);
  const host = window.location.hostname.replace(/^www\./, '');
  const feed = useFeed(24);
  const drops = overlayDrops(feed, options);
  const seenTop = useRef<string | null>(null);
  const hasBaseline = useRef(false);
  const lastChime = useRef(0);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('isStreamOverlay');
    return () => root.classList.remove('isStreamOverlay');
  }, []);

  useEffect(() => {
    const top = drops[0]?.id ?? null;
    if (!hasBaseline.current) {
      // Первый снапшот — не событие: звук только на реально новый дроп.
      if (!top) return;
      hasBaseline.current = true;
      seenTop.current = top;
      return;
    }
    if (top && top !== seenTop.current && options.sound && overlayChimeAllowed(lastChime.current)) {
      playChime();
      lastChime.current = Date.now();
    }
    seenTop.current = top;
  }, [drops, options.sound]);

  const classes = [
    'streamOverlay',
    options.layout === 'vertical' ? 'isVertical' : '',
    options.mode === 'last' ? 'isLast' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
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
          <em>{drops.length ? (options.mode === 'last' ? 'последний' : `${drops.length} / ${options.limit}`) : 'ожидание'}</em>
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
