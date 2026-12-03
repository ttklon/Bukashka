import { useCallback, useEffect, useMemo, useState } from 'react';
import { Crown, LogIn, Swords, Users, X } from 'lucide-react';
import type { CaseSummary, Item } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { DropGlyph } from '../components/Coins.tsx';
import { ItemRoundBar } from '../components/RoundMoneyBar.tsx';
import { BATTLE_RULE_META, battleReveal, normalizeBattleRule, type BattleRuleMode } from '../../shared/battle.ts';

interface BattlePlayerView {
  userId: string;
  name: string;
  avatar: string;
  team?: 0 | 1;
  isBot?: boolean;
  item: Item | null;
  roundDrops?: Item[];
  value: number;
  roll: string | null;
}

export interface BattleView {
  id: string;
  caseId: string;
  caseName: string;
  caseImage: string;
  rounds?: { caseId: string; caseName: string; caseImage: string; price: number }[];
  roundCount?: number;
  price: number;
  seats: number;
  teamMode?: boolean;
  winningTeam?: 0 | 1 | null;
  rule?: BattleRuleMode;
  jackpotDraw?: {
    winningTicket: number;
    unit: number;
    shares: { index: number; chance: number; ticketFrom: number; ticketTo: number }[];
  } | null;
  status: 'waiting' | 'finished' | 'cancelled';
  createdAt: string;
  finishedAt: string | null;
  winnerId: string | null;
  winnerName: string | null;
  totalValue: number;
  seedHash: string;
  seed: string | null;
  startsAt: string | null;
  stepMs?: number;
  visibility: 'public' | 'private';
  code: string | null;
  mine: boolean;
  players: BattlePlayerView[];
}

interface BattlesPayload {
  open: BattleView[];
  recent: BattleView[];
  mine: BattleView[];
  seats: number[];
}

function initial(name: string) {
  return (name.trim()[0] ?? 'B').toUpperCase();
}

function Avatar({ player, size = 34 }: { player: { name: string; avatar: string }; size?: number }) {
  return (
    <span className={`battleAvatar${player.avatar ? ' battleAvatarImage' : ''}`} style={{ width: size, height: size }}>
      {player.avatar ? <img loading="lazy" decoding="async" src={player.avatar} alt="" referrerPolicy="no-referrer" /> : initial(player.name)}
    </span>
  );
}

function seatsWord(count: number) {
  if (count === 2) return 'дуэль';
  if (count === 3) return 'тройка';
  return 'четвёрка';
}

