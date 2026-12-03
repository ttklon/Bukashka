import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Clock3, Flame, Gift, Sparkles, Trophy } from 'lucide-react';
import { api } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { Coins } from '../components/Coins.tsx';
import { useApp } from '../state.tsx';

interface RaceConfigView {
  enabled: boolean;
  poolPercent: number;
  maxPool: number;
  minPool: number;
  prizes: number[];
}

interface RaceLeader {
  place: number;
  name: string;
  wagered: number;
  prize: number;
}

interface RaceResultView {
  week: string;
  settledAt: string;
  ggr: number;
  pool: number;
  places: { place: number; name: string; wagered: number; prize: number }[];
}

interface RacePayload {
  config: RaceConfigView;
  week: { key: string; startAt: string; endAt: string; ggr: number; pool: number; prizePreview: number[] };
  leaders: RaceLeader[];
  past: RaceResultView[];
  generatedAt: string;
}

interface WeekendSprintContender {
  rank: number;
  name: string;
  avatar: string;
  points: number;
  bestDropName: string;
  bestDropPrice: number;
  knifeCount: number;
  reward: number;
}

interface WeekendSprintPayload {
  title: string;
  active: boolean;
  startsAt: string;
  endsAt: string;
  secondsLeft: number;
  prizePool: number;
  formulaNote: string;
  contenders: WeekendSprintContender[];
  myPoints: number;
  myRank: number | null;
}

const dateRu = (iso: string) =>
  new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long' });

function countdown(endAt: string) {
  const left = Math.max(0, new Date(endAt).getTime() - Date.now());
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  return { days, hours, minutes, ended: left <= 0 };
}

