import { useCallback, useEffect, useRef, useState } from 'react';
import { Dices, Info, ShieldCheck, Sparkles } from 'lucide-react';
import {
  diceMultiplier,
  dicePayout,
  diceThreshold,
  type DiceDirection,
} from '../../shared/dice.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { loseSound, tick, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';

interface DiceConfig {
  minStake: number;
  maxStake: number;
  minChance: number;
  maxChance: number;
  directions: DiceDirection[];
  edge: number;
  rtp: number;
}

interface DiceFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  roll: number;
  chance: number;
  direction: DiceDirection;
  at: string;
}

interface DiceResult {
  win: boolean;
  stake: number;
  roll: number;
  threshold: number;
  chance: number;
  direction: DiceDirection;
  multiplier: number;
  payout: number;
  balance: number;
  nonce: number;
  clientSeed: string;
  serverSeedHash: string;
}

const STAKE_CHIPS = [50, 100, 500, 2000];
const CHANCE_CHIPS = [10, 25, 50, 75, 90];

export function Dice() {
  const { user, requireUser, refresh, toast, setAuthOpen, reduceMotion } = useApp();
  const [config, setConfig] = useState<DiceConfig | null>(null);
  const [feed, setFeed] = useState<DiceFeedEntry[]>([]);
  const [stake, setStake] = useState('100');
  const [chance, setChance] = useState(50);
  const [direction, setDirection] = useState<DiceDirection>('under');
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [displayRoll, setDisplayRoll] = useState<number | null>(null);
  const [result, setResult] = useState<DiceResult | null>(null);
  const [history, setHistory] = useState<DiceResult[]>([]);
  const spinTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const payload = await api.get<{ config: DiceConfig; feed: DiceFeedEntry[] }>('/api/dice');
      setConfig(payload.config);
      setFeed(payload.feed);
    } catch {
      toast('Не удалось загрузить кости', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void load();
    return () => {
      if (spinTimer.current) window.clearInterval(spinTimer.current);
    };
  }, [load]);

  const stakeNumber = Math.round(Number(stake));
  const validStake = Number.isFinite(stakeNumber) && stakeNumber >= (config?.minStake ?? 10) && stakeNumber <= (config?.maxStake ?? 20000);
  const edge = config?.edge ?? 0.05;
  const multiplier = diceMultiplier(chance, edge);
  const potential = validStake ? dicePayout(stakeNumber, chance, edge) : 0;
  const threshold = diceThreshold(direction, chance);

  const resetResult = () => {
    setResult(null);
    setDisplayRoll(null);
  };

  const roll = async () => {
    if (!requireUser() || !config || busy) return;
    if (!validStake) {
      toast(`Ставка от ${money(config.minStake)} до ${money(config.maxStake)}`, 'error');
      return;
    }
    if (user && user.balance < stakeNumber) {
      toast('Недостаточно капель на балансе', 'error');
      return;
    }
    setBusy(true);
    setRolling(true);
    setResult(null);
    if (!reduceMotion) {
      spinTimer.current = window.setInterval(() => {
        setDisplayRoll(Math.round(Math.random() * 9999) / 100);
      }, 55);
    }
    try {
      const payload = await api.post<DiceResult>(
        '/api/dice',
        { stake: stakeNumber, chance, direction },
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      if (!reduceMotion) await new Promise((resolve) => window.setTimeout(resolve, 480));
      if (spinTimer.current) window.clearInterval(spinTimer.current);
      spinTimer.current = null;
      setDisplayRoll(payload.roll);
      setResult(payload);
      setHistory((current) => [payload, ...current].slice(0, 8));
      tick(0.8);
      if (payload.win) winSound(payload.multiplier >= 10 ? 'Extraordinary' : 'Classified');
      else loseSound();
      void refresh();
      void load();
    } catch (error) {
      if (spinTimer.current) window.clearInterval(spinTimer.current);
      spinTimer.current = null;
      if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      } else {
        toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      }
    } finally {
      setRolling(false);
      setBusy(false);
    }
  };

  const marker = displayRoll ?? result?.roll ?? null;

  return (
    <div className="container page dicePage">
      <div className="minesHead">
        <div>
          <span className="eyebrow">Кости</span>
          <h1>Один бросок — ваш шанс</h1>
          <p>
            Выберите шанс и сторону: кость выбрасывает число от 0 до 99,99. Меньше шанс — больше множитель,
            маржа {Math.round((config?.edge ?? 0.05) * 100)} % уже внутри, а ролл считается из HMAC.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          <ShieldCheck size={15} /> Проверка честности
        </Link>
      </div>

      <div className="diceLayout">
        <section className="panel diceStage" aria-label="Бросок костей">
          <div className="diceDirection" role="tablist" aria-label="Сторона выигрыша">
            <button
              type="button"
              role="tab"
              aria-selected={direction === 'under'}
              className={direction === 'under' ? 'isOn' : ''}
              onClick={() => {
                setDirection('under');
                resetResult();
              }}
              disabled={busy}
            >
              Меньше <b>{chance}</b>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={direction === 'over'}
              className={direction === 'over' ? 'isOn' : ''}
              onClick={() => {
                setDirection('over');
                resetResult();
              }}
              disabled={busy}
            >
              Больше <b>{threshold}</b>
            </button>
          </div>

          <div className={`diceBoard${result ? (result.win ? ' isWin' : ' isLose') : ''}${rolling ? ' isRolling' : ''}`}>
            <div className="diceValue" aria-live="polite">
              {marker === null ? '—' : marker.toFixed(2)}
            </div>
            <div className="diceRange">
              <div className="diceRangeTrack">
                <span
                  className="diceRangeWin"
                  style={
                    direction === 'under'
                      ? { left: 0, width: `${chance}%` }
                      : { left: `${100 - chance}%`, width: `${chance}%` }
                  }
                />
                {marker !== null && <span className="diceMarker" style={{ left: `${Math.min(100, Math.max(0, marker))}%` }} />}
              </div>
              <div className="diceRangeScale" aria-hidden="true">
                <span>0</span>
                <span>25</span>
                <span>50</span>
                <span>75</span>
                <span>100</span>
              </div>
            </div>
            <div className="diceOutcomeLine">
              {result ? (
                <>
                  <b className={result.win ? 'fairGood' : 'fairBad'}>{result.win ? 'выигрыш' : 'мимо'}</b>
                  <span>
                    {result.direction === 'under' ? '<' : '≥'} {result.threshold} · ×{result.multiplier.toFixed(2)}
                  </span>
                </>
              ) : rolling ? (
                <span>кость катится…</span>
              ) : (
                <span>
                  выигрыш: ролл {direction === 'under' ? `< ${chance}` : `≥ ${threshold}`}
                </span>
              )}
            </div>
          </div>

          <div className="diceStageFoot">
            <span>
              <Info size={13} aria-hidden="true" /> RTP {Math.round((config?.rtp ?? 0.95) * 100)}% · шанс{' '}
              {chance}% · множитель ×{multiplier.toFixed(2)}
            </span>
            {result && (
              <b className={result.payout > 0 ? 'fairGood' : 'fairBad'}>
                {result.payout > 0 ? `+${money(result.payout)}` : `−${money(result.stake)}`}
              </b>
            )}
          </div>
        </section>

        <aside className="diceControls">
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
                onChange={(event) => setStake(event.target.value)}
                disabled={busy}
                aria-label="Ставка в каплях"
              />
            </label>
            <div className="minesChips">
              {STAKE_CHIPS.filter((value) => !config || value <= config.maxStake).map((value) => (
                <button key={value} type="button" className="btn btnSm" onClick={() => setStake(String(value))} disabled={busy}>
                  {money(value)}
                </button>
              ))}
              <button
                type="button"
                className="btn btnSm"
                onClick={() => setStake(String(Math.min(user?.balance ?? 0, config?.maxStake ?? 20000)))}
                disabled={busy || !user}
              >
                Макс
              </button>
            </div>

            <div className="diceChanceHead">
              <span>Шанс выигрыша</span>
              <b>{chance}%</b>
            </div>
            <input
              className="diceRangeInput"
              type="range"
              min={config?.minChance ?? 2}
              max={config?.maxChance ?? 95}
              step={1}
              value={chance}
              onChange={(event) => {
                setChance(Number(event.target.value));
                resetResult();
              }}
              disabled={busy}
              aria-label="Шанс выигрыша"
            />
            <div className="diceChanceChips">
              {CHANCE_CHIPS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`btn btnSm${chance === value ? ' isOn' : ''}`}
                  onClick={() => {
                    setChance(value);
                    resetResult();
                  }}
                  disabled={busy}
                >
                  {value}%
                </button>
              ))}
            </div>

            <div className="dicePreview">
              <div>
                <span>множитель</span>
                <b>×{multiplier.toFixed(2)}</b>
              </div>
              <div>
                <span>потенциально</span>
                <b>{money(potential)}</b>
              </div>
            </div>

            <button className="btn btnPrimary btnBlock diceRollBtn" onClick={() => void roll()} disabled={busy || !validStake}>
              <Dices size={17} /> {rolling ? 'Кость катится…' : busy ? 'Считаем…' : 'Бросить кость'}
            </button>
          </section>

          <section className="panel diceFair">
            <h2>Честность и последние</h2>
            <div className="diceSeeds">
              <span>nonce {result?.nonce ?? '—'}</span>
              <span title={result?.serverSeedHash ?? ''}>{(result?.serverSeedHash ?? '—').slice(0, 10)}…</span>
            </div>
            <p>Ролл — первые 8 символов HMAC, переведённые в 0–99,99. Сид раскрывается после ротации.</p>
            {history.length > 0 && (
              <div className="diceHistory">
                {history.map((entry, index) => (
                  <span key={`${entry.nonce}-${index}`} className={entry.win ? 'isWin' : ''}>
                    {entry.roll.toFixed(2)}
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
                    <span className="minesFeedMult">×{entry.multiplier.toFixed(2)}</span>
                    <span className="minesFeedPayout"><DropGlyph size={10} /> {money(entry.payout)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <section className="panel diceRules">
        <h2><Sparkles size={15} /> Как читать бросок</h2>
        <div className="diceRulesGrid">
          <p>Выигрышная зона — зелёная полоса. Для «меньше» это 0–{chance}, для «больше» — {threshold}–100.</p>
          <p>Множитель = 95 % ÷ шанс. Поэтому низкий шанс платит больше, но выпадает реже.</p>
          <p>Каждый бросок — новый nonce и новый HMAC. Повтор с тем же Idempotency-Key не спишет второй раз.</p>
        </div>
      </section>
    </div>
  );
}
