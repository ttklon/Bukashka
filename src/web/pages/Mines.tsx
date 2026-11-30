import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bomb, Gem, Info, RotateCcw, ShieldCheck } from 'lucide-react';
import type { MinesFeedEntry, MinesGameView } from '../../shared/mines.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { loseSound, tick, winSound } from '../lib/sound.ts';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';

interface MinesConfig {
  cells: number;
  minMines: number;
  maxMines: number;
  minStake: number;
  maxStake: number;
  edge: number;
  rtp: number;
  ttlMinutes: number;
}

interface MinesPayload {
  config: MinesConfig;
  active: MinesGameView | null;
  feed: MinesFeedEntry[];
  balance: number | null;
}

const PRESETS = [1, 3, 5, 10, 24];
const STAKE_CHIPS = [50, 100, 500, 2000];

export function Mines() {
  const { user, requireUser, refresh, toast, setAuthOpen } = useApp();
  const [config, setConfig] = useState<MinesConfig | null>(null);
  const [feed, setFeed] = useState<MinesFeedEntry[]>([]);
  const [game, setGame] = useState<MinesGameView | null>(null);
  const [stake, setStake] = useState('50');
  const [mineCount, setMineCount] = useState(3);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const payload = await api.get<MinesPayload>('/api/mines');
      setConfig(payload.config);
      setFeed(payload.feed);
      setGame(payload.active);
      if (payload.active) {
        setStake(String(payload.active.stake));
        setMineCount(payload.active.mineCount);
      }
    } catch {
      toast('Не удалось загрузить мины', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const numericStake = Math.round(Number(stake) || 0);
  const active = game?.status === 'active';
  const finished = Boolean(game && game.status !== 'active');
  const safeTotal = config && game ? config.cells - game.mineCount : 0;
  const nextMultiplier = game?.nextMultiplier ?? 1;

  const start = async () => {
    if (!requireUser()) return;
    if (!config) return;
    if (numericStake < config.minStake || numericStake > config.maxStake) {
      toast(`Ставка от ${money(config.minStake)} до ${money(config.maxStake)}`, 'error');
      return;
    }
    if (user && user.balance < numericStake) {
      toast('Недостаточно капель на балансе', 'error');
      return;
    }
    setBusy(true);
    try {
      const payload = await api.post<{ game: MinesGameView; balance: number }>('/api/mines/start', {
        stake: numericStake,
        mines: mineCount,
      });
      setGame(payload.game);
      tick(0.7);
      void refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      } else {
        toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
        void load();
      }
    } finally {
      setBusy(false);
    }
  };

  const reveal = async (cell: number) => {
    if (!game || game.status !== 'active' || busy || game.picks.includes(cell)) return;
    setBusy(true);
    try {
      const payload = await api.post<{ safe: boolean; cell: number; game: MinesGameView; balance: number }>(
        '/api/mines/reveal',
        { cell },
      );
      setGame(payload.game);
      if (payload.safe) {
        if (payload.game.status === 'won') {
          winSound('Classified');
          void refresh();
          void loadFeed();
        } else {
          tick(0.9);
        }
      } else {
        loseSound();
        void refresh();
      }
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      void load();
    } finally {
      setBusy(false);
    }
  };

  const loadFeed = async () => {
    try {
      const payload = await api.get<MinesPayload>('/api/mines');
      setFeed(payload.feed);
    } catch {
      /* лента не критична */
    }
  };

  const cashout = async () => {
    if (!game || game.status !== 'active' || game.picks.length === 0 || busy) return;
    setBusy(true);
    try {
      const payload = await api.post<{ game: MinesGameView; balance: number; payout: number }>(
        '/api/mines/cashout',
        {},
      );
      setGame(payload.game);
      winSound('Classified');
      void refresh();
      void loadFeed();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      void load();
    } finally {
      setBusy(false);
    }
  };

  const mines = useMemo(() => new Set(game?.mines ?? []), [game]);
  const picked = useMemo(() => new Set(game?.picks ?? []), [game]);

  return (
    <div className="container page minesPage">
      <div className="minesHead">
        <div>
          <span className="eyebrow">Мины</span>
          <h1>Пять на пять, только ваши нервы</h1>
          <p>
            Открывайте клетки, забирайте выплату в любой момент. Мины расставляет сервер по HMAC-роллу, шанс и
            следующий множитель видны до клика.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          <ShieldCheck size={15} /> Проверка честности
        </Link>
      </div>

      {loading && <div className="skeleton minesSkeleton" aria-busy="true" />}

      {!loading && (
        <div className="minesLayout">
          <section className={`minesBoardCard${finished && game?.status === 'lost' ? ' isLost' : ''}`} aria-label="Поле мин">
            <div className="minesBoardTop">
              <div className="minesMultiplier">
                <span>множитель</span>
                <b>×{(game?.multiplier ?? 1).toFixed(2)}</b>
              </div>
              <div className="minesPotential">
                <span>
                  {active
                    ? 'заберёте сейчас'
                    : game?.status === 'won'
                      ? 'выплата'
                      : game?.status === 'lost'
                        ? 'ставка сгорела'
                        : game?.status === 'expired'
                          ? 'возврат'
                          : 'потенциал'}
                </span>
                <b>
                  <DropGlyph size={12} />{' '}
                  {money(
                    active
                      ? game?.cashout ?? 0
                      : game?.status === 'won'
                        ? game.payout ?? 0
                        : game?.status === 'expired'
                          ? game.stake
                          : game?.status === 'lost'
                            ? 0
                            : numericStake,
                  )}
                </b>
              </div>
              <div className="minesStep">
                <span>{active ? 'следующая клетка' : 'мин на поле'}</span>
                <b>{active ? `×${nextMultiplier.toFixed(2)}` : game?.mineCount ?? mineCount}</b>
              </div>
            </div>

            <div className={`minesGrid${busy ? ' isBusy' : ''}`} role="grid" aria-label="25 клеток">
              {Array.from({ length: config?.cells ?? 25 }, (_, cell) => {
                const isPick = picked.has(cell);
                const isMine = finished && mines.has(cell);
                const isSafe = finished && !mines.has(cell);
                const opened = isPick || isMine;
                return (
                  <button
                    key={cell}
                    type="button"
                    className={`minesCell${isPick ? ' isSafe' : ''}${isMine ? ' isMine' : ''}${finished && isSafe && !isPick ? ' isQuiet' : ''}`}
                    onClick={() => void reveal(cell)}
                    disabled={!active || busy || isPick}
                    aria-label={
                      isPick
                        ? `Клетка ${cell + 1}: безопасно`
                        : isMine
                          ? `Клетка ${cell + 1}: мина`
                          : `Открыть клетку ${cell + 1}`
                    }
                  >
                    {isPick ? <Gem size={20} aria-hidden="true" /> : isMine ? <Bomb size={20} aria-hidden="true" /> : <span className="minesDot" aria-hidden="true" />}
                    {opened && <span className="visually-hidden">{isMine ? 'мина' : 'кристалл'}</span>}
                  </button>
                );
              })}
            </div>

            <div className="minesActions">
              {active ? (
                <button className="btn btnPrimary btnBlock" onClick={() => void cashout()} disabled={busy || game.picks.length === 0}>
                  {game.picks.length === 0 ? 'Откройте клетку' : `Забрать ${money(game.cashout)}`}
                </button>
              ) : (
                <button className="btn btnPrimary btnBlock" onClick={() => void start()} disabled={busy}>
                  {finished ? <><RotateCcw size={16} /> Ещё раунд</> : 'Начать раунд'}
                </button>
              )}
            </div>
            <p className="minesBoardHint">
              {active
                ? `Открыто ${game?.picks.length ?? 0} из ${safeTotal}. Раунд живёт ${config?.ttlMinutes ?? 30} минут — при закрытии вкладки ставка вернётся.`
                : finished
                  ? game?.status === 'won'
                    ? `Забрали ×${(game?.multiplier ?? 1).toFixed(2)} — ${money(game?.payout ?? 0)} капель.`
                    : game?.status === 'expired'
                      ? 'Раунд истёк, ставка вернулась на баланс.'
                      : 'Мина. В следующий раз можно забрать раньше.'
                  : 'Выберите ставку и число мин справа, затем открывайте клетки.'}
            </p>
          </section>

          <aside className="minesSide">
            <section className="panel minesSetup" aria-label="Ставка">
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
                  disabled={active || busy}
                  aria-label="Ставка в каплях"
                />
              </label>
              <div className="minesChips">
                {STAKE_CHIPS.filter((value) => !config || value <= config.maxStake).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="btn btnSm"
                    onClick={() => setStake(String(value))}
                    disabled={active || busy}
                  >
                    {money(value)}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btnSm"
                  onClick={() => setStake(String(Math.min(user?.balance ?? 0, config?.maxStake ?? 20000)))}
                  disabled={active || busy || !user}
                >
                  Макс
                </button>
              </div>

              <h2 className="minesSubhead">Мин на поле</h2>
              <div className="minesChips">
                {PRESETS.filter((value) => !config || (value >= config.minMines && value <= config.maxMines)).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`btn btnSm${mineCount === value ? ' isOn' : ''}`}
                    onClick={() => setMineCount(value)}
                    disabled={active || busy}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <input
                className="minesRange"
                type="range"
                min={config?.minMines ?? 1}
                max={config?.maxMines ?? 24}
                value={mineCount}
                onChange={(event) => setMineCount(Number(event.target.value))}
                disabled={active || busy}
                aria-label="Количество мин"
              />
              <p className="minesEdge">
                <Info size={13} aria-hidden="true" /> Маржа {Math.round((config?.edge ?? 0.05) * 100)}% · RTP{' '}
                {Math.round((config?.rtp ?? 0.95) * 100)}% · множитель растёт с каждой клеткой
              </p>
            </section>

            <section className="panel minesFair" aria-label="Честность">
              <h2>Честность раунда</h2>
              <dl>
                <div>
                  <dt>Сид сервера</dt>
                  <dd title={game?.serverSeedHash ?? ''}>{(game?.serverSeedHash ?? '—').slice(0, 12)}…</dd>
                </div>
                <div>
                  <dt>Ваш сид</dt>
                  <dd>{game?.clientSeed ?? '—'}</dd>
                </div>
                <div>
                  <dt>Nonce</dt>
                  <dd>{game?.nonce ?? '—'}</dd>
                </div>
              </dl>
              <p>Позиции мин выводятся из HMAC-ролла. После ротации сида хеш раскрывается и раунд можно пересчитать.</p>
            </section>

            <section className="panel minesFeed" aria-label="Последние выигрыши">
              <h2>Забрали</h2>
              {feed.length === 0 ? (
                <p className="minesEmpty">Пока никто не забрал — будьте первым.</p>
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
          </aside>
        </div>
      )}

      <section className="minesRules" aria-label="Правила">
        <h2>Как считаются мины</h2>
        <div className="minesRulesGrid">
          <article>
            <b>1. Ставка и мины</b>
            <p>Ставка списывается сразу, позиции мин фиксируются до первого клика. Число мин нельзя поменять в раунде.</p>
          </article>
          <article>
            <b>2. Множитель</b>
            <p>Каждая безопасная клетка умножает выплату на честный шанс: 25/22 для трёх мин. Маржа {Math.round((config?.edge ?? 0.05) * 100)}% уже внутри.</p>
          </article>
          <article>
            <b>3. Забрать</b>
            <p>Выплата приходит на баланс в один клик. Если открыть мину — раунд заканчивается, ставка сгорает.</p>
          </article>
          <article>
            <b>4. Автономность</b>
            <p>Раунд не зависит от других игроков и переживает перезагрузку сервера: зависшие ставки возвращаются автоматически.</p>
          </article>
        </div>
      </section>
    </div>
  );
}