function BattleResult({
  battle,
  viewerId,
  sellbackRate,
  onRematch,
  onClose,
}: {
  battle: BattleView;
  viewerId?: string | null;
  sellbackRate: number;
  onRematch?: (battle: BattleView) => void;
  onClose: () => void;
}) {
  const stepMs = battle.stepMs ?? 1600;
  const [now, setNow] = useState(() => Date.now());
  const state = battleReveal(battle.finishedAt, battle.players.length, stepMs, now);
  const activeRule = normalizeBattleRule(battle.rule);
  const isCrazy = activeRule === 'crazy';

  // Пока идёт вскрытие — тикаем; после финала таймер не нужен.
  useEffect(() => {
    if (state.done) return;
    const timer = setInterval(() => setNow(Date.now()), 160);
    return () => clearInterval(timer);
  }, [state.done]);

  const revealedPlayers = battle.players.filter((_, index) => index < state.revealed);
  const shownValue = revealedPlayers.reduce((sum, player) => sum + (player.value ?? 0), 0);
  const rows = state.done
    ? [...battle.players].sort((a, b) => {
        if (activeRule === 'jackpot') {
          if (a.userId === battle.winnerId) return -1;
          if (b.userId === battle.winnerId) return 1;
        }
        if (activeRule === 'terminal') {
          const aLast = a.roundDrops?.[a.roundDrops.length - 1]?.price ?? a.value;
          const bLast = b.roundDrops?.[b.roundDrops.length - 1]?.price ?? b.value;
          return bLast - aLast;
        }
        return isCrazy ? a.value - b.value : b.value - a.value;
      })
    : battle.players;

  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modalCard modalWide battleModal" role="dialog" aria-modal="true" aria-label="Результат баттла">
        <div className="modalHead">
          <div>
            <h2>
              {battle.status === 'cancelled'
                ? 'Баттл отменён'
                : state.done
                  ? `Победитель: ${battle.winnerName}`
                  : 'Вскрываем кейсы…'}
            </h2>
            <p className="modalSub">
              {battle.caseName} · {battle.players.length} участника · {BATTLE_RULE_META[activeRule].label} (
              {BATTLE_RULE_META[activeRule].short}) · банк {money(battle.totalValue)} ₽
              {!state.done && ` · на столе ${money(shownValue)}`}
            </p>
            {state.done && activeRule === 'jackpot' && battle.jackpotDraw && (
              <p className="modalSub" style={{ color: 'var(--gold)', fontWeight: 700, marginTop: 4 }}>
                Билет Джекпота #{String(battle.jackpotDraw.winningTicket).padStart(5, '0')} из 100 000
              </p>
            )}
          </div>
          <button className="iconBtn" onClick={onClose} aria-label="Закрыть">
            <X size={18} />
          </button>
        </div>

        {!state.done && (
          <div className="battleRevealProgress">
            <div
              className="battleRevealTrack"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={state.total}
              aria-valuenow={state.revealed}
              aria-label="Скины вскрыты"
            >
              <span style={{ width: `${state.total ? (state.revealed / state.total) * 100 : 0}%` }} />
            </div>
            <span className="battleRevealStep" aria-live="polite">
              {state.revealed} из {state.total} · шаг {(stepMs / 1000).toFixed(1)} с
            </span>
          </div>
        )}

        <div className="battleReveal">
          {rows.map((player, index) => {
            const seat = battle.players.indexOf(player);
            const shown = state.done || seat < state.revealed;
            const active = !state.done && seat === state.current;
            return (
              <div
                key={player.userId}
                className={`battleRevealRow${shown && player.userId === battle.winnerId ? ' battleRevealWin' : ''}${
                  shown ? ' battleRevealShown' : ''
                }${active ? ' battleRevealActive' : ''}`}
                style={{ animationDelay: `${Math.min(index, 4) * 90}ms` }}
              >
                <span className="battleRevealPlace">{shown ? index + 1 : seat + 1}</span>
                <Avatar player={player} size={30} />
                <span className="battleRevealName">
                  {player.name}
                  {player.isBot && <em className="botSeatBadge">БОТ</em>}
                  {shown && player.userId === battle.winnerId && <Crown size={14} className="battleCrown" />}
                </span>
                {shown ? (
                  player.item ? (
                    <span className="battleRevealItem">
                      <img
                        src={player.item.image}
                        alt={player.item.name}
                        style={{ boxShadow: `inset 0 -2px 0 ${RARITY_TINT[player.item.rarity]}` }}
                      />
                      <span>
                        <b>{shortName(player.item.name)}</b>
                        <em>
                          <DropGlyph size={10} /> {money(player.value)}
                          {(player.roundDrops?.length ?? 0) > 1 ? ` · ${player.roundDrops!.length} скина` : ''}
                        </em>
                      </span>
                    </span>
                  ) : (
                    <span className="battleRevealItem">—</span>
                  )
                ) : (
                  <span className="battleRevealItem battleRevealPendingItem">
                    <span className="battleRevealSkeleton" aria-hidden="true" />
                    <span>
                      <b>{active ? 'вскрывает…' : 'ждёт очереди'}</b>
                      <em>скин скрыт</em>
                    </span>
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {state.done && battle.winnerId !== null && viewerId && battle.players.some((p) => p.userId === viewerId) && (
          <ItemRoundBar
            spent={battle.price}
            itemValue={battle.winnerId === viewerId ? battle.totalValue : 0}
            sellbackRate={sellbackRate}
            spentLabel="взнос"
            gotLabel="банк скинами"
          />
        )}

        {state.done && battle.winnerId !== null && (
          <p className="modalNote">
            Все {battle.players.length} скина уже в инвентаре победителя. Проверка честности: seed{' '}
            <code>{battle.seed ?? 'скрыт'}</code>, хеш <code>{battle.seedHash.slice(0, 16)}…</code> —{' '}
            <Link to="/fair">как пересчитать</Link>.
          </p>
        )}

        <div className="modalActions">
          {battle.mine && <Link className="btn btnSm" to="/inventory">В инвентарь</Link>}
          {state.done && onRematch && (
            <button
              className="btn btnSm"
              onClick={() => {
                onClose();
                onRematch(battle);
              }}
            >
              Повторить стол
            </button>
          )}
          <Link className="btn btnSm" to={`/battle/${battle.id}`}>
            Страница баттла
          </Link>
          <button className="btn btnGreen btnSm" onClick={onClose}>
            {state.done ? 'Продолжить' : 'Смотреть вскрытие'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Battles() {
  const { user, toast, setAuthOpen, refresh } = useApp();
  const economy = useEconomy();
  const [payload, setPayload] = useState<BattlesPayload | null>(null);
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [caseId, setCaseId] = useState(() => new URLSearchParams(window.location.search).get('case') ?? '');
  const [seriesIds, setSeriesIds] = useState<string[]>([]);
  const [seats, setSeats] = useState(2);
  const [teamMode, setTeamMode] = useState(false);
  const [rule, setRule] = useState<BattleRuleMode>('high');
  const [withBots, setWithBots] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<BattleView | null>(null);
  const [mode, setMode] = useState<'public' | 'private'>('public');
  const [lobbyPassword, setLobbyPassword] = useState('');
  const [joinCode, setJoinCode] = useState(() => new URLSearchParams(window.location.search).get('code')?.toUpperCase() ?? '');
  const [joinPassword, setJoinPassword] = useState('');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tick, setTick] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setPayload(await api.get<BattlesPayload>('/api/battles'));
    } catch {
      setPayload({ open: [], recent: [], mine: [], seats: [2, 3, 4] });
    }
  }, []);

  useEffect(() => {
    void load();
    void api
      .get<{ cases: CaseSummary[] }>('/api/cases')
      .then((data) => {
        setCases(data.cases);
        setCaseId((current) => {
          if (current && data.cases.some((c) => c.id === current)) return current;
          return data.cases[0]?.id || '';
        });
      })
      .catch(() => undefined);
  }, [load]);

  useEffect(() => {
    const source = new EventSource('/api/feed/stream');
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { type?: string; battle?: BattleView };
        if (data.type !== 'battle' || !data.battle) return;
        void load();
        if (data.battle.mine && data.battle.status !== 'waiting') setResult(data.battle);
      } catch {
        // поток может прислать ping или дроп — не наша забота
      }
    };
    return () => source.close();
  }, [load]);

  const countdownActive = Boolean(payload?.open.some((battle) => battle.startsAt));
  useEffect(() => {
    if (!countdownActive) return;
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [countdownActive]);

  const secondsLeft = (battle: BattleView) =>
    battle.startsAt ? Math.max(0, Math.ceil((new Date(battle.startsAt).getTime() - tick) / 1000)) : 0;

  const chosen = useMemo(() => cases.find((entry) => entry.id === caseId) ?? null, [cases, caseId]);
  const activeSeries = useMemo(() => {
    const ids = seriesIds.length > 0 ? seriesIds : chosen ? [chosen.id] : [];
    return ids.map((id) => cases.find((entry) => entry.id === id)).filter((entry): entry is CaseSummary => Boolean(entry));
  }, [cases, chosen, seriesIds]);
  const totalSeriesPrice = useMemo(
    () => activeSeries.reduce((sum, entry) => sum + entry.price, 0),
    [activeSeries],
  );

  const addRound = () => {
    if (!chosen) return;
    setSeriesIds((prev) => {
      const base = prev.length > 0 ? prev : [chosen.id];
      if (base.length >= 5) return base;
      return [...base, chosen.id];
    });
  };

  const removeRoundAt = (idx: number) => {
    setSeriesIds((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next;
    });
  };

  const act = async (key: string, path: string, body?: unknown) => {
    setBusy(key);
    try {
      const response = await api.post<{ battle: BattleView }>(path, body);
      await Promise.all([load(), refresh()]);
      if (response.battle.status === 'finished') setResult(response.battle);
      return response.battle;
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось', 'error');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!user) return setAuthOpen(true);
    if (activeSeries.length === 0) return;
    const caseIds = activeSeries.map((entry) => entry.id);
    const created = await act('create', '/api/battles', {
      caseId: caseIds[0],
      caseIds,
      seats: teamMode ? 4 : seats,
      teamMode,
      rule,
      withBots,
      visibility: mode,
      password: mode === 'private' ? lobbyPassword : '',
    });
    if (!created) return;
    if (withBots) {
      toast(`Серия из ${caseIds.length} р. с ботами запущена!`, 'ok');
    } else if (created.visibility === 'private') {
      setInviteCode(created.code);
      setJoinCode(created.code ?? '');
      setLobbyPassword('');
      toast('Приватное лобби создано — отправьте другу код', 'ok');
    } else {
      toast(`Лобби на ${seats} создано — зовите соперников или вызовите бота`, 'ok');
    }
  };

  const rematch = async (prevBattle: BattleView) => {
    if (!user) return setAuthOpen(true);
    const caseIds =
      prevBattle.rounds && prevBattle.rounds.length > 0
        ? prevBattle.rounds.map((r) => r.caseId)
        : [prevBattle.caseId];
    await act('create', '/api/battles', {
      caseId: caseIds[0],
      caseIds,
      seats: prevBattle.seats,
      rule: prevBattle.rule ?? 'high',
      withBots: true,
      visibility: 'public',
    });
  };

  const summonBots = async (battle: BattleView) => {
    if (!user) return setAuthOpen(true);
    const updated = await act(`bot:${battle.id}`, `/api/battles/${battle.id}/bot`, { fillAll: true });
    if (updated) toast('Боты сели за стол — вскрываем кейсы!', 'ok');
  };

  const join = async (battle: BattleView) => {
    if (!user) return setAuthOpen(true);
    const joined = await act(battle.id, `/api/battles/${battle.id}/join`, battle.visibility === 'private' ? { password: joinPassword } : undefined);
    if (joined) toast('Ставка принята', 'ok');
  };

  const leave = async (battle: BattleView) => {
    const left = await act(battle.id, `/api/battles/${battle.id}/leave`);
    if (left) toast('Ставка возвращена на баланс', 'ok');
  };

  const joinByCode = async () => {
    if (!user) return setAuthOpen(true);
    if (!joinCode.trim()) return toast('Введите код лобби', 'error');
    const joined = await act('joinCode', '/api/battles/join', { code: joinCode.trim().toUpperCase(), password: joinPassword });
    if (joined) {
      setJoinCode('');
      setJoinPassword('');
      setInviteCode(null);
      toast('Вы в лобби — ждём остальных', 'ok');
    }
  };

  const copyInvite = async () => {
    if (!inviteCode) return;
    const link = `${window.location.origin}/battles?code=${inviteCode}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast(`Код лобби: ${inviteCode}`, 'ok');
    }
  };

  const openBattles = payload?.open ?? [];
  const recent = payload?.recent ?? [];
  const mine = (payload?.mine ?? []).filter((battle) => battle.status === 'waiting');

  return (
    <div className="container page battlesPage">
      <section className="battleHero modeHeroBand">
        <img
          className="modeHeroArt"
          src={teamMode ? '/art/modes/team-battle.jpg' : '/art/modes/multi-battle.jpg'}
          alt=""
          loading="eager"
          decoding="async"
        />
        <div className="modeHeroCopy">
          <span className="eyebrow">
            <Swords size={14} /> {teamMode ? 'Командные баттлы 2×2 · Альфа vs Браво' : 'Мульти-кейс Баттлы · До 5 раундов · Боты 24/7'}
          </span>
          <h1>{teamMode ? 'Командная дуэль 2×2 — делите общий банк пополам' : 'Собери серию до 5 кейсов — забери весь банк стола'}</h1>
          <p>
            {teamMode
              ? 'Две команды по 2 игрока синхронно вскрывают серию кейсов. Пара с лучшей суммарной стоимостью дропа (или минимальной в Крейзи) забирает все скины стола поровну.'
              : 'От 2 до 4 участников синхронно вскрывают от 1 до 5 кейсов подряд. В классике банк забирает максимальная сумма дропа, в Крейзи — минимальная. Сажай за стол ботов в один клик.'}
          </p>
        </div>
        <div className="battleHeroStats">
          <div>
            <span>Открытых столов</span>
            <b>{openBattles.length}</b>
          </div>
          <div>
            <span>Сыграно</span>
            <b>{recent.length}</b>
          </div>
          <div>
            <span>Боты арены</span>
            <b>Мгновенно</b>
          </div>
        </div>
      </section>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }} aria-label="Быстрый старт баттла">
        <button
          type="button"
          className="btn btnSm btnGreen"
          disabled={busy !== null || cases.length === 0}
          onClick={async () => {
            if (!user) return setAuthOpen(true);
            const knifeCase =
              [...cases].find((c) => /нож|karambit|butterfly|bayonet|knife/i.test(`${c.name} ${c.topItem?.name ?? ''}`)) ??
              [...cases].sort((a, b) => b.price - a.price)[Math.min(3, cases.length - 1)] ??
              cases[0];
            if (!knifeCase) return;
            const created = await act('quick-knife', '/api/battles', {
              caseId: knifeCase.id,
              caseIds: [knifeCase.id],
              seats: 2,
              teamMode: false,
              rule: 'high',
              withBots: true,
              visibility: 'public',
            });
            if (created) toast(`★ Ножевая дуэль 1v1 запущена (${knifeCase.name})!`, 'ok');
          }}
        >
          ★ Дуэль на ножах 1v1 ({money(([...cases].find((c) => /нож|karambit|butterfly|bayonet|knife/i.test(`${c.name} ${c.topItem?.name ?? ''}`)) ?? cases[0])?.price ?? 0)} ₽)
        </button>
        <button
          type="button"
          className="btn btnSm"
          disabled={busy !== null || cases.length === 0}
          onClick={async () => {
            if (!user) return setAuthOpen(true);
            const fastCase = [...cases].sort((a, b) => a.price - b.price)[Math.min(2, cases.length - 1)] ?? cases[0];
            if (!fastCase) return;
            const created = await act('quick-crazy', '/api/battles', {
              caseId: fastCase.id,
              caseIds: [fastCase.id],
              seats: 2,
              teamMode: false,
              rule: 'crazy',
              withBots: true,
              visibility: 'public',
            });
            if (created) toast(`Крейзи-дуэль 1v1 запущена (${fastCase.name})!`, 'ok');
          }}
        >
          Крейзи 1v1 с ботом (меньше берёт банк)
        </button>
        <button
          type="button"
          className="btn btnSm"
          disabled={busy !== null || cases.length === 0}
          onClick={async () => {
            if (!user) return setAuthOpen(true);
            const midCase = [...cases].sort((a, b) => a.price - b.price)[Math.min(5, cases.length - 1)] ?? cases[0];
            if (!midCase) return;
            const created = await act('quick-team', '/api/battles', {
              caseId: midCase.id,
              caseIds: [midCase.id],
              seats: 4,
              teamMode: true,
              rule: 'high',
              withBots: true,
              visibility: 'public',
            });
            if (created) toast(`Командный баттл 2×2 с ботами запущен!`, 'ok');
          }}
        >
          Команда 2×2 с ботами
        </button>
      </div>

      <section className="battleCreate" aria-label="Создать баттл">
        <div className="battleField battleSeriesField">
          <span>Кейсы в серии ({activeSeries.length}/5)</span>
          <div className="battleSeriesRow">
            <select
              value={caseId}
              onChange={(event) => {
                const nextId = event.target.value;
                setCaseId(nextId);
                setSeriesIds((prev) => (prev.length <= 1 ? [nextId] : prev));
              }}
            >
              {cases.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · {money(entry.price)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btnSm"
              onClick={addRound}
              disabled={!chosen || activeSeries.length >= 5}
              title="Добавить ещё один раунд с этим кейсом (до 5 раундов)"
            >
              + Раунд
            </button>
          </div>
          {activeSeries.length > 1 && (
            <div className="battleRoundTray" aria-label="Раунды серии">
              {activeSeries.map((entry, idx) => (
                <button
                  key={`${entry.id}-${idx}`}
                  type="button"
                  className="battleRoundChip"
                  onClick={() => removeRoundAt(idx)}
                  title="Убрать раунд"
                >
                  <img src={entry.image} alt="" />
                  <span>Р{idx + 1}: {entry.name}</span>
                  <X size={11} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="battleField">
          <span>Формат</span>
          <div className="battleSeatsPicker" role="group" aria-label="Количество игроков">
            {[2, 3, 4].map((count) => (
              <button
                key={count}
                className={`battleSeatBtn${!teamMode && seats === count ? ' battleSeatBtnOn' : ''}`}
                onClick={() => {
                  setTeamMode(false);
                  setSeats(count);
                }}
                aria-pressed={!teamMode && seats === count}
              >
                <Users size={13} /> {count}
              </button>
            ))}
            <button
              className={`battleSeatBtn${teamMode ? ' battleSeatBtnOn' : ''}`}
              onClick={() => {
                setTeamMode(true);
                setSeats(4);
              }}
              aria-pressed={teamMode}
              title="Командный баттл 2 на 2 (Альфа против Браво)"
            >
              2×2
            </button>
          </div>
        </div>

        <div className="battleField">
          <span>Правило</span>
          <div className="battleSeatsPicker" role="group" aria-label="Правило победы">
            <button
              className={`battleSeatBtn${rule === 'high' ? ' battleSeatBtnOn' : ''}`}
              onClick={() => setRule('high')}
              aria-pressed={rule === 'high'}
              title={BATTLE_RULE_META.high.hint}
            >
              Классика
            </button>
            <button
              className={`battleSeatBtn${rule === 'crazy' ? ' battleSeatBtnOn isCrazy' : ''}`}
              onClick={() => setRule('crazy')}
              aria-pressed={rule === 'crazy'}
              title={BATTLE_RULE_META.crazy.hint}
            >
              Крейзи
            </button>
            <button
              className={`battleSeatBtn${rule === 'terminal' ? ' battleSeatBtnOn' : ''}`}
              onClick={() => {
                setRule('terminal');
                if (seriesIds.length < 2 && chosen) {
                  setSeriesIds([chosen.id, chosen.id]);
                }
              }}
              aria-pressed={rule === 'terminal'}
              title={BATTLE_RULE_META.terminal.hint}
            >
              Терминал
            </button>
            <button
              className={`battleSeatBtn${rule === 'jackpot' ? ' battleSeatBtnOn' : ''}`}
              onClick={() => setRule('jackpot')}
              aria-pressed={rule === 'jackpot'}
              title={BATTLE_RULE_META.jackpot.hint}
            >
              Джекпот
            </button>
          </div>
          <small style={{ color: 'var(--ink-dim)', fontSize: 11, display: 'block', marginTop: 4 }}>
            {BATTLE_RULE_META[rule].short}
          </small>
        </div>

        <div className="battleField">
          <span>Доступ</span>
          <div className="battleSeatsPicker" role="group" aria-label="Кто может войти">
            <button
              className={`battleSeatBtn${mode === 'public' ? ' battleSeatBtnOn' : ''}`}
              onClick={() => setMode('public')}
              aria-pressed={mode === 'public'}
            >
              Все
            </button>
            <button
              className={`battleSeatBtn${mode === 'private' ? ' battleSeatBtnOn' : ''}`}
              onClick={() => setMode('private')}
              aria-pressed={mode === 'private'}
            >
              По коду
            </button>
          </div>
          {mode === 'private' && (
            <input
              className="battlePasswordInput"
              type="password"
              autoComplete="off"
              maxLength={32}
              placeholder="пароль, необязательно"
              value={lobbyPassword}
              onChange={(event) => setLobbyPassword(event.target.value)}
            />
          )}
        </div>

        <div className="battleField">
          <span>Соперники</span>
          <div className="battleSeatsPicker" role="group" aria-label="Тип соперников">
            <button
              className={`battleSeatBtn${!withBots ? ' battleSeatBtnOn' : ''}`}
              onClick={() => setWithBots(false)}
              aria-pressed={!withBots}
            >
              Игроки
            </button>
            <button
              className={`battleSeatBtn${withBots ? ' battleSeatBtnOn' : ''}`}
              onClick={() => setWithBots(true)}
              aria-pressed={withBots}
              title="Пустые места мгновенно займут боты арены с тем же HMAC-SHA256"
            >
              Сразу с ботами
            </button>
          </div>
        </div>

        <div className="battleField battleCostField">
          <span>Ставка ({activeSeries.length} р.)</span>
          <b className="battleCost">
            <DropGlyph size={14} /> {activeSeries.length > 0 ? money(totalSeriesPrice) : '—'}
          </b>
          <em>{seatsWord(seats)}</em>
        </div>

        <button className="btn btnGreen battleCreateBtn" onClick={create} disabled={activeSeries.length === 0 || busy !== null}>
          {user
            ? busy === 'create'
              ? 'Запускаем…'
              : withBots
                ? 'Играть с ботами'
                : 'Создать лобби'
            : (
              <>
                <LogIn size={15} /> Войти
              </>
            )}
        </button>
      </section>

      {inviteCode && (
        <section className="battleInvite" aria-label="Код приватного лобби">
          <div>
            <span>Код вашего лобби</span>
            <b>{inviteCode}</b>
          </div>
          <button className="btn btnSm" onClick={copyInvite}>
            {copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}
          </button>
          <button className="iconBtn" onClick={() => setInviteCode(null)} aria-label="Скрыть код">
            <X size={16} />
          </button>
        </section>
      )}

      <section className="battleJoinCode" aria-label="Войти по коду">
        <label className="battleField">
          <span>Код лобби</span>
          <input
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
            placeholder="ABC123"
            maxLength={12}
            autoComplete="off"
          />
        </label>
        <label className="battleField">
          <span>Пароль</span>
          <input
            type="password"
            value={joinPassword}
            onChange={(event) => setJoinPassword(event.target.value)}
            placeholder="если задан"
            maxLength={32}
            autoComplete="off"
          />
        </label>
        <button className="btn" onClick={joinByCode} disabled={busy !== null}>
          {busy === 'joinCode' ? 'Входим…' : 'Войти по коду'}
        </button>
      </section>

      <section className="battleSection">
        <div className="battleSectionHead">
          <h2>Открытые лобби</h2>
          <span className="battleHint">Обновляется в реальном времени</span>
        </div>
        {openBattles.length === 0 ? (
          <div className="battleEmpty">
            <Swords size={26} />
            <p>Пока пусто. Создайте лобби — соперник подтянется, как только зайдёт.</p>
          </div>
        ) : (
          <div className="battleGrid">
            {openBattles.map((battle) => {
              const host = battle.players[0];
              const creator = host?.userId === user?.id;
              const joined = battle.players.some((player) => player.userId === user?.id);
              const isArena = host?.userId?.startsWith('bot:arena');
              return (
                <article key={battle.id} className={`battleCard${battle.mine ? ' battleCardMine' : ''}${isArena ? ' battleCardArena' : ''}`}>
                  <header>
                    <img src={battle.caseImage} alt="" loading="lazy" />
                    <div>
                      <b>
                        {battle.caseName}
                        {isArena && <span className="battleArenaChip">Арена · мгновенный старт</span>}
                        {battle.rule && battle.rule !== 'high' && (
                          <span className="battleCrazyChip">{BATTLE_RULE_META[normalizeBattleRule(battle.rule)].label.toLowerCase()}</span>
                        )}
                        {battle.visibility === 'private' && <span className="battlePrivateChip">по коду</span>}
                      </b>
                      <span>
                        <DropGlyph size={10} /> {money(battle.price)} · {battle.seats} игрока
                        {battle.code ? ` · ${battle.code}` : ''}
                      </span>
                    </div>
                  </header>
                  <div className="battleCardSeats">
                    {Array.from({ length: battle.seats }).map((_, index) => {
                      const player = battle.players[index];
                      return (
                        <div key={index} className={`battleSeat${player ? ' battleSeatFilled' : ''}`}>
                          {player ? (
                            <>
                              <Avatar player={player} size={30} />
                              <span title={player.name}>{player.name}</span>
                            </>
                          ) : (
                            <>
                              <span className="battleSeatEmpty">?</span>
                              <span>свободно</span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <footer>
                    <span className="battleCardMeta">
                      {host ? `хост ${host.name}` : 'нет игроков'} · банк {money(battle.price * battle.players.length)}
                    </span>
                    {battle.startsAt && battle.status === 'waiting' && (
                      <span className="battleStartBadge">старт через {secondsLeft(battle)} с</span>
                    )}
                    {joined ? (
                      <div className="battleJoinedBtns">
                        <button
                          className="btn btnGreen btnSm"
                          onClick={() => void summonBots(battle)}
                          disabled={busy !== null}
                        >
                          {busy === `bot:${battle.id}` ? 'Зовём…' : 'Вызвать бота'}
                        </button>
                        <button className="btn btnSm" onClick={() => leave(battle)} disabled={busy !== null}>
                          {creator ? 'Отменить' : 'Выйти'}
                        </button>
                      </div>
                    ) : (
                      <button className="btn btnGreen btnSm" onClick={() => join(battle)} disabled={busy !== null}>
                        {busy === battle.id ? 'Идёт…' : `Играть · ${money(battle.price)}`}
                      </button>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {mine.length > 0 && (
        <p className="battleNote">
          У вас {mine.length} открытых лобби. Пока соперник не зашёл, лобби висит в списке; отмена возвращает ставку
          полностью.
        </p>
      )}

      <section className="battleSection">
        <div className="battleSectionHead">
          <h2>Последние баттлы</h2>
          <Link className="battleHint" to="/fair">
            как проверяется честность
          </Link>
        </div>
        {recent.length === 0 ? (
          <div className="battleEmpty">
            <p>Ещё никто не играл. Первый баттл появится здесь с сидом и результатом.</p>
          </div>
        ) : (
          <div className="battleRecent">
            {recent.map((battle) => (
              <button
                key={battle.id}
                className="battleRecentRow"
                onClick={() => setResult(battle)}
                title="Показать скины и проверку честности"
              >
                <span className="battleRecentCase">
                  <img src={battle.caseImage} alt="" loading="lazy" />
                  {battle.caseName}
                </span>
                <span className="battleRecentPlayers">
                  {battle.players.map((player) => (
                    <Avatar key={player.userId} player={player} size={24} />
                  ))}
                </span>
                <span className="battleRecentWinner">
                  <Crown size={13} /> {battle.winnerName}
                  {battle.rule && battle.rule !== 'high' && (
                    <em className="battleCrazyChip">{BATTLE_RULE_META[normalizeBattleRule(battle.rule)].label.toLowerCase()}</em>
                  )}
                </span>
                <span className="battleRecentValue">
                  <DropGlyph size={11} /> {money(battle.totalValue)}
                </span>
                <span className="battleRecentTime">
                  {new Date(battle.finishedAt ?? battle.createdAt).toLocaleTimeString('ru-RU', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {result && (
        <BattleResult
          battle={result}
          viewerId={user?.id}
          sellbackRate={economy.sellbackRate}
          onRematch={(prev) => void rematch(prev)}
          onClose={() => setResult(null)}
        />
      )}
    </div>
  );
}
