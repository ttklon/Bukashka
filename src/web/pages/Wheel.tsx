import { useCallback, useEffect, useRef, useState } from 'react';
import { Info, RotateCw, ShieldCheck, Sparkles } from 'lucide-react';
import {
  WHEEL,
  WHEEL_SEGMENTS,
  wheelAngle,
  wheelSweep,
  type WheelSegment,
} from '../../shared/wheel.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { loseSound, tick, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';

interface WheelConfig {
  segments: (WheelSegment & { index: number; chance: number })[];
  minStake: number;
  maxStake: number;
  edge: number;
  rtp: number;
}

interface WheelFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  index: number;
  at: string;
}

interface WheelResult {
  index: number;
  multiplier: number;
  payout: number;
  stake: number;
  winning: boolean;
  balance: number;
  nonce: number;
  clientSeed: string;
  serverSeedHash: string;
}

const STAKE_CHIPS = [50, 100, 500, 2000];

/** Цвета секторов идут в том же порядке, что и веса в shared/wheel.ts. */
const SEGMENT_COLORS = [
  '#15171c',
  '#1c1f26',
  '#262b34',
  '#2d3c3b',
  '#33472f',
  '#ff3d6e',
  '#5b4a22',
  '#63323b',
];

const SEGMENT_TEXT = ['#8e8b83', '#c9c5bb', '#f6f2e9', '#d9f2d0', '#c8e8b0', '#16090e', '#f2d38a', '#ffd9df'];

function conicGradient(segments: { weight: number }[]) {
  let cursor = 0;
  const stops: string[] = [];
  segments.forEach((segment, index) => {
    const next = cursor + (segment.weight / 10_000) * 360;
    stops.push(`${SEGMENT_COLORS[index % SEGMENT_COLORS.length]} ${cursor}deg ${next}deg`);
    cursor = next;
  });
  return `conic-gradient(from 0deg, ${stops.join(', ')})`;
}

