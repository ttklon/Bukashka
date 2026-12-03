import { useEffect, useState } from 'react';
import { ArrowLeft, Link2, Swords, Trophy } from 'lucide-react';
import { BATTLE_RULE_META, battleReveal, normalizeBattleRule } from '../../shared/battle.ts';
import type { Item } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { DropGlyph } from '../components/Coins.tsx';
import type { BattleView } from './Battles.tsx';

function initial(name: string) {
  return (name.trim()[0] ?? 'B').toUpperCase();
}

function Avatar({ player, size = 32 }: { player: { name: string; avatar: string }; size?: number }) {
  return (
    <span className={`battleAvatar${player.avatar ? ' battleAvatarImage' : ''}`} style={{ width: size, height: size }}>
      {player.avatar ? <img loading="lazy" decoding="async" src={player.avatar} alt="" referrerPolicy="no-referrer" /> : initial(player.name)}
    </span>
  );
}

function statusLabel(battle: BattleView) {
  if (battle.status === 'cancelled') return 'отменён';
  if (battle.status === 'waiting') return battle.startsAt ? 'старт скоро' : 'ждём игроков';
  return 'завершён';
}

export function Battle({ id }: { id: string }) {
  const { toast, user, refresh } = useApp();
  const [battle, setBattle] = useState<BattleView | null>(null);
  const [missing, setMissing] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    setMissing(false);
    setBattle(null);
    void api
      .get<{ battle: BattleView }>(`/api/battles/${encodeURIComponent(id)}`)
      .then((data) => {
        if (alive) setBattle(data.battle);
      })
      .catch(() => {
        if (alive) setMissing(true);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  // Лобби живёт: вход игрока, старт и финал приходят по SSE.
  useEffect(() => {
    const source = new EventSource('/api/feed/stream');
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { type?: string; battle?: BattleView };
        if (data.type !== 'battle' || data.battle?.id !== id) return;
        setBattle(data.battle);
        setMissing(false);
      } catch {
        // ping и чужие события пропускаем
      }
    };
    return () => source.close();
  }, [id]);

  const stepMs = battle?.stepMs ?? 1600;
  const reveal = battleReveal(battle?.finishedAt ?? null, battle?.players.length ?? 0, stepMs, now);

  useEffect(() => {
    if (!battle || battle.status === 'waiting' || reveal.done) return;
    const timer = setInterval(() => setNow(Date.now()), 180);
    return () => clearInterval(timer);
  }, [battle, reveal.done]);

  const countdown = battle?.startsAt ? Math.max(0, Math.ceil((new Date(battle.startsAt).getTime() - tick) / 1000)) : 0;
  useEffect(() => {
    if (!battle?.startsAt) return;
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [battle?.startsAt]);

  const share = async () => {
    const url = `${window.location.origin}/battle/${id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Баттл ${battle?.caseName ?? ''}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast('Ссылка на баттл скопирована', 'ok');
    } catch {
      toast('Не удалось поделиться — скопируйте адрес из строки браузера', 'error');
    }
  };

  if (missing) {
    return (
      <div className="container page">
        <div className="empty">
          <h2>Баттл не найден</h2>
          <p>Ссылка устарела или лобби было отменено без участников.</p>
          <Link className="btn btnPrimary" to="/battles">
            К баттлам
          </Link>
        </div>
      </div>
    );
  }

  if (!battle) {
    return (
      <div className="container page battlePage">
        <div className="battlePageCard battleSkeleton" aria-busy="true">
          <span className="dropLine" />
          <span className="dropLine dropLineShort" />
        </div>
      </div>
    );
  }

  const mine = Boolean(user && battle.players.some((player) => player.userId === user.id));
  const rows = reveal.done ? [...battle.players].sort((a, b) => b.value - a.value) : battle.players;
  const total = battle.players.length;

  return (
    <div className="container page battlePage">
      <Link className="dropBack" to="/battles">
        <ArrowLeft size={15} /> все баттлы
      </Link>

      <section className="battlePageCard">
        <div className="battlePageHead">
          <img loading="lazy" decoding="async" src={battle.caseImage} alt="" />
          <div>
            <span className="battlePageStatus" data-status={battle.status}>
              <Swords size={13} /> {statusLabel(battle)}
              {battle.startsAt && battle.status === 'waiting' ? ` · ${countdown} с` : ''}
            </span>
            <h1>{battle.caseName}</h1>
            <p>
              {battle.players.length} из {battle.seats} мест · банк {money(battle.totalValue)} ₽ ·{' '}
              {BATTLE_RULE_META[normalizeBattleRule(battle.rule)].label} (
              {BATTLE_RULE_META[normalizeBattleRule(battle.rule)].short}) ·{' '}
              {battle.visibility === 'private' ? 'приватное лобби' : 'открытое лобби'}
            </p>
            {reveal.done && normalizeBattleRule(battle.rule) === 'jackpot' && battle.jackpotDraw && (
              <p style={{ color: 'var(--gold)', fontWeight: 700, fontSize: 13, marginTop: 4 }}>
                Выигрышный билет Джекпота: #{String(battle.jackpotDraw.winningTicket).padStart(5, '0')} из 100 000
              </p>
            )}
          </div>
          <div className="battlePageActions">
            {battle.status === 'waiting' && !mine && (
              <Link className="btn btnGreen" to="/battles">
                <Swords size={15} /> Войти в лобби
              </Link>
            )}
            {mine && battle.status === 'waiting' && (
              <button
                className="btn btnGreen"
                disabled={botBusy}
                onClick={async () => {
                  setBotBusy(true);
                  try {
                    const res = await api.post<{ battle: BattleView }>(`/api/battles/${encodeURIComponent(id)}/bot`, {
                      fillAll: true,
                    });
                    setBattle(res.battle);
                    await refresh();
                    toast('Боты за столом — открываем кейсы!', 'ok');
                  } catch {
                    toast('Не удалось вызвать бота', 'error');
                  } finally {
                    setBotBusy(false);
                  }
                }}
              >
                <Swords size={15} /> {botBusy ? 'Зовём ботов…' : 'Вызвать бота'}
              </button>
            )}
            {mine && battle.status === 'waiting' && battle.code && (
              <span className="battlePageCode">
                код <b>{battle.code}</b>
              </span>
            )}
            {mine && battle.status !== 'waiting' && (
              <Link className="btn" to="/inventory">
                Мой инвентарь
              </Link>
            )}
            <button className="btn" onClick={() => void share()}>
              <Link2 size={15} /> Поделиться
            </button>
          </div>
        </div>

        {battle.status === 'finished' && !reveal.done && (
          <div className="battleRevealProgress">
            <div className="battleRevealTrack" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={reveal.revealed}>
              <span style={{ width: `${total ? (reveal.revealed / total) * 100 : 0}%` }} />
            </div>
            <span className="battleRevealStep" aria-live="polite">
              вскрыто {reveal.revealed} из {total}
            </span>
          </div>
        )}

        <div className="battlePageGrid">
          {rows.map((player) => {
            const seat = battle.players.indexOf(player);
            const shown = battle.status !== 'finished' || reveal.done || seat < reveal.revealed;
            const winner = shown && player.userId === battle.winnerId;
            return (
              <article
                key={player.userId}
                className={`battlePagePlayer${winner ? ' battlePageWinner' : ''}${
                  !shown ? ' battlePageWaiting' : ''
                }`}
              >
                <header>
                  <Avatar player={player} size={34} />
                  <span>
                    <b>
                      {player.name}
                      {player.isBot && <em className="botSeatBadge">БОТ</em>}
                    </b>
                    <em>{player.userId === user?.id ? 'вы' : player.roll ? `roll ${player.roll.slice(0, 8)}` : 'участник'}</em>
                  </span>
                  {winner && <Trophy size={16} className="battleCrown" />}
                </header>
                {shown ? (
                  player.item ? (
                    <div className="battlePageItem">
                      <img
                        src={player.item.image}
                        alt={player.item.name}
                        referrerPolicy="no-referrer"
                        style={{ boxShadow: `inset 0 -2px 0 ${RARITY_TINT[player.item.rarity]}` }}
                      />
                      <span>
                        <b>{shortName(player.item.name)}</b>
                        <em>
                          <DropGlyph size={11} /> {money(player.value)}
                          {(player.roundDrops?.length ?? 0) > 1 ? ` · ${player.roundDrops!.length} скина` : ''}
                        </em>
                      </span>
                    </div>
                  ) : (
                    <p className="battlePageEmpty">скин не раскрыт</p>
                  )
                ) : (
                  <p className="battlePageEmpty">вскрывает…</p>
                )}
              </article>
            );
          })}
          {Array.from({ length: Math.max(0, battle.seats - battle.players.length) }).map((_, index) => (
            <article key={`seat-${index}`} className="battlePagePlayer battlePageSeat">
              <p className="battlePageEmpty">свободное место</p>
            </article>
          ))}
        </div>

        {battle.status === 'finished' && reveal.done && (
          <p className="battlePageNote">
            Победитель — <b>{battle.winnerName}</b>, все скины у него в инвентаре. Сид: <code>{battle.seed ?? 'скрыт'}</code>,
            хеш <code>{battle.seedHash.slice(0, 16)}…</code> — <Link to="/fair">пересчитать место на /fair</Link>.
          </p>
        )}
        {battle.status === 'waiting' && (
          <p className="battlePageNote">Ставки вернутся полностью, если лобби отменить до старта. Комиссии нет.</p>
        )}
        {battle.status === 'cancelled' && <p className="battlePageNote">Баттл отменён, ставки возвращены участникам.</p>}
      </section>
    </div>
  );
}
