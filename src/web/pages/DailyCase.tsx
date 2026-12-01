import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Gift,
  LockKeyhole,
  LogIn,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  Timer,
  Wallet,
} from 'lucide-react';
import type { Item } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { DropGlyph } from '../components/Coins.tsx';

interface DailyTop {
  name: string;
  image: string;
  price: number;
  tier: string;
  chance: number;
  color: string;
}

interface DailyPayload {
  enabled: boolean;
  available: boolean;
  ready: boolean;
  depositReady: boolean;
  wagerReady: boolean;
  cooldownReady: boolean;
  deposited: number;
  depositLeft: number;
  wagerSince: number;
  wagerLeft: number;
  wagerProgress: number;
  nextAt: string | null;
  msLeft: number;
  streak: number;
  claims: number;
  lastClaimAt: string | null;
  rules: { minDeposit: number; minWager: number; cooldownHours: number };
  case: {
    name: string;
    ev: number;
    items: number;
    top: DailyTop[];
  } | null;
}

interface DailyOpen {
  item: { uid: string; item: Item; caseName: string; obtainedAt: string };
  balance: number;
  roll: string;
  nonce: number;
  freeCase: DailyPayload;
}

const pad = (value: number) => String(Math.max(0, value)).padStart(2, '0');

function countdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

