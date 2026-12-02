import { useEffect, useState, type CSSProperties } from 'react';
import { Gamepad2, ShieldCheck } from 'lucide-react';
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
  art: string;
  accent: string;
  limits?: (stats: GameStats) => string;
  returnPct?: (stats: GameStats) => number | undefined;
}

const GAMES: GameCard[] = [
  {
    to: '/battles',
    title: 'Баттлы кейсов + Боты',
    kicker: '2–4 игрока · Крейзи · Боты 24/7',
    text: 'Синхронное вскрытие одного кейса с живыми соперниками или мгновенный вызов ботов арены без ожидания.',
    art: '/art/modes/bot-arena.jpg',
    accent: '#ff3d6e',
  },
  {
    to: '/changer',
    title: 'Обменник скинов',
    kicker: 'до 12 предметов · без рандома',
    text: 'Гарантированный обмен любых дропов со склада на конкретный выбранный скин из каталога CS2.',
    art: '/art/modes/changer.jpg',
    accent: '#5be3c8',
  },
  {
    to: '/upgrade',
    title: 'Апгрейд',
    kicker: 'до 4 скинов · ×50',
    text: 'Обмен предметов инвентаря на дорогой скин с фиксированным шансом в калибровочном кольце.',
    art: '/art/modes/upgrade.jpg',
    accent: '#86df5a',
    returnPct: (stats) => (stats.upgrade?.edge === undefined ? undefined : 1 - stats.upgrade.edge),
  },
  {
    to: '/contract',
    title: 'Контракты',
    kicker: '3–10 скинов',
    text: 'Сборка мелких дропов в один предмет каталога внутри открытой ценовой вилки.',
    art: '/art/modes/contract.jpg',
    accent: '#f2c14e',
  },
  {
    to: '/crash',
    title: 'Краш',
    kicker: 'авто-кэшаут до ×100',
    text: 'Экспоненциальный рост множителя в реальном времени — забирайте выплату в любой момент до срыва.',
    art: '/art/modes/crash.jpg',
    accent: '#ff7a45',
    limits: (stats) => `${stats.crash?.minStake ?? 10}–${stats.crash?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.crash?.rtp,
  },
  {
    to: '/mines',
    title: 'Мины',
    kicker: 'поле 5×5',
    text: 'Двадцать пять ячеек сейфа: каждый открытый кристалл умножает банк, кэшаут доступен после первого хода.',
    art: '/art/modes/mines.jpg',
    accent: '#86df5a',
    limits: (stats) => `${stats.mines?.minStake ?? 10}–${stats.mines?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.mines?.rtp,
  },
  {
    to: '/plinko',
    title: 'Плинко',
    kicker: '12 рядов · 3 риска',
    text: 'Пирамида штифтов и 13 слотов выплат с переключением волатильности от ровной до экстремальной.',
    art: '/art/modes/plinko.jpg',
    accent: '#f2c14e',
    limits: (stats) => `${stats.plinko?.minStake ?? 10}–${stats.plinko?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.plinko?.rtp,
  },
  {
    to: '/wheel',
    title: 'Колесо',
    kicker: '8 секторов · до ×10',
    text: 'Восемь калиброванных секторов с открытыми вероятностями и мгновенным расчётом чистого итога.',
    art: '/art/modes/wheel.jpg',
    accent: '#ff3d6e',
    limits: (stats) => `${stats.wheel?.minStake ?? 10}–${stats.wheel?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.wheel?.rtp,
  },
  {
    to: '/dice',
    title: 'Кости',
    kicker: 'диапазон 2–95%',
    text: 'Точная настройка порога броска 0–100: чем уже выбранный коридор, тем выше множитель выплаты.',
    art: '/art/modes/dice.jpg',
    accent: '#86df5a',
    limits: (stats) => `${stats.dice?.minStake ?? 10}–${stats.dice?.maxStake ?? 20_000}`,
    returnPct: (stats) => stats.dice?.rtp,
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
          <span className="eyebrow">Игровая арена</span>
          <h1>Восемь режимов на одном балансе</h1>
          <p>
            В каждом раунде сразу видны списанная ставка, валовая выплата и чистый результат по счёту — без скрытых
            удержаний и двусмысленных множителей.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          <ShieldCheck size={15} /> Проверка HMAC
        </Link>
      </div>

      <div className="gamesHero">
        <div className="gamesHeroMark" aria-hidden="true">
          <Gamepad2 size={26} />
        </div>
        <div>
          <b>Единый кошелёк для скинов и быстрых раундов</b>
          <p>Продайте дроп из кейса на баланс или отправьте его напрямую в апгрейд, контракт либо баттл.</p>
        </div>
        {user ? (
          <button className="btn btnGreen" onClick={() => setDepositOpen(true)}>
            Пополнить счёт
          </button>
        ) : (
          <Link className="btn btnPrimary" to="/bonus">
            Забрать бонус
          </Link>
        )}
      </div>

      <div className="gamesGrid">
        {GAMES.map((game) => {
          const value = game.returnPct?.(stats);
          return (
            <Link
              className="gameHubCard gameHubCardVisual"
              to={game.to}
              key={game.to}
              style={{ '--game-accent': game.accent } as CSSProperties}
            >
              <div className="gameHubArtWrap">
                <img className="gameHubArt" src={game.art} alt="" loading="lazy" decoding="async" />
                <span className="gameHubKicker">{game.kicker}</span>
              </div>
              <div className="gameHubBody">
                <b>{game.title}</b>
                <p>{game.text}</p>
                <span className="gameHubMeta">
                  {game.limits && <em>{game.limits(stats)} капель</em>}
                  {value !== undefined && <em className="gameHubRtp">RTP {Math.round(value * 100)}%</em>}
                  <i>Открыть →</i>
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      <section className="panel gamesFoot">
        <div>
          <span className="eyebrow">Криптографическая проверка</span>
          <h2>Каждый исход воспроизводится в браузере</h2>
          <p>
            Хеш серверного сида публикуется до ставки, сам сид раскрывается при ротации. Любой спин, бросок или
            открытие кейса проверяется через Web Crypto на странице честности.
          </p>
        </div>
        <Link className="btn" to="/fair">
          Проверить раунд
        </Link>
      </section>
    </div>
  );
}
