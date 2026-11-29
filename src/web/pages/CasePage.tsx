import { useEffect, useRef, useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
import type { CaseDetails, Item, OpenResult, Rarity } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { Link, navigate } from '../lib/router.tsx';
import {
  dateRu,
  floatText,
  money,
  percent,
  RARITY_RU,
  RARITY_TINT,
  shortName,
  WEAR_RU,
} from '../lib/format.ts';
import { tick, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';

const TIER_ORDER: Rarity[] = ['Extraordinary', 'Covert', 'Classified', 'Restricted', 'Mil-Spec Grade'];

/* ─────────────────────────── рулетка ─────────────────────────── */

function Reel({
  result,
  onDone,
  skip,
}: {
  result: OpenResult;
  onDone: () => void;
  skip: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<Animation | null>(null);
  const finishedRef = useRef(false);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const slot = window.matchMedia('(max-width: 720px)').matches ? 100 : 120;
    const viewport = track.parentElement?.clientWidth ?? 640;
    const jitter = (Math.random() - 0.5) * slot * 0.55;
    const distance = result.winIndex * slot + slot / 2 - viewport / 2 + jitter;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    finishedRef.current = false;
    const finish = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      winSound(result.item.item.rarity);
      onDone();
    };

    if (reduced) {
      track.style.transform = `translate3d(${-distance}px, 0, 0)`;
      finish();
      return;
    }

    const animation = track.animate(
      [
        { transform: 'translate3d(0, 0, 0)' },
        { transform: `translate3d(${-distance}px, 0, 0)` },
      ],
      { duration: 6400, easing: 'cubic-bezier(.06,.72,.06,1)', fill: 'forwards' },
    );
    animationRef.current = animation;
    animation.onfinish = finish;

    let frame = 0;
    let lastIndex = -1;
    const watch = () => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(track).transform);
      const index = Math.round((Math.abs(matrix.m41) + viewport / 2 - slot / 2) / slot);
      if (index !== lastIndex) {
        lastIndex = index;
        tick(0.85);
      }
      if (animation.playState === 'running') frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);

    return () => {
      cancelAnimationFrame(frame);
      animation.onfinish = null;
      animation.cancel();
    };
  }, [result, onDone]);

  useEffect(() => {
    if (skip && animationRef.current && animationRef.current.playState === 'running') {
      animationRef.current.finish();
    }
  }, [skip]);

  return (
    <div className="reel" aria-hidden="true">
      <div className="reelTrack" ref={trackRef}>
        {result.reel.map((item: Item, index) => (
          <div
            className={`reelSlot${index === result.winIndex ? ' reelSlotWinner' : ''}`}
            key={`${item.id}-${index}`}
            style={{ ['--tier' as string]: RARITY_TINT[item.rarity] }}
          >
            <img src={item.image} alt="" loading="eager" referrerPolicy="no-referrer" />
            <span>{shortName(item.name)}</span>
          </div>
        ))}
      </div>
      <div className="reelMarker" />
    </div>
  );
}

/* ─────────────────────────── окно открытия ─────────────────────────── */

