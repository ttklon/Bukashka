import { useEffect, useRef, useState } from 'react';
import { Check, Dices, RotateCcw, ShieldCheck, X } from 'lucide-react';
import type { CaseDetails, CaseItem, Item, OpenBatchResult, OpenResult, Rarity } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { Link, navigate } from '../lib/router.tsx';
import { dateRu, floatText, money, percent, RARITY_RU, RARITY_TINT, shortName, WEAR_RU } from '../lib/format.ts';
import { tick, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { Coins, DropGlyph } from '../components/Coins.tsx';
import { addRecent, readRecent, writeRecent, type RecentDrop } from '../lib/recent.ts';
import { readLocal, writeLocal } from '../lib/storage.ts';
import { buildDemoReel, drawCaseItem } from '../../shared/demo-draw.ts';
import { buildCaseTicketTable } from '../../shared/ticket-ranges.ts';
import { inspectSkinPattern } from '../../shared/cs2-pattern.ts';
import { WearFloatBar } from '../components/WearFloatBar.tsx';

const TIER_ORDER: Rarity[] = ['Extraordinary', 'Covert', 'Classified', 'Restricted', 'Mil-Spec Grade'];

/* ─────────────────────────── рулетка ─────────────────────────── */

function Reel({
  result,
  onDone,
  skip,
  reduceMotion,
}: {
  result: OpenResult;
  onDone: () => void;
  skip: boolean;
  reduceMotion: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<Animation | null>(null);
  const finishedRef = useRef(false);
  // Тумблер может переключиться во время прокрутки: не перезапускаем рулетку с нуля.
  const reduceRef = useRef(reduceMotion);
  useEffect(() => {
    reduceRef.current = reduceMotion;
  }, [reduceMotion]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const slot = window.matchMedia('(max-width: 720px)').matches ? 100 : 120;
    const viewport = track.parentElement?.clientWidth ?? 640;
    const jitter = (Math.random() - 0.5) * slot * 0.55;
    const distance = result.winIndex * slot + slot / 2 - viewport / 2 + jitter;
    finishedRef.current = false;
    const finish = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      winSound(result.item.item.rarity);
      onDone();
    };

    if (reduceRef.current) {
      track.style.transform = `translate3d(${-distance}px, 0, 0)`;
      finish();
      return;
    }

    const animation = track.animate(
      [{ transform: 'translate3d(0, 0, 0)' }, { transform: `translate3d(${-distance}px, 0, 0)` }],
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
        tick(0.8);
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
    if ((skip || reduceMotion) && animationRef.current && animationRef.current.playState === 'running') {
      animationRef.current.finish();
    }
  }, [skip, reduceMotion]);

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

function MoneyTrail({ spent, gross, sellbackRate }: { spent: number; gross: number; sellbackRate: number }) {
  const sell = Math.round(gross * sellbackRate);
  const mult = spent > 0 ? Math.round((gross / spent) * 10) / 10 : 0;
  return (
    <div className="moneyTrail" aria-label="Сводка дропа">
      <span>
        оценка скина <b className="moneyPlus">{money(gross)}</b>
      </span>
      <span>
        быстрый выкуп <b>+{money(sell)}</b>
      </span>
      {gross > spent && mult >= 1.1 && (
        <span className="isUp">
          окуп <b>×{mult.toLocaleString('ru-RU')}</b>
        </span>
      )}
    </div>
  );
}

function OpeningOverlay({
  data,
  fast,
  count,
  onClose,
  onRecent,
}: {
  data: CaseDetails;
  fast: boolean;
  count: number;
  onClose: () => void;
  onRecent: (drops: RecentDrop[]) => void;
}) {
  const { user, setUser, refresh, toast, setDepositOpen, setAuthOpen, reduceMotion } = useApp();
  const economy = useEconomy();
  const [result, setResult] = useState<OpenResult | null>(null);
  const [batch, setBatch] = useState<OpenBatchResult | null>(null);
  const [phase, setPhase] = useState<'spin' | 'result'>(fast ? 'result' : 'spin');
  const [skip, setSkip] = useState(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (fast && result) setPhase('result');
  }, [fast, result]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && phase === 'result') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [phase, onClose]);

  const share = async (uid: string, name: string) => {
    const url = `${window.location.origin}/drop/${uid}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${name} — дроп BUBS DROP`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast('Ссылка на дроп скопирована', 'ok');
    } catch {
      toast(`Не удалось поделиться: ${url}`, 'error');
    }
  };

  const roll = async () => {
    setBusy(true);
    setPhase(fast ? 'result' : 'spin');
    setSkip(false);
    setResult(null);
    try {
      const key = crypto.randomUUID();
      const payload = await api.post<OpenResult>(`/api/cases/${data.id}/open`, {}, { 'Idempotency-Key': key });
      if (!mounted.current) return;
      setResult(payload);
      onRecent(
        writeRecent(
          data.id,
          addRecent(readRecent(data.id), {
            uid: payload.item.uid,
            name: payload.item.item.name,
            image: payload.item.item.image,
            price: payload.item.item.price,
            rarity: payload.item.item.rarity,
            at: payload.item.obtainedAt,
          }),
        ),
      );
      if (user) setUser({ ...user, balance: payload.balance });
      void refresh();
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Сервер не ответил';
      toast(message, 'error');
      if (error instanceof ApiError && error.code === 'insufficient_funds') setDepositOpen(true);
      if (error instanceof ApiError && error.code === 'unauthorized') {
        // сессия истекла (например, сервер перезапускали) — предлагаем войти заново
        setUser(null);
        setAuthOpen(true);
      }
      onClose();
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const rollBatch = async () => {
    setBusy(true);
    setSkip(false);
    setPhase(fast ? 'result' : 'spin');
    try {
      const payload = await api.post<OpenBatchResult>(`/api/cases/${data.id}/open-batch`, { count });
      if (!mounted.current) return;
      setBatch(payload);
      let stored = readRecent(data.id);
      for (const entry of payload.items) {
        stored = addRecent(stored, {
          uid: entry.item.uid,
          name: entry.item.item.name,
          image: entry.item.item.image,
          price: entry.item.item.price,
          rarity: entry.item.item.rarity,
          at: entry.item.obtainedAt,
        });
      }
      onRecent(writeRecent(data.id, stored));
      if (user) setUser({ ...user, balance: payload.balance });
      void refresh();
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Сервер не ответил';
      toast(message, 'error');
      if (error instanceof ApiError && error.code === 'insufficient_funds') setDepositOpen(true);
      onClose();
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (count > 1) {
      void rollBatch();
    } else {
      void roll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sellBatch = async () => {
    if (!batch) return;
    setBusy(true);
    try {
      const uids = batch.items.map((entry) => entry.item.uid);
      const payload = await api.post<{ balance: number; sold: number; amount: number }>('/api/inventory/sell-batch', {
        uids,
      });
      if (user) setUser({ ...user, balance: payload.balance });
      toast(`Продано ${payload.sold} шт. · +${money(payload.amount)} ₽`, 'ok');
      void refresh();
      onClose();
    } catch {
      toast('Не удалось продать предметы', 'error');
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  const sell = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const payload = await api.post<{ balance: number }>(`/api/inventory/${result.item.uid}/sell`);
      if (user) setUser({ ...user, balance: payload.balance });
      toast(`Продано за ${money(Math.round(result.item.item.price * economy.sellbackRate))} ₽`, 'ok');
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
            {batch
              ? `Открыто ${batch.items.length} · ${data.name}`
              : phase === 'spin'
                ? `Открываем «${data.name}»`
                : 'Дроп зафиксирован'}
          </span>
          <button className="closeBtn" onClick={onClose} aria-label="Закрыть" disabled={phase === 'spin' && !batch}>
            <X size={16} />
          </button>
        </div>

        {batch ? (
          phase === 'spin' ? (
            <div className="multiReelStack">
              {batch.items.map((entry, idx) => (
                <Reel
                  key={entry.item.uid}
                  result={entry}
                  skip={skip}
                  reduceMotion={reduceMotion}
                  onDone={idx === batch.items.length - 1 ? () => setPhase('result') : () => undefined}
                />
              ))}
              <div className="multiReelSkipRow">
                <button type="button" className="btn btnSm" onClick={() => setSkip(true)}>
                  Пропустить прокрутку
                </button>
              </div>
            </div>
          ) : (
            <div className="batchResult">
              <div className="batchGrid">
                {batch.items.map((entry) => (
                  <div
                    className="batchItem"
                    key={entry.item.uid}
                    style={{ ['--tier' as string]: RARITY_TINT[entry.item.item.rarity] }}
                  >
                    <img loading="lazy" decoding="async" src={entry.item.item.image} alt={entry.item.item.name} referrerPolicy="no-referrer" />
                    <span>{shortName(entry.item.item.name)}</span>
                    <Coins value={entry.item.item.price} size={10} />
                  </div>
                ))}
              </div>
              {batch.items.some((entry) => entry.guarantee) && (
                <p className="resultGuarantee">
                  Бонус первого кейса: +{money(batch.items.reduce((sum, entry) => sum + (entry.guarantee?.amount ?? 0), 0))}{' '}
                  ₽ на счёте
                </p>
              )}
              <div className="batchFoot">
                <div className="batchTotal">
                  <span>Улов из {batch.items.length} кейсов</span>
                  <b>
                    <Coins value={batch.items.reduce((sum, entry) => sum + entry.item.item.price, 0)} size={14} />
                  </b>
                  <MoneyTrail
                    spent={batch.spent}
                    gross={batch.items.reduce((sum, entry) => sum + entry.item.item.price, 0)}
                    sellbackRate={economy.sellbackRate}
                  />
                </div>
                <div className="resultActions">
                  <button className="btn btnGreen btnSm" onClick={() => void sellBatch()} disabled={busy}>
                    Продать всё (+{money(batch.items.reduce((s, e) => s + Math.floor(e.item.item.price * economy.sellbackRate), 0))})
                  </button>
                  <Link className="btn btnSm" to="/upgrade" onClick={onClose}>
                    В апгрейд
                  </Link>
                  <Link className="btn btnSm" to="/changer?auto=knife" onClick={onClose}>
                    В обменник
                  </Link>
                  <button className="btn btnPrimary btnSm" onClick={() => void rollBatch()} disabled={busy}>
                    Ещё ×{batch.items.length} · {money(batch.spent)}
                  </button>
                </div>
              </div>
            </div>
          )
        ) : result ? (
          phase === 'spin' ? (
            <Reel result={result} skip={skip} reduceMotion={reduceMotion} onDone={() => setPhase('result')} />
          ) : (
            <div
              className="resultCard"
              style={{ ['--tier' as string]: RARITY_TINT[result.item.item.rarity] }}
            >
              <div className="resultArt">
                <img loading="lazy" decoding="async" src={result.item.item.image} alt={result.item.item.name} referrerPolicy="no-referrer" />
              </div>
              <div>
                <span className="resultKicker">
                  {RARITY_RU[result.item.item.rarity]} · {data.name}
                </span>
                <h2 className="resultName">{shortName(result.item.item.name)}</h2>
                <div className="resultMeta">
                  <span>{WEAR_RU[result.item.item.wear] ?? result.item.item.wear}</span>
                  <span style={{ color: 'var(--gold)', fontWeight: 600 }}>
                    {inspectSkinPattern(result.item.item).label}
                  </span>
                  <Coins value={result.item.item.price} size={12} />
                </div>
                <WearFloatBar
                  uid={result.item.uid}
                  name={result.item.item.name}
                  floatValue={result.item.item.float}
                  compact
                />
                {result.guarantee && (
                  <p className="resultGuarantee">
                    Гарантия первого кейса: +{money(result.guarantee.amount)} ₽ на баланс
                  </p>
                )}
                <MoneyTrail spent={data.price} gross={result.item.item.price} sellbackRate={economy.sellbackRate} />
                <div className="resultActions">
                  <button className="btn btnGreen btnSm" onClick={() => void sell()} disabled={busy}>
                    Продать за {money(Math.round(result.item.item.price * economy.sellbackRate))}
                  </button>
                  <Link className="btn btnSm" to="/changer" onClick={onClose}>
                    В обменник
                  </Link>
                  <button className="btn btnSm" onClick={onClose} disabled={busy}>
                    На склад
                  </button>
                  <button
                    className="btn btnSm"
                    onClick={() => void share(result.item.uid, result.item.item.name)}
                    disabled={busy}
                  >
                    Поделиться
                  </button>
                  <button className="btn btnSm" onClick={() => void roll()} disabled={busy}>
                    Ещё раз · {money(data.price)}
                  </button>
                </div>
              </div>
            </div>
          )
        ) : count > 1 ? (
          <div className="batchLoading" aria-live="polite">
            <span className="batchSpinner" aria-hidden="true" />
            Открываем {count} кейса — считаем дропы…
          </div>
        ) : (
          <div className="reel" aria-hidden="true">
            <div className="reelTrack">
              {Array.from({ length: 10 }).map((_, index) => (
                <div className="reelSlot" key={index} style={{ ['--tier' as string]: '#2b2e37' }} />
              ))}
            </div>
            <div className="reelMarker" />
          </div>
        )}

        {result && phase === 'spin' && (
          <div className="reelFoot">
            <span className="proof">Результат уже зафиксирован на сервере</span>
            <button className="btn btnSm" onClick={() => setSkip(true)} disabled={skip}>
              Показать результат
            </button>
          </div>
        )}

        {result && phase === 'result' && (
          <div className="reelFoot">
            <span className="proof">Ролл зафиксирован — его можно проверить</span>
            <Link className="btn btnSm" to="/fair" onClick={onClose}>
              Как проверяется дроп
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────── демо без списаний ─────────────────────────── */

function caseEntryToItem(entry: CaseItem): Item {
  return {
    id: entry.skin.id,
    name: entry.skin.name,
    image: entry.skin.image,
    rarity: entry.tier,
    wear: 'Factory New',
    float: 0,
    price: entry.price,
    category: entry.skin.category,
  };
}

function makeDemo(data: CaseDetails) {
  const winner = drawCaseItem(data.contents);
  if (!winner) return null;
  const { reel, winIndex } = buildDemoReel(data.contents, winner, 72);
  return { reel: reel.map(caseEntryToItem), winIndex, entry: winner };
}

function DemoOverlay({
  data,
  count,
  reduceMotion,
  onClose,
  onReal,
}: {
  data: CaseDetails;
  count: number;
  reduceMotion: boolean;
  onClose: () => void;
  onReal?: () => void;
}) {
  const [demo, setDemo] = useState(() => makeDemo(data));
  const [phase, setPhase] = useState<'spin' | 'result'>('spin');

  if (!demo) return null;
  const fake = {
    reel: demo.reel,
    winIndex: demo.winIndex,
    item: { item: caseEntryToItem(demo.entry) },
  } as unknown as OpenResult;

  const again = () => {
    setDemo(makeDemo(data));
    setPhase('spin');
  };

  return (
    <div
      className="overlay demoOverlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Тестовая прокрутка кейса ${data.name}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="reelPanel demoPanel">
        <div className="reelPanelHead">
          <span>
            <em className="demoBadge">тест</em> {phase === 'spin' ? 'Тестовая прокрутка ленты' : 'Пример выпадения из пула'}
          </span>
          <button className="closeBtn" onClick={onClose} aria-label="Закрыть">
            <X size={16} />
          </button>
        </div>

        {phase === 'spin' ? (
          <Reel result={fake} skip={false} reduceMotion={reduceMotion} onDone={() => setPhase('result')} />
        ) : (
          <div className="resultCard" style={{ ['--tier' as string]: RARITY_TINT[demo.entry.tier] }}>
            <div className="resultArt">
              <img loading="lazy" decoding="async" src={demo.entry.skin.image} alt={demo.entry.skin.name} referrerPolicy="no-referrer" />
            </div>
            <div>
              <span className="resultKicker">
                {RARITY_RU[demo.entry.tier]} · шанс {percent(demo.entry.chance)}
              </span>
              <h2 className="resultName">{shortName(demo.entry.skin.name)}</h2>
              <div className="resultMeta">
                <span>рыночная оценка {money(demo.entry.price)} ₽</span>
                <span>тестовый режим</span>
              </div>
              <p className="demoNotice">
                Ознакомительный прокрут по весам кейса. Боевое открытие начисляет скин на склад с билетом HMAC-SHA256.
              </p>
              <div className="resultActions">
                <button className="btn btnSm" onClick={again}>
                  <RotateCcw size={14} /> Ещё тест-крутка
                </button>
                {onReal && (
                  <button className="btn btnGreen btnSm" onClick={onReal}>
                    Открыть за {money(data.price * count)} ₽{count > 1 ? ` (×${count})` : ''}
                  </button>
                )}
                <button className="btn btnSm" onClick={onClose}>
                  К составу
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="reelFoot">
          <span className="proof">Тест-крутка показывает работу ленты без списания со счёта</span>
          <button className="btn btnSm" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── шансы и математика ─────────────────────────── */

function CaseTransparency({
  data,
  onDemo,
}: {
  data: CaseDetails;
  sellbackRate?: number;
  onDemo: () => void;
}) {
  const top = [...data.contents].sort((left, right) => right.price - left.price).slice(0, 6);
  const odds = [...data.odds].sort((left, right) => right.chance - left.chance);
  const maxDrop = top[0]?.price ?? 0;
  const maxMult = data.price > 0 && maxDrop > 0 ? Math.max(1, Math.round((maxDrop / data.price) * 10) / 10) : 1;

  return (
    <section className="caseChances" aria-label="Шансы редкостей и топ-дропы">
      <div className="caseChancesHead">
        <div>
          <span className="caseKicker">фиксированные веса HMAC-SHA256</span>
          <h2>Редкости и главные трофеи кейса</h2>
          <p>Точные шансы по тирам CS2 и шестёрка самых ценных скинов внутри этого кейса.</p>
        </div>
        <button className="btn btnSm caseDemoBtn" onClick={onDemo}>
          <Dices size={15} /> Тест-крутка
        </button>
      </div>

      <div className="oddsRail" role="list" aria-label="Шансы по редкостям">
        {odds.map((odd) => (
          <div className="oddChip" role="listitem" key={odd.tier} style={{ ['--tier' as string]: odd.color }}>
            <span className="oddTier">{RARITY_RU[odd.tier]}</span>
            <b>{percent(odd.chance)}</b>
            <i style={{ width: `${Math.max(3, odd.chance * 100)}%` }} aria-hidden="true" />
          </div>
        ))}
      </div>

      <div className="caseChancesBody">
        <div className="chanceMath">
          <div>
            <span>Главный трофей</span>
            <b>{money(maxDrop)}</b>
            <small>до ×{maxMult.toLocaleString('ru-RU')} от цены открытия</small>
          </div>
          <div>
            <span>Скинов в пуле</span>
            <b>{data.contents.length}</b>
            <small>мгновенно на склад или в апгрейд</small>
          </div>
          <div>
            <span>Мульти-открытие</span>
            <b>до ×5</b>
            <small>синхронная прокрутка лент за раз</small>
          </div>
        </div>

        <div className="chanceTop">
          <div className="chanceTopHead">
            <span>топ-скины кейса</span>
            <span>шанс</span>
            <span>цена</span>
          </div>
          {top.map((entry) => (
            <div className="chanceTopRow" key={entry.skin.id}>
              <span className="chanceTopName">
                <img src={entry.skin.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                <b>{shortName(entry.skin.name)}</b>
              </span>
              <span>{percent(entry.chance)}</span>
              <span>{money(entry.price)}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────── страница ─────────────────────────── */

export function CasePage({ id }: { id: string }) {
  const economy = useEconomy();
  const { user, requireUser, setDepositOpen, toast, reduceMotion } = useApp();
  const [data, setData] = useState<CaseDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [count, setCount] = useState(1);
  const [fast, setFast] = useState(() => readLocal('bubs:fast') === '1');
  const [recent, setRecent] = useState<RecentDrop[]>([]);
  const [demoOpen, setDemoOpen] = useState(false);
  const [showTickets, setShowTickets] = useState(false);

  useEffect(() => {
    writeLocal('bubs:fast', fast ? '1' : '0');
  }, [fast]);

  useEffect(() => {
    if (data?.id) setRecent(readRecent(data.id));
  }, [data?.id]);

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

  useEffect(() => {
    if (!data || opening || demoOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      if (event.key === '1' || event.key === '2' || event.key === '3' || event.key === '5') {
        setCount(Number(event.key));
      } else if (event.key === 'f' || event.key === 'F' || event.key === 'а' || event.key === 'А') {
        setFast((v) => !v);
      } else if (event.code === 'Space') {
        event.preventDefault();
        if (!requireUser()) return;
        if (user && user.balance < data.price * count) {
          toast('Недостаточно средств на балансе — пополните счёт', 'error');
          setDepositOpen(true);
          return;
        }
        setOpening(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, opening, demoOpen, count, user, requireUser, setDepositOpen, toast]);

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
        <div className="skeletonRow" style={{ height: 120 }} />
        <div className="skeletonRow" style={{ height: 240, marginTop: 12 }} />
      </div>
    );
  }

  const startOpen = () => {
    if (!requireUser()) return;
    if (user && user.balance < data.price * count) {
      toast('Недостаточно средств на балансе — пополните счёт', 'error');
      setDepositOpen(true);
      return;
    }
    setOpening(true);
  };

  const arcItems = [...data.contents].slice(0, 6);
  const grouped = TIER_ORDER.map((tier) => ({
    tier,
    items: data.contents.filter((item) => item.tier === tier),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="container page" style={{ ['--accent' as string]: data.accent }}>
      <nav className="crumbs" aria-label="Хлебные крошки">
        <Link to="/">Кейсы</Link>
        <span aria-hidden="true">/</span>
        <span style={{ color: 'var(--ink-dim)' }}>{data.name}</span>
      </nav>

      <div className="caseHead">
        <div>
          <h1>{data.name}</h1>
          <div className="caseHeadMeta">
            {data.flash && (
              <span className="caseFlashBadge">
                Горячая ротация −{data.flash.discountPct}% · ×2 XP
              </span>
            )}
            <span>
              Предметов: <b>{data.items}</b>
            </span>
            <span>
              В игре с <b>{dateRu(data.released)}</b>
            </span>
            <span>
              Цена:{' '}
              {data.flash && <s className="oldPriceStrike">{money(data.flash.oldPrice)} ₽</s>}{' '}
              <b>{money(data.price)} ₽</b>
            </span>
          </div>
        </div>
      </div>

      <div className="dropArc" aria-label="Возможные дропы">
        {arcItems.slice(0, 3).map((entry) => (
          <div className="arcItem" key={entry.skin.id} style={{ ['--tier' as string]: RARITY_TINT[entry.tier] }}>
            <img src={entry.skin.image} alt={shortName(entry.skin.name)} loading="lazy" referrerPolicy="no-referrer" />
            <span>{shortName(entry.skin.name)}</span>
          </div>
        ))}
        <div className="arcCase">
          <img loading="eager" decoding="async" fetchPriority="high" src={data.image} alt={data.name} referrerPolicy="no-referrer" />
        </div>
        {arcItems.slice(3).map((entry) => (
          <div className="arcItem" key={entry.skin.id} style={{ ['--tier' as string]: RARITY_TINT[entry.tier] }}>
            <img src={entry.skin.image} alt={shortName(entry.skin.name)} loading="lazy" referrerPolicy="no-referrer" />
            <span>{shortName(entry.skin.name)}</span>
          </div>
        ))}
      </div>

      <div className="openBar">
        <span className="openBarPrice">
          {count > 1 ? `${money(data.price)} × ${count} = ${money(data.price * count)} ₽` : `${money(data.price)} ₽`}
        </span>
        <span className="countChips" role="group" aria-label="Сколько кейсов открыть">
          {[1, 2, 3, 5].map((value) => (
            <button
              key={value}
              className={`chip${count === value ? ' isOn' : ''}`}
              onClick={() => setCount(value)}
              aria-pressed={count === value}
            >
              ×{value}
            </button>
          ))}
        </span>
        <button className="btn btnPrimary" onClick={startOpen}>
          {count > 1 ? `Открыть ×${count}` : 'Открыть кейс'}
        </button>
        <button
          type="button"
          className="btn btnSm"
          onClick={() => {
            if (!data.contents.length) {
              toast('В этом кейсе пока нет предметов', 'error');
              return;
            }
            setDemoOpen(true);
          }}
        >
          <Dices size={14} /> Тест-крутка
        </button>
        <span className="fastToggle">
          <button
            className="switch"
            role="switch"
            aria-checked={fast}
            aria-label="Быстрое открытие без рулетки"
            onClick={() => setFast((value) => !value)}
          >
            <span />
          </button>
          Быстро (F)
        </span>
        <span className="openBarHint">
          {user ? `Баланс: ${money(user.balance)} ₽ · Space — спин` : 'Вход в 1 клик'}
        </span>
      </div>

      <div className="oddsRail" role="list" aria-label="Шансы по редкостям" style={{ marginBottom: 18 }}>
        {[...data.odds]
          .sort((a, b) => b.chance - a.chance)
          .map((odd) => (
            <div className="oddChip" role="listitem" key={odd.tier} style={{ ['--tier' as string]: odd.color }}>
              <span className="oddTier">{RARITY_RU[odd.tier]}</span>
              <b>{percent(odd.chance)}</b>
              <i style={{ width: `${Math.max(3, odd.chance * 100)}%` }} aria-hidden="true" />
            </div>
          ))}
      </div>

      {recent.length > 0 && (
        <section className="recentOpens" aria-label="Недавние дропы из этого кейса">
          <div className="recentOpensHead">
            <h2>Свежие дропы из {data.name}</h2>
            <Link to="/inventory" className="fairMore">
              на склад →
            </Link>
          </div>
          <div className="recentOpensGrid">
            {recent.map((entry) => (
              <article
                className="recentDrop"
                key={entry.uid}
                style={{ ['--tier' as string]: RARITY_TINT[entry.rarity] }}
              >
                <img src={entry.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                <div>
                  <b>{shortName(entry.name)}</b>
                  <span>
                    {money(entry.price)} · {dateRu(entry.at)}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="contentsHead">
        <div>
          <h2>Все скины кейса ({data.contents.length})</h2>
          <p className="evNote">
            Прозрачные диапазоны билетов 1–100 000 ·{' '}
            <Link className="verifiedInline" to="/fair">
              Проверка Provably Fair
            </Link>
          </p>
        </div>
        <div className="countChips" role="group" aria-label="Формат вероятностей">
          <button
            type="button"
            className={`chip${!showTickets ? ' isOn' : ''}`}
            onClick={() => setShowTickets(false)}
            aria-pressed={!showTickets}
          >
            Шансы %
          </button>
          <button
            type="button"
            className={`chip${showTickets ? ' isOn' : ''}`}
            onClick={() => setShowTickets(true)}
            aria-pressed={showTickets}
          >
            Билеты 1–100k
          </button>
        </div>
      </div>

      <div className="lootGrid">
        {(() => {
          const sortedContents = [...data.contents].sort((a, b) => b.price - a.price);
          const ticketMap = new Map(
            buildCaseTicketTable(sortedContents).map((row) => [row.skinId, row.rangeLabel]),
          );
          return sortedContents.map((entry) => (
            <article className="lootCard" key={entry.skin.id} style={{ ['--tier' as string]: RARITY_TINT[entry.tier] }}>
              <img src={entry.skin.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <span className="lootName">{shortName(entry.skin.name)}</span>
              <span className="lootChance">
                {showTickets
                  ? entry.ticketFrom && entry.ticketTo
                    ? `#${String(entry.ticketFrom).padStart(5, '0')}–${String(entry.ticketTo).padStart(5, '0')}`
                    : (ticketMap.get(entry.skin.id) ?? percent(entry.chance))
                  : percent(entry.chance)}
              </span>
              <Coins className="lootPrice" value={entry.price} size={10} />
            </article>
          ));
        })()}
      </div>

      <div className="tierRail" aria-label="Редкости в кейсе">
        {grouped.map(({ tier, items }) => (
          <span key={tier} className="tierChip">
            <span className="swatch" style={{ ['--tier' as string]: RARITY_TINT[tier] }} aria-hidden="true" />
            {RARITY_RU[tier]}
            <b>{items.length} шт.</b>
          </span>
        ))}
      </div>

      {demoOpen && (
        <DemoOverlay
          data={data}
          count={count}
          reduceMotion={reduceMotion}
          onClose={() => setDemoOpen(false)}
          onReal={() => {
            setDemoOpen(false);
            startOpen();
          }}
        />
      )}

      {opening && (
        <OpeningOverlay
          data={data}
          fast={fast}
          count={count}
          onClose={() => setOpening(false)}
          onRecent={setRecent}
        />
      )}
    </div>
  );
}
