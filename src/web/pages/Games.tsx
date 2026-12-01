import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Bomb,
  Dices,
  Gamepad2,
  Layers,
  Rocket,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Swords,
} from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { api } from '../lib/api.ts';
import { useApp } from '../state.tsx';

interface GameStats {
  mines?: { minStake?: number; maxStake?: number; rtp?: number };
  plinko?: { minStake?: number; maxStake?: number; rtp?: number };
  dice?: { minStake?: number; maxStake?: number; rtp?: number };
  crash?: { minStake?: number; maxStake?: number; rtp?: number };
  wheel?: { minStake?: number; maxStake?: number; rtp?: number };
  upgrade?: { edge?: number };
}

interface GameCard {
  to: string;
  title: string;
  kicker: string;
  text: string;
  icon: typeof Rocket;
  accent: string;
  limits?: (stats: GameStats) => string;
  returnPct?: (stats: GameStats) => number | undefined;
}

const GAMES: GameCard[] = [
  {
    to: '/wheel',
    title: 'Колесо',
    kicker: 'новое',
    text: 'Восемь секторов с честной шириной. От «мимо» до ×10 — один спин и мгновенная выплата.',
    icon: RotateCw,
    accent: '#ff3d6e',
    limits: (stats) => `${stats.wheel?.minStake ?? 10}–${stats.wheel?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.wheel?.rtp,
  },
  {
    to: '/crash',
    title: 'Краш',
    kicker: 'авто-кэшаут',
    text: 'Множитель растёт каждую миллисекунду. Заберите до скрытой точки — или наблюдайте, как она сгорает.',
    icon: Rocket,
    accent: '#ff7a45',
    limits: (stats) => `${stats.crash?.minStake ?? 10}–${stats.crash?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.crash?.rtp,
  },
  {
    to: '/mines',
    title: 'Мины',
    kicker: '5×5',
    text: 'Открывайте клетки и забирайте выплату до финала. Чем больше мин — тем выше множитель.',
    icon: Bomb,
    accent: '#86df5a',
    limits: (stats) => `${stats.mines?.minStake ?? 10}–${stats.mines?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.mines?.rtp,
  },
  {
    to: '/plinko',
    title: 'Плинко',
    kicker: '3 риска',
    text: 'Шарик, 12 рядов и 13 слотов. Низкий, средний или высокий риск — таблица выплат видна заранее.',
    icon: Sparkles,
    accent: '#f2c14e',
    limits: (stats) => `${stats.plinko?.minStake ?? 10}–${stats.plinko?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.plinko?.rtp,
  },
  {
    to: '/dice',
    title: 'Кости',
    kicker: 'шанс 2–95%',
    text: 'Выберите сторону и шанс: низкий шанс платит больше. Граница и множитель видны до броска.',
    icon: Dices,
    accent: '#74c0fc',
    limits: (stats) => `${stats.dice?.minStake ?? 10}–${stats.dice?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.dice?.rtp,
  },
  {
    to: '/upgrade',
    title: 'Апгрейд',
    kicker: 'до 4 предметов',
    text: 'Обменяйте несколько скинов на один дорогой. Шанс считается от стоимости, а не «на глаз».',
    icon: ArrowLeftRight,
    accent: '#c77dff',
    returnPct: (stats) => (stats.upgrade?.edge === undefined ? undefined : 1 - stats.upgrade.edge),
  },
  {
    to: '/battles',
    title: 'Баттлы',
    kicker: '2–4 игрока',
    text: 'Один кейс, общий сид и победитель, который забирает всё. Приватные лобби и живые зрители.',
    icon: Swords,
    accent: '#ff9f1c',
  },
  {
    to: '/contract',
    title: 'Раскладки',
    kicker: 'вилка 60–120%',
    text: 'Соберите один скин из нескольких. Итоговая стоимость — доля от набора, видимая до сборки.',
    icon: Layers,
    accent: '#8e8b83',
  },
];

export function Games() {
  const { user, setDepositOpen } = useApp();
  const [stats, setStats] = useState<GameStats>({});

  useEffect(() => {
    void api
      .get<GameStats>('/api/stats')
      .then(setStats)
      .catch(() => undefined);
  }, []);

  return (
    <div className="container page gamesPage">
      <div className="minesHead">
        <div>
          <span className="eyebrow">Играть</span>
          <h1>Все режимы в одном месте</h1>
          <p>
            Кейсы, апгрейд, мины, плинко, кости, колесо, краш и баттлы. У каждого режима — понятные правила,
            лимиты и проверяемый результат. Выбирайте по настроению.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          <ShieldCheck size={15} /> Как проверять
        </Link>
      </div>

      <div className="gamesHero">
        <div className="gamesHeroMark" aria-hidden="true">
          <Gamepad2 size={28} />
        </div>
        <div>
          <b>Один баланс — все режимы</b>
          <p>Капли общие: выигрыш из колеса можно сразу поставить в краш или потратить на кейс.</p>
        </div>
        {user ? (
          <button className="btn btnGreen" onClick={() => setDepositOpen(true)}>
            Пополнить
          </button>
        ) : (
          <Link className="btn btnPrimary" to="/bonus">
            Забрать бонус
          </Link>
        )}
      </div>

      <div className="gamesGrid">
        {GAMES.map((game) => {
          const Icon = game.icon;
          return (
            <Link className="gameHubCard" to={game.to} key={game.to} style={{ '--game-accent': game.accent } as React.CSSProperties}>
              <span className="gameHubIcon" aria-hidden="true">
                <Icon size={21} />
              </span>
              <span className="gameHubKicker">{game.kicker}</span>
              <b>{game.title}</b>
              <p>{game.text}</p>
              <span className="gameHubMeta">
                {game.limits && <em>{game.limits(stats)} капель</em>}
                {(() => {
                  const value = game.returnPct?.(stats);
                  return value === undefined ? null : <em className="gameHubRtp">возврат {Math.round(value * 100)}%</em>;
                })()}
                <i>Играть →</i>
              </span>
            </Link>
          );
        })}
      </div>

      <section className="panel gamesFoot">
        <div>
          <span className="eyebrow">Честность</span>
          <h2>Ролл можно пересчитать</h2>
          <p>
            До игры вы видите хеш серверного сида, после ротации — сам сид. Формула и проверка для каждого
            режима лежат на `/fair`, а исход считается на сервере, а не в анимации.
          </p>
        </div>
        <Link className="btn" to="/fair">
          Открыть проверку
        </Link>
      </section>
    </div>
  );
}