function OpeningOverlay({ data, onClose }: { data: CaseDetails; onClose: () => void }) {
  const { user, setUser, refresh, toast, setDepositOpen } = useApp();
  const [result, setResult] = useState<OpenResult | null>(null);
  const [phase, setPhase] = useState<'spin' | 'result'>('spin');
  const [skip, setSkip] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && phase === 'result') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [phase, onClose]);

  const roll = async () => {
    setBusy(true);
    setPhase('spin');
    setSkip(false);
    setResult(null);
    try {
      const key = crypto.randomUUID();
      const payload = await api.post<OpenResult>(`/api/cases/${data.id}/open`, {}, { 'Idempotency-Key': key });
      setResult(payload);
      if (user) setUser({ ...user, balance: payload.balance });
      void refresh();
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Сервер не ответил';
      toast(message, 'error');
      if (error instanceof ApiError && error.code === 'insufficient_funds') setDepositOpen(true);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void roll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sell = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const payload = await api.post<{ balance: number }>(`/api/inventory/${result.item.uid}/sell`);
      if (user) setUser({ ...user, balance: payload.balance });
      toast(`Продано за ${money(Math.round(result.item.item.price * 0.9))} ₽`, 'ok');
      void refresh();
      onClose();
    } catch {
      toast('Не удалось продать предмет', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Открытие кейса ${data.name}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && phase === 'result') onClose();
      }}
    >
      <div className="reelPanel">
        <div className="reelPanelHead">
          <span>
            {phase === 'spin' ? `Открываем «${data.name}»` : 'Дроп зафиксирован'}
            {result ? ` · nonce ${result.nonce}` : ''}
          </span>
          <button className="closeBtn" onClick={onClose} aria-label="Закрыть" disabled={phase === 'spin' && !skip}>
            <X size={16} />
          </button>
        </div>

        {result ? (
          <Reel result={result} skip={skip} onDone={() => setPhase('result')} />
        ) : (
          <div className="reel" aria-hidden="true">
            <div className="reelTrack">
              {Array.from({ length: 10 }).map((_, index) => (
                <div className="reelSlot" key={index} style={{ ['--tier' as string]: '#2c203a' }} />
              ))}
            </div>
            <div className="reelMarker" />
          </div>
        )}

        {result && phase === 'spin' && (
          <div className="reelFoot">
            <span className="proof">sha256(server seed) = {result.serverSeedHash.slice(0, 32)}…</span>
            <button className="btn btnSm" onClick={() => setSkip(true)} disabled={skip}>
              Показать результат
            </button>
          </div>
        )}

        {result && phase === 'result' && (
          <>
            <div
              className="resultCard"
              style={{ ['--tier' as string]: RARITY_TINT[result.item.item.rarity], marginBlockStart: '0.9rem' }}
            >
              <div className="resultArt">
                <img src={result.item.item.image} alt={result.item.item.name} referrerPolicy="no-referrer" />
              </div>
              <div>
                <span className="resultKicker">
                  {RARITY_RU[result.item.item.rarity]} · {data.name}
                </span>
                <h2 className="resultName">{shortName(result.item.item.name)}</h2>
                <div className="resultMeta">
                  <span>{WEAR_RU[result.item.item.wear] ?? result.item.item.wear}</span>
                  <span>float {floatText(result.item.item.float)}</span>
                  <span>шанс {percent(data.contents.find((entry) => entry.skin.id === result.item.item.id)?.chance ?? 0)}</span>
                  <span style={{ color: 'var(--mint)', fontWeight: 700 }}>{money(result.item.item.price)} ₽</span>
                </div>
                <div className="resultActions">
                  <button className="btn btnPrimary btnSm" onClick={() => void sell()} disabled={busy}>
                    Продать за {money(Math.round(result.item.item.price * 0.9))} ₽
                  </button>
                  <button className="btn btnSm" onClick={onClose} disabled={busy}>
                    Оставить в инвентаре
                  </button>
                  <button className="btn btnSm" onClick={() => void roll()} disabled={busy}>
                    Ещё раз · {money(data.price)} ₽
                  </button>
                </div>
              </div>
            </div>
            <div className="reelFoot">
              <span className="proof">HMAC-SHA256(server, client:{result.clientSeed}:{result.nonce}:{data.id})</span>
              <Link className="btn btnSm" to="/fair" onClick={onClose}>
                Проверить сиды
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────── страница ─────────────────────────── */

export function CasePage({ id }: { id: string }) {
  const { user, requireUser, setDepositOpen, toast } = useApp();
  const [data, setData] = useState<CaseDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    void api
      .get<CaseDetails>(`/api/cases/${encodeURIComponent(id)}`)
      .then((payload) => alive && setData(payload))
      .catch((err) => alive && setError(err instanceof ApiError ? err.message : 'Кейс не загрузился'));
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) {
    return (
      <div className="container page">
        <div className="empty">
          <h2>{error}</h2>
          <p>Возможно, кейс переименован или удалён из каталога.</p>
          <button className="btn btnPrimary" onClick={() => navigate('/')}>
            Все кейсы
          </button>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container page">
        <div className="caseTop">
          <div className="skeletonRow" style={{ height: 260 }} />
          <div className="skeletonRow" style={{ height: 260 }} />
        </div>
      </div>
    );
  }

  const startOpen = () => {
    if (!requireUser()) return;
    if (user && user.balance < data.price) {
      toast('На балансе не хватает средств', 'error');
      setDepositOpen(true);
      return;
    }
    setOpening(true);
  };

  const grouped = TIER_ORDER.map((tier) => ({
    tier,
    items: data.contents.filter((item) => item.tier === tier),
    odds: data.odds.find((odd) => odd.tier === tier),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="container page">
      <nav className="crumbs" aria-label="Хлебные крошки">
        <Link to="/">Кейсы</Link>
        <span aria-hidden="true">/</span>
        <span style={{ color: 'var(--ink-dim)' }}>{data.name}</span>
      </nav>

      <div className="caseTop" style={{ ['--accent' as string]: data.accent }}>
        <div>
          <div className="caseIntro">
            <div className="caseIntroArt">
              <img src={data.image} alt={data.name} referrerPolicy="no-referrer" />
            </div>
            <div>
              <h1>{data.name}</h1>
              <div className="caseIntroMeta">
                <span>
                  Предметов: <b>{data.items}</b>
                </span>
                <span>
                  В игре с <b>{dateRu(data.released)}</b>
                </span>
                <span>
                  Ожидаемая стоимость: <b>{money(data.ev)} ₽</b>
                </span>
              </div>
            </div>
          </div>

          <div className="contentsHead">
            <h2>Содержимое кейса</h2>
            <p className="evNote">
              Шансы по Valve · маржа площадки <b>{data.houseEdge.toLocaleString('ru-RU')}%</b>
            </p>
          </div>

          {grouped.map(({ tier, items, odds }) => (
            <section className="tierGroup" key={tier} aria-label={RARITY_RU[tier]}>
              <div className="tierHead">
                <span className="tierName">
                  <span className="swatch" style={{ ['--tier' as string]: RARITY_TINT[tier] }} aria-hidden="true" />
                  {RARITY_RU[tier]}
                </span>
                <span className="tierOdds">{odds ? percent(odds.chance) : '—'}</span>
              </div>
              {items.map((entry) => (
                <div className="itemRow" key={entry.skin.id} style={{ ['--tier' as string]: RARITY_TINT[tier] }}>
                  <span className="itemRowArt">
                    <img src={entry.skin.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  </span>
                  <span className="itemRowName">
                    {shortName(entry.skin.name)}
                    <span className="itemRowWear">{entry.skin.category}</span>
                  </span>
                  <span className="itemRowPrice">
                    {money(entry.price)} ₽
                    <span className="itemRowChance">{percent(entry.chance)}</span>
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>

        <aside className="openPanel" aria-label="Открыть кейс">
          <div className="openPanelHead">
            <span className="openPrice">
              {money(data.price)}
              <span>₽</span>
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>за открытие</span>
          </div>

          <button className="btn btnPrimary btnBlock" onClick={startOpen}>
            Открыть кейс
          </button>
          <p className="openHint">
            {user
              ? user.balance < data.price
                ? 'Недостаточно средств — пополните баланс'
                : `Баланс: ${money(user.balance)} ₽`
              : 'Нужен вход: Steam или демо-профиль'}
          </p>

          <div className="topPrize">
            <img src={data.topItem.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
            <div>
              <small>Самый дорогой предмет</small>
              <b>{shortName(data.topItem.name)}</b>
              <span className="sum">{money(data.topItem.price)} ₽</span>
            </div>
          </div>

          <div className="fairStrip">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              Дроп считается на сервере. Хеш сида: <b>{user?.serverSeedHash.slice(0, 12) ?? 'войдите'}…</b>
            </span>
          </div>

          <ul className="noteList">
            <li>
              <Check size={15} aria-hidden="true" />
              Шансы официальные, из игры. Ставки нет — только фиксированная цена кейса.
            </li>
            <li>
              <Check size={15} aria-hidden="true" />
              Продажа в один клик: 90% цены сразу на баланс.
            </li>
            <li>
              <Check size={15} aria-hidden="true" />
              История открытий и nonce сохраняются в профиле.
            </li>
          </ul>
        </aside>
      </div>

      {opening && <OpeningOverlay data={data} onClose={() => setOpening(false)} />}
    </div>
  );
}