function formatChance(value: number) {
  return `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
}

function formatMultiplier(value: number) {
  if (!Number.isFinite(value) || value === 0) return '0';
  return value.toFixed(2).replace(/\.?0+$/, '');
}

export function Wheel() {
  const { user, requireUser, refresh, toast, setAuthOpen, reduceMotion } = useApp();
  const [config, setConfig] = useState<WheelConfig | null>(null);
  const [feed, setFeed] = useState<WheelFeedEntry[]>([]);
  const [stake, setStake] = useState('100');
  const [busy, setBusy] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<WheelResult | null>(null);
  const [history, setHistory] = useState<WheelResult[]>([]);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const payload = await api.get<{ config: WheelConfig; feed: WheelFeedEntry[] }>('/api/wheel');
      setConfig(payload.config);
      setFeed(payload.feed);
    } catch {
      toast('Не удалось загрузить колесо', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void load();
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [load]);

  const segments = config?.segments ?? WHEEL_SEGMENTS.map((segment, index) => ({
    ...segment,
    index,
    chance: segment.weight / 100,
  }));
  const stakeNumber = Math.round(Number(stake));
  const minStake = config?.minStake ?? WHEEL.minStake;
  const maxStake = config?.maxStake ?? WHEEL.maxStake;
  const validStake = Number.isFinite(stakeNumber) && stakeNumber >= minStake && stakeNumber <= maxStake;
  const maxMultiplier = Math.max(...segments.map((segment) => segment.multiplier));
  const maxPayout = validStake ? Math.round(stakeNumber * maxMultiplier) : 0;

  const spin = async () => {
    if (!requireUser() || !config || busy) return;
    if (!validStake) {
      toast(`Ставка от ${money(minStake)} до ${money(maxStake)} капель`, 'error');
      return;
    }
    if (user && user.balance < stakeNumber) {
      toast('Недостаточно капель на балансе', 'error');
      return;
    }
    setBusy(true);
    setResult(null);
    setSpinning(true);
    try {
      const payload = await api.post<WheelResult>(
        '/api/wheel/spin',
        { stake: stakeNumber },
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      const segment = segments[payload.index] ?? segments[0];
      const mid = wheelAngle(payload.index, segments) + wheelSweep(segment) / 2;
      const current = ((rotation % 360) + 360) % 360;
      const delta = ((-mid - current) % 360 + 360) % 360;
      setRotation(rotation + 360 * 5 + delta);
      setHistory((items) => [payload, ...items].slice(0, 8));

      const finish = () => {
        setSpinning(false);
        setResult(payload);
        tick(0.8);
        if (payload.multiplier > 1) winSound(payload.multiplier >= 5 ? 'Extraordinary' : 'Classified');
        else loseSound();
        setBusy(false);
        void refresh();
        void load();
      };
      if (reduceMotion) finish();
      else timer.current = window.setTimeout(finish, 4350);
    } catch (error) {
      setSpinning(false);
      if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      } else {
        toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      }
      setBusy(false);
    }
  };

  const hit = result?.index ?? null;

  return (
    <div className="container page wheelPage">
      <div className="minesHead">
        <div>
          <span className="eyebrow">Колесо</span>
          <h1>Восемь секторов — один спин</h1>
          <p>
            Ширина сектора на диске — это его настоящий шанс. Чем уже сектор, тем больше множитель; выплата и RTP
            видны до ставки, а ролл считается из HMAC.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          <ShieldCheck size={15} /> Проверка честности
        </Link>
      </div>

      <div className="wheelLayout">
        <section className="panel wheelStage" aria-label="Колесо удачи">
          <div className="wheelFrame">
            <div className="wheelPointer" aria-hidden="true" />
            <div
              className={`wheelDisc${spinning ? ' isSpinning' : ''}${result ? (result.multiplier > 0 ? ' isWin' : ' isLose') : ''}`}
              role="img"
              aria-label={`Колесо: ${segments.length} секторов, максимальный множитель ×${maxMultiplier}`}
              style={{
                background: conicGradient(segments),
                transform: `rotate(${rotation}deg)`,
                transition: reduceMotion ? 'none' : 'transform 4.2s cubic-bezier(.12,.72,.1,1)',
              }}
            >
              <span className="wheelTicks" aria-hidden="true" />
              {segments.map((segment, index) => {
                if (segment.weight < 300) return null;
                const start = wheelAngle(index, segments);
                const mid = start + wheelSweep(segment) / 2;
                return (
                  <span
                    key={segment.index}
                    className={`wheelLabel${hit === index ? ' isHit' : ''}`}
                    style={{
                      transform: `translate(-50%, -50%) rotate(${mid}deg) translateY(calc(var(--wheel-size) * -0.30)) rotate(${-mid}deg)`,
                      color: SEGMENT_TEXT[index % SEGMENT_TEXT.length],
                    }}
                  >
                    {segment.multiplier > 0 ? `×${formatMultiplier(segment.multiplier)}` : 'мимо'}
                  </span>
                );
              })}
            </div>
            <div className="wheelHub" aria-hidden="true">
              <DropGlyph size={22} />
              <span>BUBS</span>
            </div>
          </div>

          <div className="wheelOutcome" aria-live="polite">
            {result ? (
              result.multiplier > 0 ? (
                <>
                  <b className={result.multiplier > 1 ? 'fairGood' : ''}>×{formatMultiplier(result.multiplier)}</b>
                  <span>
                    {result.multiplier > 1
                      ? `выигрыш +${money(result.payout - result.stake)}`
                      : result.payout === result.stake
                        ? 'возврат ставки'
                        : `частичный возврат · −${money(result.stake - result.payout)}`}
                  </span>
                </>
              ) : (
                <>
                  <b className="fairBad">мимо</b>
                  <span>сектор без выплаты · −{money(result.stake)}</span>
                </>
              )
            ) : spinning ? (
              <span>колесо крутится…</span>
            ) : (
              <span>выберите ставку и запустите — результат известен серверу заранее</span>
            )}
          </div>

          <div className="wheelLegend" aria-label="Шансы секторов">
            {segments.map((segment) => (
              <span
                key={segment.index}
                className={`wheelLegendItem${hit === segment.index ? ' isHit' : ''}`}
              >
                <i style={{ background: SEGMENT_COLORS[segment.index % SEGMENT_COLORS.length] }} aria-hidden="true" />
                <b>{segment.multiplier > 0 ? `×${formatMultiplier(segment.multiplier)}` : 'мимо'}</b>
                <em>{formatChance(segment.chance)}</em>
              </span>
            ))}
          </div>

          <div className="wheelStageFoot">
            <span>
              <Info size={13} aria-hidden="true" /> RTP {Math.round((config?.rtp ?? 0.95) * 1000) / 10}% · маржа{' '}
              {Math.round((config?.edge ?? WHEEL.edge) * 100)}% · лимит {money(minStake)}–{money(maxStake)}
            </span>
            {result && (
              <b className={result.payout > result.stake ? 'fairGood' : result.payout > 0 ? '' : 'fairBad'}>
                {result.payout > result.stake
                  ? `+${money(result.payout - result.stake)}`
                  : result.payout < result.stake
                    ? `−${money(result.stake - result.payout)}`
                    : '±0'}
              </b>
            )}
          </div>
        </section>

        <aside className="wheelControls">
          <section className="panel">
            <h2>Ставка</h2>
            <label className="minesStake">
              <DropGlyph size={13} />
              <input
                type="number"
                inputMode="numeric"
                min={minStake}
                max={maxStake}
                value={stake}
                onChange={(event) => setStake(event.target.value)}
                disabled={busy}
                aria-label="Ставка в каплях"
              />
            </label>
            <div className="minesChips">
              {STAKE_CHIPS.filter((value) => value <= maxStake).map((value) => (
                <button key={value} type="button" className="btn btnSm" onClick={() => setStake(String(value))} disabled={busy}>
                  {money(value)}
                </button>
              ))}
              <button
                type="button"
                className="btn btnSm"
                onClick={() => setStake(String(Math.min(user?.balance ?? 0, maxStake)))}
                disabled={busy || !user}
              >
                Макс
              </button>
            </div>

            <div className="wheelPreview">
              <div>
                <span>макс. множитель</span>
                <b>×{formatMultiplier(maxMultiplier)}</b>
              </div>
              <div>
                <span>макс. выплата</span>
                <b>{money(maxPayout)}</b>
              </div>
            </div>

            <button className="btn btnPrimary btnBlock wheelSpinBtn" onClick={() => void spin()} disabled={busy || !validStake}>
              <RotateCw size={17} /> {busy ? 'Крутим…' : 'Крутить колесо'}
            </button>
            <p className="wheelFinePrint">Ставка списывается сразу. Выплата — по множителю сектора, без «бонусных» условий.</p>
          </section>

          <section className="panel diceFair">
            <h2>Честность и последние</h2>
            <div className="diceSeeds">
              <span>nonce {result?.nonce ?? '—'}</span>
              <span title={result?.serverSeedHash ?? ''}>{(result?.serverSeedHash ?? '—').slice(0, 10)}…</span>
            </div>
            <p>Номер сектора — первые 8 символов HMAC, разложенные по весам. Серверный сид раскрывается после ротации.</p>
            {history.length > 0 && (
              <div className="diceHistory wheelHistory">
                {history.map((entry, index) => (
                  <span key={`${entry.nonce}-${index}`} className={entry.multiplier > 1 ? 'isWin' : ''}>
                    {entry.multiplier > 0 ? `×${formatMultiplier(entry.multiplier)}` : '0'}
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="panel diceFeedPanel">
            <h2>Забрали</h2>
            {feed.length === 0 ? (
              <p className="minesEmpty">Пока пусто — первый выигрыш появится здесь.</p>
            ) : (
              <ul>
                {feed.map((entry) => (
                  <li key={entry.id}>
                    <span className="minesFeedName">{entry.name}</span>
                    <span className="minesFeedMult">×{formatMultiplier(entry.multiplier)}</span>
                    <span className="minesFeedPayout"><DropGlyph size={10} /> {money(entry.payout)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <section className="panel wheelRules">
        <h2><Sparkles size={15} /> Почему шансы честные</h2>
        <div className="diceRulesGrid">
          <p>Сумма весов — 10 000. Сектор ×10 занимает 1% диска, «мимо» — 36%. Это видно и на колесе, и в легенде.</p>
          <p>Выплата = ставка × множитель. При марже 5% средний возврат 95%: считайте длинную дистанцию, а не один спин.</p>
          <p>Ролл детерминирован: тот же nonce и сид дают тот же сектор. Повтор с тем же Idempotency-Key не спишет дважды.</p>
        </div>
      </section>
    </div>
  );
}