export function DailyCase() {
  const economy = useEconomy();
  const { user, refresh, toast, setAuthOpen, setUser } = useApp();
  const [data, setData] = useState<DailyPayload | null>(null);
  const [result, setResult] = useState<DailyOpen | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setData(await api.get<DailyPayload>('/api/bonus/free-case'));
    } catch {
      setData(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, user]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setResult(null);
  }, [user]);

  const left = data?.nextAt ? new Date(data.nextAt).getTime() - now : 0;
  const canOpen = Boolean(data?.available) && !busy;

  const open = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    setBusy(true);
    try {
      const payload = await api.post<DailyOpen>('/api/bonus/free-case/open');
      setResult(payload);
      setData(payload.freeCase);
      setUser({ ...user, balance: payload.balance });
      toast(`Кейс дня: ${payload.item.item.name}`, 'ok');
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Кейс не открылся', 'error');
      void load();
    } finally {
      setBusy(false);
    }
  };

  const rules = data?.rules ?? { minDeposit: 500, minWager: 2000, cooldownHours: 24 };
  const expectedGgr = Math.round(rules.minWager * (1 - economy.targetRtp));
  const ready = Boolean(data?.available);
  const action = !user
    ? { label: 'Войти и проверить', icon: <LogIn size={15} />, onClick: () => setAuthOpen(true), link: '' }
    : !data?.depositReady
      ? { label: 'Пополнить баланс', icon: <Wallet size={15} />, onClick: undefined, link: '/deposit' }
      : !data?.wagerReady
        ? { label: 'Сыграть до кейса', icon: <ArrowRight size={15} />, onClick: undefined, link: '/' }
        : { label: '', icon: null, onClick: undefined, link: '' };

  return (
    <div className="container page dailyPage">
      <section className="dailyHero">
        <div className="dailyHeroCopy">
          <span className="eyebrow">
            <CalendarCheck size={13} aria-hidden="true" /> Раз в 24 часа
          </span>
          <h1>
            Кейс дня.
            <br />
            <em>За оборот.</em>
          </h1>
          <p>
            Один бесплатный кейс после подтверждённого пополнения и оборота. Это не лотерея за вход и не
            «подарок», который потом отыгрывается: условия видны заранее, шансы — из того же тикета, что и у
            платных кейсов.
          </p>
          <div className="dailyHeroMeta">
            <span>
              <ShieldCheck size={13} aria-hidden="true" /> депозит от {money(rules.minDeposit)}
            </span>
            <span>
              <Timer size={13} aria-hidden="true" /> кулдаун {rules.cooldownHours} ч
            </span>
            <span>
              <Sparkles size={13} aria-hidden="true" /> EV ≈ {data?.case ? money(Math.round(data.case.ev)) : '…'}
            </span>
            <span>
              <CalendarCheck size={13} aria-hidden="true" /> серия {data?.streak ?? 0} · выдач {data?.claims ?? 0}
            </span>
          </div>
        </div>

        <div className="dailyCrate" aria-hidden="true">
          <span className="dailyCrateStripe" />
          <div className="dailyCrateLabel">
            <span>DAILY / 01</span>
            <b>0</b>
            <small>капель</small>
          </div>
          <div className="dailyCrateBody">
            <DropGlyph size={34} />
            <span>BUBS DROP</span>
          </div>
          <span className="dailyCrateSeal">
            <Sparkles size={14} /> 18+
          </span>
        </div>
      </section>

      <section className="dailyGates" aria-label="Условия кейса дня">
        <article className={`dailyGate${data?.depositReady ? ' isReady' : ''}`}>
          <span className="dailyGateIcon">
            <Wallet size={16} aria-hidden="true" />
          </span>
          <div>
            <span>01 / депозит</span>
            <b>{data?.depositReady ? 'подтверждён' : `нужно ${money(data?.depositLeft ?? rules.minDeposit)}`}</b>
            <p>
              {data?.depositReady
                ? `Пополнено ${money(data.deposited)} — условие закрыто.`
                : 'Засчитывается только оплата через провайдера, а не ручное начисление.'}
            </p>
          </div>
          {!data?.depositReady && (
            <Link className="btn btnSm" to="/deposit">
              Пополнить
            </Link>
          )}
        </article>

        <article className={`dailyGate${data?.wagerReady ? ' isReady' : ''}`}>
          <span className="dailyGateIcon">
            <ArrowRight size={16} aria-hidden="true" />
          </span>
          <div>
            <span>02 / оборот</span>
            <b>
              {data?.wagerReady
                ? 'кейс разблокирован'
                : `${money(data?.wagerSince ?? 0)} из ${money(rules.minWager)}`}
            </b>
            <p>
              {data?.wagerReady
                ? 'Оборот с прошлой выдачи набран.'
                : 'Считаются ставки в кейсах, апгрейдах, раскладках и быстрых режимах.'}
            </p>
            <span className="dailyProgress" aria-hidden="true">
              <i style={{ width: `${Math.round((data?.wagerProgress ?? 0) * 100)}%` }} />
            </span>
          </div>
        </article>

        <article className={`dailyGate${data?.cooldownReady ? ' isReady' : ''}`}>
          <span className="dailyGateIcon">
            <Timer size={16} aria-hidden="true" />
          </span>
          <div>
            <span>03 / кулдаун</span>
            <b>{data?.nextAt && !data.cooldownReady ? countdown(left) : 'готово'}</b>
            <p>
              {data?.nextAt && !data.cooldownReady
                ? 'Отсчёт от последней выдачи, а не от полуночи: без часового пояса и без очереди в 00:00.'
                : 'Можно открывать. Следующая выдача — через 24 часа после этой.'}
            </p>
          </div>
        </article>
      </section>

      <div className="dailyDesk">
        <section className="dailyPool" aria-labelledby="daily-pool-title">
          <div className="dailyPoolHead">
            <div>
              <span className="eyebrow">Содержимое</span>
              <h2 id="daily-pool-title">Что внутри</h2>
            </div>
            <span className="dailyPoolHint">
              {data?.case?.items ?? 0} предметов · шансы честные
            </span>
          </div>
          {data?.case?.top?.length ? (
            <div className="dailyTopGrid">
              {data.case.top.map((entry) => (
                <article className="dailyTopItem" key={`${entry.name}-${entry.tier}`} style={{ ['--tier' as string]: entry.color }}>
                  <div className="dailyTopImage">
                    {entry.image ? <img src={entry.image} alt="" loading="lazy" /> : <Gift size={28} />}
                  </div>
                  <span className="dailyTopTier">{entry.tier}</span>
                  <b title={entry.name}>{entry.name}</b>
                  <span className="dailyTopFoot">
                    <em>{money(entry.price)}</em>
                    <small>{entry.chance < 0.01 ? '<0.01' : entry.chance}%</small>
                  </span>
                </article>
              ))}
            </div>
          ) : (
            <div className="dailyEmpty">
              <Gift size={24} aria-hidden="true" />
              <b>Содержимое загружается</b>
              <p>Если кейс не появился, обновите страницу через минуту.</p>
            </div>
          )}
          <p className="dailyPoolNote">
            Показаны предметы разных редкостей — от базовых до самых редких. В ролле участвуют{' '}
            {data?.case?.items ?? 0} предметов, без подкрутки под игрока и без «почти выиграл».
          </p>
        </section>

        <aside className="dailyAction" aria-label="Открыть кейс дня">
          {result ? (
            <div className="dailyWin">
              <span className="eyebrow">
                <PackageCheck size={13} aria-hidden="true" /> ваш предмет
              </span>
              <div className="dailyWinImage">
                {result.item.item.image ? (
                  <img src={result.item.item.image} alt={result.item.item.name} />
                ) : (
                  <Gift size={34} />
                )}
              </div>
              <h2>{result.item.item.name}</h2>
              <p>
                {result.item.item.wear} · {money(result.item.item.price)} капель · nonce {result.nonce}
              </p>
              <div className="dailyWinActions">
                <Link className="btn btnGreen" to="/inventory">
                  В инвентарь <ArrowRight size={14} />
                </Link>
                <Link className="btn" to="/fair">
                  Проверить ролл
                </Link>
              </div>
              <span className="dailyWinNote">
                Предмет уже на аккаунте. Следующий кейс — {result.freeCase.nextAt ? countdown(new Date(result.freeCase.nextAt).getTime() - now) : 'через 24 часа'}.
              </span>
            </div>
          ) : (
            <>
              <span className="dailyActionKicker">{ready ? 'готово к открытию' : 'сейчас закрыто'}</span>
              <h2>{ready ? 'Заберите кейс' : 'Сначала условия'}</h2>
              <p>
                {ready
                  ? 'Один клик — один предмет. Цена кейса 0 капель, предмет остаётся в инвентаре.'
                  : !user
                    ? 'Войдите через Steam, чтобы увидеть свой прогресс и забрать кейс.'
                    : !data?.depositReady
                      ? 'После первого подтверждённого пополнения кейс станет доступен — без подписки и таймера на оплату.'
                      : !data?.wagerReady
                        ? 'До кейса осталось немного оборота. Это не дополнительная покупка: ставки и так идут в игру.'
                        : 'Кейс уже получен. Возвращайтесь после кулдауна.'}
              </p>
              {user && result === null && data?.available && (
                <button className="btn btnPrimary btnBlock" onClick={() => void open()} disabled={!canOpen}>
                  <LockKeyhole size={15} /> {busy ? 'Открываем…' : 'Открыть бесплатно'}
                </button>
              )}
              {user && !ready && action.link && (
                <Link className="btn btnPrimary btnBlock" to={action.link}>
                  {action.icon} {action.label}
                </Link>
              )}
              {!user && (
                <button className="btn btnPrimary btnBlock" onClick={() => setAuthOpen(true)}>
                  <LogIn size={15} /> Войти
                </button>
              )}
              {data?.nextAt && !data.cooldownReady && (
                <span className="dailyActionTimer">
                  <Timer size={13} /> следующая через {countdown(left)}
                </span>
              )}
              <span className="dailyActionFoot">
                <ShieldCheck size={12} /> без списания баланса · 18+
              </span>
              <span className="dailyActionFoot">
                <CalendarCheck size={12} /> серия — отметка привычки, без дополнительных выплат
              </span>
            </>
          )}
        </aside>
      </div>

      <section className="dailyFine">
        <div className="dailyFineMark" aria-hidden="true">
          <ShieldCheck size={18} />
          <span>честно</span>
        </div>
        <div>
          <h2>Почему такие условия</h2>
          <ul>
            <li>Кейс финансируется маржой с оборота: {money(rules.minWager)} капель ставок при расчётном возврате {Math.round(economy.targetRtp * 100)} % дают около {money(expectedGgr)} капель маржи. EV кейса — {data?.case ? money(Math.round(data.case.ev)) : '—'}, то есть выдача окупается оборотом, а не печатает деньги.</li>
            <li>Депозит от {money(rules.minDeposit)} отсекает пустые профили и мультиаккаунты. Один профиль — один кейс в 24 часа.</li>
            <li>Предмет зачисляется в инвентарь. Его можно продать или вывести по общим правилам, шансы не меняются от баланса.</li>
            <li>Кейс дня не заменяет ответственные лимиты: пауза, дневной лимит и 18+ действуют на него так же.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
