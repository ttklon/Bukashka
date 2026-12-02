import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, Info, ShieldCheck, Sparkles } from 'lucide-react';
import type { PlinkoRisk } from '../../shared/plinko.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { loseSound, tick, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';
import { BalanceRoundBar } from '../components/RoundMoneyBar.tsx';

interface PlinkoConfig {
  rows: number;
  risks: PlinkoRisk[];
  tables: Record<PlinkoRisk, number[]>;
  minStake: number;
  maxStake: number;
  edge: number;
  rtp: number;
}

interface PlinkoFeedEntry {
  id: string;
  name: string;
  payout: number;
  multiplier: number;
  slot: number;
  risk: PlinkoRisk;
  at: string;
}

interface PlinkoResult {
  path: ('left' | 'right')[];
  slot: number;
  stake: number;
  multiplier: number;
  payout: number;
  balance: number;
  nonce: number;
  clientSeed: string;
  serverSeedHash: string;
  roll: string;
}

const RISK_RU: Record<PlinkoRisk, string> = { low: 'низкий', medium: 'средний', high: 'высокий' };
const STAKE_CHIPS = [50, 100, 500, 2000];

export function Plinko() {
  const { user, requireUser, refresh, toast, setAuthOpen, reduceMotion } = useApp();
  const [config, setConfig] = useState<PlinkoConfig | null>(null);
  const [feed, setFeed] = useState<PlinkoFeedEntry[]>([]);
  const [risk, setRisk] = useState<PlinkoRisk>('medium');
  const [stake, setStake] = useState('100');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PlinkoResult | null>(null);
  const [history, setHistory] = useState<PlinkoResult[]>([]);
  const [ball, setBall] = useState({ left: 50, top: 0 });
  const [animating, setAnimating] = useState(false);
  const timers = useRef<number[]>([]);

  const load = useCallback(async () => {
    try {
      const payload = await api.get<{ config: PlinkoConfig; feed: PlinkoFeedEntry[] }>('/api/plinko');
      setConfig(payload.config);
      setFeed(payload.feed);
    } catch {
      toast('Не удалось загрузить плинко', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void load();
    return () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    };
  }, [load]);

  const animate = (payload: PlinkoResult) => {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current = [];
    if (reduceMotion) {
      setBall({ left: ((payload.slot + 0.5) / 13) * 100, top: 86 });
      setResult(payload);
      if (payload.payout > payload.stake) winSound(payload.multiplier >= 10 ? 'Extraordinary' : 'Classified');
      else if (payload.payout < payload.stake) loseSound();
      void refresh();
      void load();
      return;
    }
    setAnimating(true);
    setResult(null);
    const targetLeft = ((payload.slot + 0.5) / 13) * 100;
    setBall({ left: 50, top: 0 });
    payload.path.forEach((_step, index) => {
      const timer = window.setTimeout(() => {
        const progress = (index + 1) / payload.path.length;
        setBall({ left: 50 + (targetLeft - 50) * progress, top: progress * 86 });
        tick(0.45);
        if (index === payload.path.length - 1) {
          setAnimating(false);
          setResult(payload);
          if (payload.payout > payload.stake) winSound(payload.multiplier >= 10 ? 'Extraordinary' : 'Classified');
          else if (payload.payout < payload.stake) loseSound();
          void refresh();
          void load();
        }
      }, 65 * (index + 1));
      timers.current.push(timer);
    });
  };

  const drop = async () => {
    if (!requireUser() || !config || busy) return;
    const amount = Math.round(Number(stake));
    if (!Number.isFinite(amount) || amount < config.minStake || amount > config.maxStake) {
      toast(`Ставка от ${money(config.minStake)} до ${money(config.maxStake)}`, 'error');
      return;
    }
    if (user && user.balance < amount) {
      toast('Недостаточно средств на балансе', 'error');
      return;
    }
    setBusy(true);
    try {
      const payload = await api.post<PlinkoResult>(
        '/api/plinko',
        { stake: amount, risk },
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      setHistory((current) => [payload, ...current].slice(0, 8));
      animate(payload);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      } else {
        toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const table = config?.tables[risk] ?? [];
  const bestChance = table.length ? Math.max(...table) : 0;
  const activeSlot = result?.slot ?? null;

  return (
    <div className="container page plinkoPage">
      <div className="minesHead">
        <div>
          <span className="eyebrow">Плинко</span>
          <h1>Шарик решает, вы забираете</h1>
          <p>
            Пирамида из 12 рядов и 13 лунок с мгновенным расчётом множителя. Выбирайте профиль волатильности — таблица
            коэффициентов и Provably Fair ролл открыты до броска.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          <ShieldCheck size={15} /> Проверка честности
        </Link>
      </div>

      <div className="plinkoLayout">
        <section className="panel plinkoBoardCard" aria-label="Поле плинко">
          <div className="plinkoRiskTabs" role="tablist" aria-label="Риск">
            {(config?.risks ?? ['low', 'medium', 'high']).map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={risk === item}
                className={`plinkoRisk${risk === item ? ' isOn' : ''}`}
                onClick={() => !busy && !animating && setRisk(item)}
                disabled={busy || animating}
              >
                {RISK_RU[item]}
              </button>
            ))}
          </div>

          <div className="plinkoBoard">
            <div className="plinkoPegs" aria-hidden="true">
              {Array.from({ length: config?.rows ?? 12 }, (_, row) => (
                <div className="plinkoRow" key={row} style={{ paddingInline: `${(11 - row) * 3.2}%` }}>
                  {Array.from({ length: row + 3 }, (_, peg) => (
                    <span className="plinkoPeg" key={peg} />
                  ))}
                </div>
              ))}
            </div>
            <span
              className={`plinkoBall${animating ? ' isFalling' : ''}`}
              style={{ left: `${ball.left}%`, top: `${ball.top}%` }}
              aria-hidden="true"
            />
            <div className="plinkoSlots" style={{ gridTemplateColumns: `repeat(${table.length || 13}, minmax(0, 1fr))` }}>
              {table.map((multiplier, slot) => (
                <span
                  key={slot}
                  className={`plinkoSlot${activeSlot === slot ? ' isWin' : ''}`}
                  title={`слот ${slot}: ×${multiplier}`}
                >
                  {multiplier >= 10 ? Math.round(multiplier) : multiplier.toFixed(2)}×
                </span>
              ))}
            </div>
          </div>

          <div className="plinkoBoardFoot">
            <span>
              <Info size={13} aria-hidden="true" /> максимум ×{bestChance.toFixed(2)} · лимит {money(config?.minStake ?? 0)}–{money(config?.maxStake ?? 0)}
            </span>
            {result && (
              <b className={result.payout > result.stake ? 'fairGood' : result.payout < result.stake ? 'fairBad' : ''}>
                ×{result.multiplier.toFixed(2)} ·{' '}
                {result.payout >= result.stake
                  ? `+${money(result.payout - result.stake)}`
                  : `−${money(result.stake - result.payout)}`}
              </b>
            )}
          </div>
          {result && <BalanceRoundBar stake={result.stake} payout={result.payout} balance={result.balance} />}
        </section>

        <aside className="plinkoControls">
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
                disabled={busy || animating}
                aria-label="Ставка в ₽"
              />
            </label>
            <div className="minesChips">
              {STAKE_CHIPS.filter((value) => !config || value <= config.maxStake).map((value) => (
                <button key={value} type="button" className="btn btnSm" onClick={() => setStake(String(value))} disabled={busy || animating}>
                  {money(value)}
                </button>
              ))}
              <button
                type="button"
                className="btn btnSm"
                onClick={() => setStake(String(Math.min(user?.balance ?? 0, config?.maxStake ?? 20000)))}
                disabled={busy || animating || !user}
              >
                Макс
              </button>
            </div>
            <button className="btn btnPrimary btnBlock plinkoDrop" onClick={() => void drop()} disabled={busy || animating}>
              <ArrowDown size={16} /> {animating ? 'Шарик летит…' : busy ? 'Запускаем…' : 'Бросить шарик'}
            </button>
          </section>

          <section className="panel plinkoFair">
            <h2>Честность и последние</h2>
            <p>Результат зафиксирован сервером в момент запуска — пересчитать его можно на странице проверки.</p>
            {history.length > 0 && (
              <div className="plinkoHistory">
                {history.map((entry, index) => (
                  <span key={`${entry.nonce}-${index}`} className={entry.payout > 0 ? 'isWin' : ''}>
                    ×{entry.multiplier.toFixed(2)}
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="panel plinkoFeed">
            <h2>Забрали</h2>
            {feed.length === 0 ? (
              <p className="minesEmpty">Пока пусто — первый множитель будет здесь.</p>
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

      <section className="panel plinkoRules">
        <h2><Sparkles size={15} /> Как это работает</h2>
        <div className="plinkoRulesGrid">
          <p>Каждый ряд — один независимый поворот влево или вправо. Двенадцать шагов дают слот 0–12.</p>
          <p>Вероятность слота — биномиальная: центр выпадает чаще, края реже. Множители это компенсируют.</p>
          <p>Выплата фиксируется сразу: шарик не может «застрять», а сервер не пересчитывает результат.</p>
        </div>
      </section>
    </div>
  );
}
