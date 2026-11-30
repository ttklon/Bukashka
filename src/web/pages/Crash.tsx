import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Info, Rocket, ShieldCheck, Sparkles, Timer, TrendingUp } from 'lucide-react';
import { CRASH, crashMultiplierAt, crashPayout } from '../../shared/crash.ts';
import type { CrashResult } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { loseSound, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';

interface CrashConfig {
  minStake: number;
  maxStake: number;
  minCashout: number;
  maxMultiplier: number;
  growth: number;
  edge: number;
  rtp: number;
}

interface CrashActive {
  id: string;
  stake: number;
  startedAt: string;
  elapsedMs: number;
  current: number;
  clientSeed: string;
  serverSeedHash: string;
  nonce: number;
  autoCashout?: number | null;
  maxMultiplier: number;
  minCashout: number;
  growth: number;
}

interface CrashFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  crashPoint: number;
  at: string;
}

interface CrashSnapshot {
  config: CrashConfig;
  feed: CrashFeedEntry[];
  balance: number | null;
  active: CrashActive | null;
  last: CrashResult | null;
  serverNow: number;
}

interface CrashOutcome {
  busted: boolean;
  multiplier: number;
  payout: number;
  crashPoint: number;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  balance: number;
  last: CrashResult;
  serverNow?: number;
}

const STAKE_CHIPS = [50, 100, 500, 2000, 5000];
const AUTO_CHIPS = [1.5, 2, 3, 5, 10];

function elapsedOf(active: CrashActive, now: number): number {
  return Math.max(0, now - new Date(active.startedAt).getTime());
}

function outcomeFrom(last: CrashResult, balance: number): CrashOutcome {
  return {
    busted: last.busted,
    multiplier: last.multiplier,
    payout: last.payout,
    crashPoint: last.crashPoint,
    serverSeed: last.serverSeed ?? '',
    serverSeedHash: '',
    clientSeed: last.clientSeed ?? '',
    nonce: last.nonce ?? 0,
    balance,
    last,
  };
}

