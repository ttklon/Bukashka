import { useCallback, useEffect, useMemo, useState } from 'react';
import { Crown, LogIn, Swords, Users, X } from 'lucide-react';
import type { CaseSummary, Item } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';

interface BattlePlayerView {
  userId: string;
  name: string;
  avatar: string;
  item: Item | null;
  value: number;
  roll: string | null;
}

interface BattleView {
  id: string;
  caseId: string;
  caseName: string;
  caseImage: string;
  price: number;
  seats: number;
  status: 'waiting' | 'finished' | 'cancelled';
  createdAt: string;
  finishedAt: string | null;
  winnerId: string | null;
  winnerName: string | null;
  totalValue: number;
  seedHash: string;
  seed: string | null;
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
      {player.avatar ? <img src={player.avatar} alt="" referrerPolicy="no-referrer" /> : initial(player.name)}
    </span>
  );
}

function seatsWord(count: number) {
  if (count === 2) return 'дуэль';
  if (count === 3) return 'тройка';
  return 'четвёрка';
}

function BattleResult({ battle, onClose }: { battle: BattleView; onClose: () => void }) {
  const won = battle.winnerId !== null;
  const ranked = [...battle.players].sort((a, b) => b.value - a.value);
  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modalCard modalWide battleModal" role="dialog" aria-modal="true" aria-label="Результат баттла">
        <div className="modalHead">
          <div>
            <h2>{battle.status === 'cancelled' ? 'Баттл отменён' : `Победитель: ${battle.winnerName}`}</h2>
            <p className="modalSub">
              {battle.caseName} · {battle.players.length} участника · банк {money(battle.totalValue)} ₽
            </p>
          </div>
          <button className="iconBtn" onClick={onClose} aria-label="Закрыть">
            <X size={18} />
          </button>
        </div>

        <div className="battleReveal">
          {ranked.map((player, index) => (
            <div
              key={player.userId}
              className={`battleRevealRow${player.userId === battle.winnerId ? ' battleRevealWin' : ''}`}
              style={{ animationDelay: `${index * 90}ms` }}
            >
              <span className="battleRevealPlace">{index + 1}</span>
              <Avatar player={player} size={30} />
              <span className="battleRevealName">
                {player.name}
                {player.userId === battle.winnerId && <Crown size={14} className="battleCrown" />}
              </span>
              {player.item ? (
                <span className="battleRevealItem">
                  <img
                    src={player.item.image}
                    alt={player.item.name}
                    style={{ boxShadow: `inset 0 -2px 0 ${RARITY_TINT[player.item.rarity]}` }}
                  />
                  <span>
                    <b>{shortName(player.item.name)}</b>
                    <em>{money(player.item.price)} ₽</em>
                  </span>
                </span>
              ) : (
                <span className="battleRevealItem">—</span>
              )}
            </div>
          ))}
        </div>

        {won && (
          <p className="modalNote">
            Все {battle.players.length} скина уже в инвентаре победителя. Проверка честности: seed{' '}
            <code>{battle.seed ?? 'скрыт'}</code>, хеш <code>{battle.seedHash.slice(0, 16)}…</code> —{' '}
            <Link to="/fair">как пересчитать</Link>.
          </p>
        )}

        <div className="modalActions">
          {battle.mine && <Link className="btn btnSm" to="/inventory">В инвентарь</Link>}
          <button className="btn btnGreen btnSm" onClick={onClose}>
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
}