export function Race() {
  const { user, setAuthOpen } = useApp();
  const [data, setData] = useState<RacePayload | null>(null);
  const [sprint, setSprint] = useState<WeekendSprintPayload | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    void api
      .get<RacePayload>('/api/race')
      .then(setData)
      .catch(() => undefined);
    void api
      .get<WeekendSprintPayload>('/api/weekend-sprint')
      .then(setSprint)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const left = useMemo(() => (data ? countdown(data.week.endAt) : null), [data, tick]);
  const top = data?.leaders[0]?.wagered ?? 0;

  return (
    <div className="container page racePage">
      <section className="raceHero modeHeroBand">
        <img className="modeHeroArt" src="/art/modes/race-cup.jpg" alt="" loading="eager" decoding="async" />
        <div className="raceHeroText modeHeroCopy">
          <span className="eyebrow">
            <Flame size={13} aria-hidden="true" /> Гонка недели · Автовыплата в понедельник
          </span>
          <h1>Оборот решает — забери кубок недели</h1>
          <p>
            Каждое открытие кейса, баттл, апгрейд и игра поднимают вас в таблице лидеров. Призовой фонд растёт от
            активности арены и автоматически начисляется тройке чемпионов в понедельник.
          </p>
          <div className="raceHeroActions">
            <Link className="btn btnPrimary" to="/">
              Открыть кейс <ArrowRight size={15} />
            </Link>
            {!user && (
              <button className="btn" onClick={() => setAuthOpen(true)}>
                Войти и участвовать
              </button>
            )}
          </div>
        </div>
        <div className="raceHeroPrize">
          <span className="racePrizeLabel">
            <Trophy size={14} aria-hidden="true" /> Призовой фонд
          </span>
          <b>{money(data?.week.pool ?? 0)}</b>
          <span className="racePrizeHint">
            {data?.config.enabled ? `до ${money(data.week.pool)} ₽ уже в фонде` : 'акция выключена'}
          </span>
          {left && (
            <div className="raceClock" aria-live="polite">
              <Clock3 size={14} aria-hidden="true" />
              {left.ended ? (
                <span>неделя завершена, считаем итоги</span>
              ) : (
                <span>
                  осталось <b>{left.days}</b> д {String(left.hours).padStart(2, '0')}:
                  {String(left.minutes).padStart(2, '0')}
                </span>
              )}
            </div>
          )}
          {data && (
            <small className="raceWeek">
              {dateRu(data.week.startAt)} — {dateRu(data.week.endAt)} · {data.week.key}
            </small>
          )}
        </div>
      </section>

      <div className="raceGrid">
        <section className="panel raceBoard" aria-labelledby="race-board-title">
          <div className="historyHead">
            <h2 id="race-board-title">Таблица недели</h2>
            <span className="historyHint">оборот за текущую неделю · обновляется в реальном времени</span>
          </div>
          {data && data.leaders.length > 0 ? (
            <ol className="raceList">
              {data.leaders.map((leader) => (
                <li key={`${leader.place}-${leader.name}`} className={leader.place <= 3 ? `raceTop raceTop${leader.place}` : undefined}>
                  <span className="racePlace">{leader.place}</span>
                  <span className="raceName">{leader.name}</span>
                  <span className="raceBar" aria-hidden="true">
                    <i style={{ width: `${top > 0 ? Math.max(3, Math.round((leader.wagered / top) * 100)) : 0}%` }} />
                  </span>
                  <span className="raceWager">{money(leader.wagered)}</span>
                  <span className="racePrize">
                    {leader.prize > 0 ? (
                      <>
                        <Coins value={leader.prize} size={11} />
                      </>
                    ) : (
                      '—'
                    )}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="raceEmpty">
              <Sparkles size={20} aria-hidden="true" />
              <b>Неделя только началась</b>
              <p>Сделайте первое открытие — и ваше имя появится в таблице. Призы забирают первые три места.</p>
              <Link className="btn btnSm" to="/">
                Выбрать кейс
              </Link>
            </div>
          )}
        </section>

        <aside className="panel raceRules">
          <h2>Как это работает</h2>
          <ol className="raceSteps">
            <li>
              <b>1. Крутите оборот</b>
              <span>Каждое открытие, апгрейд, раскладка и баттл идут в зачёт по цене ставки.</span>
            </li>
            <li>
              <b>2. Призовой банк растёт</b>
              <span>
                Банк пополняется от общего оборота недели вплоть до {money(data?.config.maxPool ?? 50_000)} ₽.
              </span>
            </li>
            <li>
              <b>3. Понедельник — выплата</b>
              <span>Первые три места получают 50 / 30 / 20% фонда на баланс. Уведомление придёт автоматически.</span>
            </li>
          </ol>
          <div className="raceCallout">
            <Gift size={16} aria-hidden="true" />
            <span>Призы зачисляются на счёт — их можно сразу потратить на кейсы или вывести скинами.</span>
          </div>
        </aside>
      </div>

      {data && data.past.length > 0 && (
        <section className="section" aria-labelledby="race-past-title">
          <div className="sectionHead">
            <div>
              <span className="eyebrow">История</span>
              <h2 className="sectionTitle" id="race-past-title">
                Прошлые недели
              </h2>
            </div>
            <p className="sectionNote">Все выплаты прошли через леджер: сумма и получатель видны в истории профиля.</p>
          </div>
          <div className="racePast">
            {data.past.map((result) => (
              <article className="panel racePastCard" key={result.week}>
                <header>
                  <b>{result.week}</b>
                  <span>
                    фонд <Coins value={result.pool} size={10} />
                  </span>
                </header>
                {result.places.length > 0 ? (
                  <ul>
                    {result.places.map((place) => (
                      <li key={`${result.week}-${place.place}`}>
                        <span>{place.place}</span>
                        <b>{place.name}</b>
                        <em>{money(place.prize)}</em>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="racePastEmpty">На этой неделе не было оборота — фонд не сформировался.</p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {sprint && (
        <section className="panel weekendSprintSection">
          <div className="weekendSprintHead">
            <div>
              <span className="eyebrow">
                <Trophy size={13} aria-hidden="true" /> ★ Knife Weekend Sprint · Пятница–Воскресенье
              </span>
              <h2>Охота за ножами выходного дня</h2>
              <p className="weekendSprintNote">{sprint.formulaNote}</p>
            </div>
            <div className="weekendSprintPrize">
              <span>Призовой фонд</span>
              <strong><Coins value={sprint.prizePool} size={14} /></strong>
              <span className={`weekendSprintStatus ${sprint.active ? 'isLive' : 'isWait'}`}>
                {sprint.active ? '● Идёт сейчас' : '○ Старт в пятницу'}
              </span>
            </div>
          </div>

          {sprint.contenders.length > 0 ? (
            <ol className="weekendSprintList">
              {sprint.contenders.map((c) => (
                <li key={c.rank} className={c.name === user?.name ? 'isMe' : ''}>
                  <span className="wsRank">{c.rank}</span>
                  <span className="wsName">{c.name}</span>
                  {c.knifeCount > 0 && <span className="wsKnifeBadge">★ ×{c.knifeCount}</span>}
                  <span className="wsBest">{c.bestDropName || '—'}</span>
                  <span className="wsPoints">{c.points.toLocaleString('ru-RU')} очк</span>
                  <span className="wsReward">{c.reward > 0 ? `+${money(c.reward)} ₽` : ''}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="weekendSprintEmpty">
              Пока нет выбитых ножей и Covert-дропов. Открывайте VIP-синдикаты в пятницу–воскресенье!
            </p>
          )}

          {sprint.myPoints > 0 && (
            <div className="weekendSprintMe">
              Ваше место: <b>{sprint.myRank ?? '—'}</b> · {sprint.myPoints.toLocaleString('ru-RU')} очков
            </div>
          )}
        </section>
      )}
    </div>
  );
}