function curvePoints(elapsedMs: number, horizonMs = 60_000): string {
  const steps = 28;
  const maxElapsed = Math.max(1, Math.min(elapsedMs, horizonMs));
  const points: string[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const at = (maxElapsed / steps) * index;
    const x = Math.min(100, (at / horizonMs) * 100);
    const multiplier = crashMultiplierAt(at);
    const y = 92 - Math.min(80, Math.log2(Math.max(1, multiplier)) * 27);
    points.push(`${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return points.join(' ');
}

export function Crash() {
  const { user, requireUser, refresh, toast, setAuthOpen } = useApp();
  const [config, setConfig] = useState<CrashConfig | null>(null);
  const [feed, setFeed] = useState<CrashFeedEntry[]>([]);
  const [active, setActive] = useState<CrashActive | null>(null);
  const [outcome, setOutcome] = useState<CrashOutcome | null>(null);
  const [last, setLast] = useState<CrashResult | null>(null);
  const [stake, setStake] = useState('100');
  const [autoTarget, setAutoTarget] = useState('2');
  const [autoOn, setAutoOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [ticks, setTicks] = useState(() => Date.now());
  const offsetRef = useRef(0);
  const autoFiredRef = useRef<string | null>(null);
  const pollingRef = useRef(false);

  const applySnapshot = useCallback((snapshot: CrashSnapshot) => {
    offsetRef.current = snapshot.serverNow - Date.now();
    setConfig(snapshot.config);
    setFeed(snapshot.feed);
    setActive(snapshot.active);
    setLast(snapshot.last);
    if (snapshot.active?.autoCashout) {
      setAutoOn(true);
      setAutoTarget(String(snapshot.active.autoCashout));
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const snapshot = await api.get<CrashSnapshot>('/api/crash');
      applySnapshot(snapshot);
      setLoadError(false);
      if (snapshot.last) {
        setOutcome((current) =>
          current && current.last.id === snapshot.last?.id
            ? current
            : outcomeFrom(snapshot.last as CrashResult, snapshot.balance ?? 0),
        );
      }
    } catch {
      setLoadError(true);
      toast('Не удалось загрузить краш', 'error');
    }
  }, [applySnapshot, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const running = Boolean(active);
  const now = ticks + offsetRef.current;
  const current = active ? Math.min(config?.maxMultiplier ?? CRASH.maxMultiplier, crashMultiplierAt(elapsedOf(active, now))) : 0;

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setTicks(Date.now()), 80);
    return () => window.clearInterval(timer);
  }, [active]);

  /* Пока раунд идёт, сервер — единственный источник правды: он решает, был ли краш. */
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      try {
        const snapshot = await api.get<CrashSnapshot>('/api/crash');
        if (cancelled) return;
        offsetRef.current = snapshot.serverNow - Date.now();
        setFeed(snapshot.feed);
        setLast(snapshot.last);
        if (!snapshot.active) {
          setActive(null);
          if (snapshot.last && snapshot.last.id === active.id) {
            setOutcome(outcomeFrom(snapshot.last, snapshot.balance ?? 0));
            if (snapshot.last.busted) loseSound();
            else winSound(snapshot.last.multiplier >= 10 ? 'Extraordinary' : 'Classified');
            void refresh();
          }
        } else if (snapshot.active.id !== active.id) {
          setActive(snapshot.active);
        }
      } catch {
        /* сеть моргнула — следующий тик повторит */
      } finally {
        pollingRef.current = false;
      }
    }, 650);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [active, refresh]);

  /* Авто-кэшаут — удобство, но выплату всё равно подтверждает сервер. */
  useEffect(() => {
    if (!active || !autoOn || !config) return;
    const target = Number(autoTarget);
    if (!Number.isFinite(target) || target < config.minCashout) return;
    if (current < target) return;
    if (autoFiredRef.current === active.id) return;
    autoFiredRef.current = active.id;
    void cashout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, autoOn, autoTarget, current, config]);

  const resetOutcome = () => {
    setOutcome(null);
  };

  const start = async () => {
    if (!requireUser() || busy) return;
    const stakeNumber = Math.round(Number(stake));
    if (!config || !Number.isFinite(stakeNumber) || stakeNumber < config.minStake || stakeNumber > config.maxStake) {
      toast(`Ставка от ${money(config?.minStake ?? CRASH.minStake)} до ${money(config?.maxStake ?? CRASH.maxStake)}`, 'error');
      return;
    }
    if (user && user.balance < stakeNumber) {
      toast('Недостаточно капель на балансе', 'error');
      return;
    }
    if (autoOn) {
      const target = Number(autoTarget);
      if (!Number.isFinite(target) || target < (config?.minCashout ?? 1.01) || target > (config?.maxMultiplier ?? 100)) {
        toast(`Авто-кэшаут: цель от ×${(config?.minCashout ?? 1.01).toFixed(2)} до ×${config?.maxMultiplier ?? 100}`, 'error');
        return;
      }
    }
    setBusy(true);
    try {
      const payload = await api.post<{ active: CrashActive; balance: number; serverNow: number }>('/api/crash/start', {
        stake: stakeNumber,
        autoCashout: autoOn ? Number(autoTarget) : null,
      });
      offsetRef.current = payload.serverNow - Date.now();
      autoFiredRef.current = null;
      setActive(payload.active);
      setOutcome(null);
      setTicks(Date.now());
      void refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'crash_active') {
        await load();
        toast('Раунд уже идёт — он восстановлен', 'info');
      } else if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      } else {
        toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  async function cashout() {
    if (!requireUser() || busy || !active) return;
    setBusy(true);
    try {
      const payload = await api.post<CrashOutcome>('/api/crash/cashout', {});
      offsetRef.current = (payload.serverNow ?? Date.now()) - Date.now();
      setActive(null);
      setOutcome(payload);
      setLast(payload.last);
      if (payload.busted) {
        loseSound();
        toast(`Краш на ×${payload.crashPoint.toFixed(2)} — не успели`, 'error');
      } else {
        winSound(payload.multiplier >= 10 ? 'Extraordinary' : 'Classified');
        toast(`Забрали ×${payload.multiplier.toFixed(2)}: +${money(payload.payout)}`, 'ok');
        if (payload.payout > payload.last.stake) {
          const entry: CrashFeedEntry = {
            id: payload.last.id,
            name: user?.name ?? 'Вы',
            payout: payload.payout,
            multiplier: payload.multiplier,
            crashPoint: payload.crashPoint,
            at: payload.last.at,
          };
          setFeed((current) => [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, 12));
        }
      }
      void refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'no_round') {
        await load();
      } else if (error instanceof ApiError && error.code === 'too_early') {
        toast('Ещё чуть-чуть — забрать можно с ×1,01', 'info');
      } else if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      } else {
        toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  const stakeNumber = Math.round(Number(stake));
  const validStake = Boolean(config) && Number.isFinite(stakeNumber) && stakeNumber >= (config?.minStake ?? 0) && stakeNumber <= (config?.maxStake ?? 0);
  const livePayout = active ? crashPayout(active.stake, current) : 0;
  const canCashout = Boolean(active) && current >= (config?.minCashout ?? 1.01);
  const potentialNow = active ? livePayout : validStake ? crashPayout(stakeNumber, 2) : 0;
  const crashHistory = useMemo(() => (user?.history ?? []).filter((entry) => entry.kind === 'crash').slice(0, 10), [user?.history]);

  const displayMultiplier = active ? current : outcome ? (outcome.busted ? outcome.crashPoint : outcome.multiplier) : 1;
  const stageState = active ? 'isLive' : outcome ? (outcome.busted ? 'isBust' : 'isWin') : 'isIdle';
  const shownElapsed = active
    ? elapsedOf(active, now)
    : outcome
      ? Math.log(outcome.busted ? outcome.crashPoint : Math.max(1.01, outcome.multiplier)) / (config?.growth ?? CRASH.growth)
      : 0;
  const curve = useMemo(() => curvePoints(shownElapsed), [shownElapsed]);
  const endpoint = useMemo(() => {
    const x = Math.min(98, Math.max(2, (Math.max(0, shownElapsed) / 60_000) * 100));
    const y = 92 - Math.min(80, Math.log2(Math.max(1, displayMultiplier)) * 27);
    return { x, y };
  }, [shownElapsed, displayMultiplier]);

  return (
    <div className="container page crashPage">
      <div className="minesHead">
        <div>
          <span className="eyebrow">Краш</span>
          <h1>Множитель растёт — успейте забрать</h1>
          <p>
            Раунд стартует со ×1,00 и растёт каждую миллисекунду. Внутри — скрытая точка краша,
            маржа {Math.round((config?.edge ?? 0.05) * 100)} % уже заложена. Сервер раскрывает сид и точку после раунда.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          <ShieldCheck size={15} /> Проверить честность
        </Link>
      </div>

      {loadError && (
        <div className="noticeBar" role="alert">
          <span>Раунд не загрузился: проверьте соединение. Активная ставка на сервере не теряется.</span>
          <button type="button" className="btn btnSm" onClick={() => void load()}>
            Повторить
          </button>
        </div>
      )}

      <div className="crashLayout">
        <section className="panel crashStage" aria-label="Раунд краша">
          <div className={`crashSky ${stageState}`}>
            <div className="crashGrid" aria-hidden="true" />
            <svg className="crashChart" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="crashFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ff3d6e" stopOpacity="0.42" />
                  <stop offset="100%" stopColor="#ff3d6e" stopOpacity="0" />
                </linearGradient>
              </defs>
              {shownElapsed > 0 && (
                <>
                  <path className="crashArea" d={`${curve} L ${endpoint.x.toFixed(2)} 100 L 0 100 Z`} fill="url(#crashFill)" />
                  <path className="crashLine" d={curve} />
                </>
              )}
            </svg>

            <div className="crashTopline">
              <span className="crashLiveDot" aria-hidden="true" />
              <span>{active ? 'раунд идёт' : outcome ? (outcome.busted ? 'взрыв' : 'забрали') : 'готов к старту'}</span>
              <span className="crashNonce">{active ? `nonce ${active.nonce}` : outcome ? `nonce ${outcome.nonce || '—'}` : 'HMAC · SHA-256'}</span>
            </div>

            <div className="crashReadout" aria-live="off">
              <span>множитель</span>
              <b>×{displayMultiplier.toFixed(2)}</b>
              {active && (
                <em>
                  <Timer size={13} /> {(Math.max(0, elapsedOf(active, now)) / 1000).toFixed(1)} с
                  {active.autoCashout ? ` · авто ×${active.autoCashout.toFixed(2)}` : ''}
                </em>
              )}
            </div>

            <div className="crashRocket" style={{ left: `${endpoint.x}%`, top: `${endpoint.y}%` }} aria-hidden="true">
              <Rocket size={20} />
            </div>

            {!active && !outcome && (
              <div className="crashOverlay">
                <Rocket size={26} />
                <b>Сделайте ставку</b>
                <span>Забрать можно в любой момент до краша</span>
              </div>
            )}
            {outcome && (
              <div className="crashOverlay crashOverlayResult">
                <Flame size={24} />
                <b>{outcome.busted ? `Краш на ×${outcome.crashPoint.toFixed(2)}` : `Забрали ×${outcome.multiplier.toFixed(2)}`}</b>
                <span>{outcome.busted ? `−${money(outcome.last.stake)}` : `+${money(outcome.payout)}`}</span>
              </div>
            )}

            <div className="crashRule" aria-hidden="true">
              <span>×1</span>
              <span>×2</span>
              <span>×5</span>
              <span>×10</span>
              <span>×{config?.maxMultiplier ?? 100}</span>
            </div>
          </div>

          <div className="crashActionRow">
            {active ? (
              <button className="btn btnPrimary btnBlock crashCashout" onClick={() => void cashout()} disabled={busy || !canCashout}>
                <TrendingUp size={18} /> {busy ? 'Забираем…' : canCashout ? `Забрать ×${current.toFixed(2)} · ${money(livePayout)}` : 'Разгон ×1,00…'}
              </button>
            ) : (
              <button className="btn btnPrimary btnBlock crashStart" onClick={() => void start()} disabled={busy || !validStake}>
                <Rocket size={18} /> {busy ? 'Запускаем…' : `В раунд на ${money(stakeNumber || 0)}`}
              </button>
            )}
            <span className="crashRtp">
              <Info size={13} /> RTP {Math.round((config?.rtp ?? 0.95) * 100)}% · макс ×{config?.maxMultiplier ?? 100}
            </span>
          </div>
        </section>

        <aside className="crashSide">
          <section className="panel">
            <h2>Ставка</h2>
            <label className="minesStake">
              <DropGlyph size={13} />
              <input
                type="number"
                inputMode="numeric"
                min={config?.minStake}
                max={config?.maxStake}
                value={stake}
                onChange={(event) => {
                  setStake(event.target.value);
                  resetOutcome();
                }}
                disabled={running}
                aria-label="Ставка в каплях"
              />
            </label>
            <div className="minesChips">
              {STAKE_CHIPS.filter((value) => !config || value <= config.maxStake).map((value) => (
                <button key={value} type="button" className="btn btnSm" onClick={() => setStake(String(value))} disabled={running}>
                  {money(value)}
                </button>
              ))}
              <button
                type="button"
                className="btn btnSm"
                onClick={() => setStake(String(Math.min(user?.balance ?? 0, config?.maxStake ?? CRASH.maxStake)))}
                disabled={running || !user}
              >
                Макс
              </button>
            </div>

            <div className="crashAuto">
              <label className="crashToggle">
                <input
                  type="checkbox"
                  checked={autoOn}
                  onChange={(event) => setAutoOn(event.target.checked)}
                  disabled={running}
                />
                <span>Авто-кэшаут</span>
              </label>
              <label className="minesStake crashAutoInput">
                <span>×</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={config?.minCashout ?? 1.01}
                  step="0.1"
                  value={autoTarget}
                  onChange={(event) => setAutoTarget(event.target.value)}
                  disabled={running || !autoOn}
                  aria-label="Целевой множитель авто-кэшаута"
                />
              </label>
            </div>
            <div className="minesChips">
              {AUTO_CHIPS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`btn btnSm${Number(autoTarget) === value ? ' isOn' : ''}`}
                  onClick={() => {
                    setAutoTarget(String(value));
                    setAutoOn(true);
                  }}
                  disabled={running}
                >
                  ×{value}
                </button>
              ))}
            </div>

            <div className="dicePreview">
              <div>
                <span>{active ? 'сейчас на баланс' : 'если забрать на ×2'}</span>
                <b>{money(potentialNow)}</b>
              </div>
              <div>
                <span>баланс</span>
                <b>{money(user?.balance ?? 0)}</b>
              </div>
            </div>
          </section>

          <section className="panel crashFair">
            <h2>Честность</h2>
            <div className="diceSeeds">
              <span>nonce {active?.nonce ?? outcome?.nonce ?? '—'}</span>
              <span title={active?.serverSeedHash ?? outcome?.serverSeedHash ?? ''}>
                {(active?.serverSeedHash ?? outcome?.serverSeedHash ?? '—').slice(0, 10)}…
              </span>
            </div>
            <p>
              Точка краша = 2³² / (первые 8 hex HMAC + 1), с маржой. После раунда сид раскрывается:
              его можно проверить на странице честности.
            </p>
            {outcome?.serverSeed && (
              <code className="crashSeed">{outcome.serverSeed}</code>
            )}
            {!outcome?.serverSeed && last?.serverSeed && (
              <code className="crashSeed">{last.serverSeed}</code>
            )}
            {last && !active && (
              <div className="crashLast">
                <span>последний</span>
                <b className={last.busted ? 'fairBad' : 'fairGood'}>×{last.busted ? last.crashPoint.toFixed(2) : last.multiplier.toFixed(2)}</b>
                <span>{last.busted ? 'краш' : `+${money(last.payout)}`}</span>
              </div>
            )}
          </section>

          <section className="panel crashFeedPanel">
            <h2>Забрали</h2>
            {feed.length === 0 ? (
              <p className="minesEmpty">Первый удачный кэшаут появится здесь.</p>
            ) : (
              <ul>
                {feed.map((entry) => (
                  <li key={entry.id}>
                    <span className="minesFeedName">{entry.name}</span>
                    <span className="minesFeedMult">×{entry.multiplier.toFixed(2)}</span>
                    <span className="minesFeedPayout">
                      <DropGlyph size={10} /> {money(entry.payout)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {crashHistory.length > 0 && (
            <section className="panel crashHistoryPanel">
              <h2>Мои раунды</h2>
              <div className="crashHistory">
                {crashHistory.map((entry) => (
                  <span key={entry.id} className={entry.value > 0 ? 'isWin' : ''}>
                    {entry.value > 0 ? `+${money(entry.value)}` : 'краш'}
                  </span>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>

      <section className="panel crashRules">
        <h2><Sparkles size={15} /> Как устроен раунд</h2>
        <div className="crashRulesGrid">
          <p>
            <b>Рост.</b> Множитель = e^(0,00007 × мс), вниз до сотых: ×2 примерно на 10-й секунде,
            ×10 — на 33-й. Ставка списывается один раз при старте.
          </p>
          <p>
            <b>Точка краша.</b> HMAC-SHA256 от сида и контекста раунда даёт 8 hex; из них считается
            2³² / (int + 1) × (1 − маржа), с потолком ×100. После раунда сид раскрывается.
          </p>
          <p>
            <b>Авто-кэшаут.</b> Цель фиксируется до старта и хранится на сервере. Если точка краша выше
            цели, выплата зачисляется сама — даже если вкладка закрыта.
          </p>
        </div>
      </section>
    </div>
  );
}