export function Battles() {
  const { user, toast, setAuthOpen, refresh } = useApp();
  const [payload, setPayload] = useState<BattlesPayload | null>(null);
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [caseId, setCaseId] = useState('');
  const [seats, setSeats] = useState(2);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<BattleView | null>(null);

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
        setCaseId((current) => current || data.cases[0]?.id || '');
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

  const chosen = useMemo(() => cases.find((entry) => entry.id === caseId) ?? null, [cases, caseId]);

  const act = async (key: string, path: string, body?: unknown) => {
    setBusy(key);
    try {
      const response = await api.post<{ battle: BattleView }>(path, body);
      await Promise.all([load(), refresh()]);
      if (response.battle.status === 'finished') setResult(response.battle);
      return true;
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось', 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!user) return setAuthOpen(true);
    if (!chosen) return;
    const ok = await act('create', '/api/battles', { caseId: chosen.id, seats });
    if (ok) toast(`Лобби на ${seats} создано — зовите соперников`, 'ok');
  };

  const join = async (battle: BattleView) => {
    if (!user) return setAuthOpen(true);
    const ok = await act(battle.id, `/api/battles/${battle.id}/join`);
    if (ok) toast('Ставка принята', 'ok');
  };

  const leave = async (battle: BattleView) => {
    const ok = await act(battle.id, `/api/battles/${battle.id}/leave`);
    if (ok) toast('Ставка возвращена на баланс', 'ok');
  };

  const openBattles = payload?.open ?? [];
  const recent = payload?.recent ?? [];
  const mine = (payload?.mine ?? []).filter((battle) => battle.status === 'waiting');

  return (
    <div className="container page battlesPage">
      <section className="battleHero">
        <div>
          <span className="eyebrow">
            <Swords size={14} /> Баттлы
          </span>
          <h1>Стенка на стенку</h1>
          <p>
            Два, три или четыре игрока открывают один и тот же кейс. Победитель — тот, чей скин дороже, — забирает
            <b> все </b>
            скины баттла в инвентарь. Ставка равна цене кейса, комиссии нет.
          </p>
        </div>
        <div className="battleHeroStats">
          <div>
            <span>Открытых лобби</span>
            <b>{openBattles.length}</b>
          </div>
          <div>
            <span>Сыграно</span>
            <b>{recent.length}</b>
          </div>
          <div>
            <span>Максимум игроков</span>
            <b>4</b>
          </div>
        </div>
      </section>

      <section className="battleCreate" aria-label="Создать баттл">
        <label className="battleField">
          <span>Кейс</span>
          <select value={caseId} onChange={(event) => setCaseId(event.target.value)}>
            {cases.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} · {money(entry.price)} ₽
              </option>
            ))}
          </select>
        </label>

        <div className="battleField">
          <span>Формат</span>
          <div className="battleSeatsPicker" role="group" aria-label="Количество игроков">
            {[2, 3, 4].map((count) => (
              <button
                key={count}
                className={`battleSeatBtn${seats === count ? ' battleSeatBtnOn' : ''}`}
                onClick={() => setSeats(count)}
                aria-pressed={seats === count}
              >
                <Users size={13} /> {count}
              </button>
            ))}
          </div>
        </div>

        <div className="battleField battleCostField">
          <span>Ставка</span>
          <b className="battleCost">
            <DropGlyph size={14} /> {chosen ? money(chosen.price) : '—'}
          </b>
          <em>{seatsWord(seats)}</em>
        </div>

        <button className="btn btnGreen battleCreateBtn" onClick={create} disabled={!chosen || busy !== null}>
          {user ? (busy === 'create' ? 'Создаём…' : 'Создать лобби') : (<><LogIn size={15} /> Войти</>)}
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
              return (
                <article key={battle.id} className={`battleCard${battle.mine ? ' battleCardMine' : ''}`}>
                  <header>
                    <img src={battle.caseImage} alt="" loading="lazy" />
                    <div>
                      <b>{battle.caseName}</b>
                      <span>
                        {money(battle.price)} ₽ · {battle.seats} игрока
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
                      {host ? `хост ${host.name}` : 'нет игроков'} · банк {money(battle.price * battle.players.length)} ₽
                    </span>
                    {joined ? (
                      <button className="btn btnSm" onClick={() => leave(battle)} disabled={busy !== null}>
                        {creator ? 'Отменить' : 'Выйти'}
                      </button>
                    ) : (
                      <button className="btn btnGreen btnSm" onClick={() => join(battle)} disabled={busy !== null}>
                        {busy === battle.id ? 'Идёт…' : `Играть · ${money(battle.price)} ₽`}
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
                </span>
                <span className="battleRecentValue">{money(battle.totalValue)} ₽</span>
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

      {result && <BattleResult battle={result} onClose={() => setResult(null)} />}
    </div>
  );
}
