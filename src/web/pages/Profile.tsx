import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  CalendarCheck,
  Check,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  Gamepad2,
  Gift,
  KeyRound,
  Lock,
  LogIn,
  Package,
  Share2,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { AchievementCategory, AchievementView } from '../../shared/achievements.ts';
import { sessionLimitRu, type SessionView } from '../../shared/sessions.ts';
import { levelProgress } from '../../shared/level.ts';
import { referralLink } from '../../shared/partner.ts';
import { api, ApiError } from '../lib/api.ts';
import { dateRu, money, percent } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { Coins, DropGlyph } from '../components/Coins.tsx';

interface AchievementFacts {
  opens: number;
  best: number;
  upgrades: number;
  contracts: number;
  battles: number;
  sales: number;
  depositedTotal: number;
  inventoryCount: number;
  creditedInvites: number;
  level: number;
  dailyStreak: number;
  inventoryValue: number;
  bonusReceived: number;
  dailyClaims: number;
  lastDailyAt: string | null;
  streakReward?: {
    streak: number;
    daysToReward: number;
    reward: number;
    ready: boolean;
    claimed: boolean;
    reason: string | null;
  };
}

interface AchievementPayload {
  achievements: AchievementView[];
  unlocked: number;
  total: number;
  next: AchievementView | null;
  facts: AchievementFacts;
}

interface CaseProgressRow {
  caseId: string;
  name: string;
  opens: number;
  spent: number;
  won: number;
  best: number;
  lastAt: string;
  mastery: {
    title: string;
    progress: number;
    next: { title: string; opens: number; left: number } | null;
  };
}

interface ReferralSummary {
  code: string;
  invited: number;
  credited: number;
  earned: number;
  pending: number;
  partner: { tier: { name: string; color: string }; percent: number; next: { name: string; minCredited: number } | null };
}

const CATEGORY_ICON: Record<AchievementCategory, typeof Award> = {
  start: KeyRound,
  game: Gamepad2,
  collection: Package,
  social: Users,
  progress: TrendingUp,
};

const KIND_LABEL: Record<string, string> = {
  open: 'Кейс',
  upgrade: 'Апгрейд',
  contract: 'Раскладка',
  sale: 'Продажа',
  bonus: 'Бонус',
  withdraw: 'Вывод',
  deposit: 'Пополнение',
  battle: 'Баттл',
  mines: 'Мины',
  plinko: 'Плинко',
  dice: 'Кости',
  crash: 'Краш',
  wheel: 'Колесо',
};

function when(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return `${dateRu(value)} · ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
}

function factText(view: AchievementView): string {
  if (view.unlocked) return 'получено';
  const value = Math.round(view.value);
  const target = Math.round(view.target);
  if (view.metric === 'best' || view.metric === 'depositedTotal') {
    return `${money(Math.min(value, target))} из ${money(target)}`;
  }
  return `${value} из ${target} ${view.unit}`;
}

export function Profile() {
  const { user, loading, refresh, setAuthOpen, setDepositOpen, toast } = useApp();
  const [data, setData] = useState<AchievementPayload | null>(null);
  const [referral, setReferral] = useState<ReferralSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [publicOn, setPublicOn] = useState(Boolean(user?.publicProfile));
  const [publicBusy, setPublicBusy] = useState(false);
  const [streakBusy, setStreakBusy] = useState(false);
  const [caseRows, setCaseRows] = useState<CaseProgressRow[]>([]);
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [sessionLimit, setSessionLimit] = useState(20);
  const [sessionBusy, setSessionBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setData(null);
      setReferral(null);
      return;
    }
    let alive = true;
    void Promise.all([
      api.get<AchievementPayload>('/api/me/achievements'),
      api.get<ReferralSummary>('/api/me/referral').catch(() => null),
    ])
      .then(([achievements, referralData]) => {
        if (!alive) return;
        setData(achievements);
        setReferral(referralData);
      })
      .catch((error) => {
        if (alive) toast(error instanceof ApiError ? error.message : 'Профиль не загрузился', 'error');
      });
    return () => {
      alive = false;
    };
  }, [user?.id, toast]);

  useEffect(() => {
    setPublicOn(Boolean(user?.publicProfile));
  }, [user?.publicProfile]);

  useEffect(() => {
    if (!user) {
      setCaseRows([]);
      setSessions([]);
      return;
    }
    let alive = true;
    void api
      .get<{ cases: CaseProgressRow[] }>('/api/me/cases')
      .then((payload) => {
        if (alive) setCaseRows(payload.cases);
      })
      .catch(() => undefined);
    void api
      .get<{ sessions: SessionView[]; limit: number }>('/api/me/sessions')
      .then((payload) => {
        if (!alive) return;
        setSessions(payload.sessions);
        setSessionLimit(payload.limit);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user?.id]);

  const revokeSession = async (id: string) => {
    setSessionBusy(id);
    try {
      const payload = await api.post<{ sessions: SessionView[] }>(`/api/me/sessions/${id}/revoke`);
      setSessions(payload.sessions);
      toast('Вход закрыт: на этом устройстве понадобится новый вход', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось закрыть вход', 'error');
    } finally {
      setSessionBusy(null);
    }
  };

  const progress = useMemo(() => levelProgress(user?.xp ?? 0), [user?.xp]);
  const link = referral && typeof window !== 'undefined' ? referralLink(window.location.origin, referral.code) : '';

  const share = async () => {
    if (!link) return;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'BUBS DROP — кейсы CS2', text: 'Заходи, у нас честные шансы и кейс дня.', url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      toast('Ссылка приглашения скопирована', 'ok');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast('Не удалось скопировать ссылку', 'error');
    }
  };

  const logoutAll = async () => {
    setBusy(true);
    try {
      await api.post('/api/me/logout-all');
      await refresh();
      toast('Все сессии закрыты — войдите заново', 'ok');
      setAuthOpen(true);
    } catch {
      toast('Не удалось закрыть сессии', 'error');
    } finally {
      setBusy(false);
    }
  };

  const claimStreak = async () => {
    setStreakBusy(true);
    try {
      const result = await api.post<{ reward: number }>('/api/me/streak/claim');
      toast(`Награда +${result.reward} капель уже на балансе`, 'ok');
      const refreshed = await api.get<AchievementPayload>('/api/me/achievements');
      setData(refreshed);
      await refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Награда не начислилась', 'error');
    } finally {
      setStreakBusy(false);
    }
  };

  const togglePublic = async () => {
    const next = !publicOn;
    setPublicBusy(true);
    try {
      await api.post('/api/me/public-profile', { enabled: next });
      setPublicOn(next);
      await refresh();
      toast(next ? 'Витрина открыта — ссылкой можно делиться' : 'Витрина закрыта, публичная ссылка больше не работает', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось изменить витрину', 'error');
    } finally {
      setPublicBusy(false);
    }
  };

  const sharePublic = async () => {
    if (!user) return;
    const url = `${window.location.origin}/u/${encodeURIComponent(user.id)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${user.name} — BUBS DROP`, text: 'Моя витрина дропов в BUBS DROP.', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast('Ссылка на витрину скопирована', 'ok');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast('Не удалось скопировать ссылку', 'error');
    }
  };

  if (loading) {
    return (
      <div className="container page">
        <div className="skeletonRow" style={{ height: 160 }} />
        <div className="skeletonRow" style={{ height: 260, marginTop: 12 }} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container page">
        <div className="empty profileGuest">
          <Award size={30} aria-hidden="true" />
          <h2>Профиль и достижения</h2>
          <p>Войдите через Steam, чтобы увидеть статистику, прогресс уровня и приглашённых друзей.</p>
          <button className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
            <LogIn size={15} /> Войти
          </button>
        </div>
      </div>
    );
  }

  const facts = data?.facts;
  const unlocked = data?.unlocked ?? 0;
  const total = data?.total ?? 0;
  // Проданный предмет уже учтён в stats.won по полной цене, но на баланс пришло
  // только soldPayout. Итог считаем по факту, иначе профиль завышает результат.
  const realized = user.stats.won - (user.stats.soldValue ?? 0) + (user.stats.soldPayout ?? 0);
  const realizedNet = realized - user.stats.spent;

  return (
    <div className="container page profilePage">
      <section className="profileHero" aria-labelledby="profile-title">
        <div className="profileIdentity">
          <span className="profilePortrait" aria-hidden="true">
            {user.avatar ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" /> : user.name.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <span className="eyebrow">Личный кабинет</span>
            <h1 id="profile-title">{user.name}</h1>
            <div className="profileMeta">
              <span>{user.steamId ? `Steam · ${user.steamId.slice(0, 8)}…` : 'без Steam'}</span>
              <span>с {user.createdAt ? dateRu(user.createdAt) : '—'}</span>
              <span className={user.ageConfirmedAt ? 'isOk' : 'isWarn'}>
                {user.ageConfirmedAt ? '18+ подтверждено' : '18+ не подтверждено'}
              </span>
              {user.vip && user.vip.tier.id !== 'starter' && (
                <span className="profileVip" style={{ ['--vip-accent' as string]: user.vip.tier.color }}>
                  VIP {user.vip.tier.name}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="profileLevel">
          <div className="profileLevelHead">
            <span>Уровень {progress.level}</span>
            <b>{progress.maxed ? 'максимум' : `${Math.round(progress.percent * 100)}%`}</b>
          </div>
          <span className="profileLevelBar" aria-hidden="true">
            <i style={{ width: `${Math.max(2, Math.round(progress.percent * 100))}%` }} />
          </span>
          <small>{progress.maxed ? 'все уровни пройдены' : `${money(progress.into)} из ${money(progress.span)} XP до ${progress.level + 1}`}</small>
        </div>

        <div className="profileWallet">
          <span>Баланс</span>
          <b>
            <Coins value={user.balance} size={16} />
          </b>
          <div className="profileWalletActions">
            <button className="btn btnPrimary btnSm" onClick={() => setDepositOpen(true)}>
              Пополнить
            </button>
            <Link className="btn btnSm" to="/inventory">
              Склад
            </Link>
          </div>
        </div>
      </section>

      {facts && (
        <section className="profileStreak" aria-label="Серия кейса дня">
          <div className="profileStreakHead">
            <div>
              <span>Серия кейса дня</span>
              <b>{facts.dailyStreak > 0 ? `${facts.dailyStreak} дн. подряд` : 'ещё не начата'}</b>
            </div>
            <Link className="btn btnSm" to="/daily">
              {facts.dailyStreak > 0 ? 'Продолжить серию' : 'Забрать кейс'}
            </Link>
          </div>
          <div className="profileStreakDots" aria-hidden="true">
            {Array.from({ length: 7 }, (_, index) => (
              <span key={index} className={index < Math.min(7, facts.dailyStreak) ? 'isOn' : ''} />
            ))}
          </div>
          <div className="profileStreakFoot">
            <p>
              {facts.streakReward?.reason ??
                'Семь дней — ориентир привычки, а не множитель ставки. Кейс дня выдаётся по тем же правилам.'}
            </p>
            {facts.streakReward?.ready ? (
              <button className="btn btnSm btnGreen" onClick={() => void claimStreak()} disabled={streakBusy}>
                <Gift size={13} /> Забрать {money(facts.streakReward.reward)}
              </button>
            ) : (
              <em>
                {facts.streakReward?.claimed
                  ? 'награда получена'
                  : `награда ${money(facts.streakReward?.reward ?? 50)}`}
              </em>
            )}
          </div>
        </section>
      )}

      <nav className="profileQuick" aria-label="Быстрые действия">
        <Link to="/daily">
          <CalendarCheck size={16} aria-hidden="true" />
          <span>Кейс дня</span>
          <em>{facts?.dailyStreak ? `серия ${facts.dailyStreak}` : 'забрать'}</em>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
        <Link to="/rewards">
          <Gift size={16} aria-hidden="true" />
          <span>Квесты и рейкбек</span>
          <em>награды</em>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
        <Link to="/partners">
          <Users size={16} aria-hidden="true" />
          <span>Партнёрам</span>
          <em>{referral ? `${referral.credited} с депозитом` : 'ссылка'}</em>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
        <Link to="/fair">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>Честность</span>
          <em>правила и вероятности</em>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </nav>

      <div className="profileStats" aria-label="Статистика игрока">
        <div>
          <span>Открыто кейсов</span>
          <b>{user.stats.opened}</b>
        </div>
        <div>
          <span>Лучший дроп</span>
          <b>{money(user.stats.best)}</b>
        </div>
        <div>
          <span>Оборот</span>
          <b>{money(user.stats.spent)}</b>
        </div>
        <div>
          <span>Выпало</span>
          <b>{money(user.stats.won)}</b>
        </div>
        <div className={realizedNet >= 0 ? 'moneyPlus' : 'moneyMinus'}>
          <span>Итог по играм</span>
          <b>
            {realizedNet > 0 ? '+' : ''}
            {money(realizedNet)}
          </b>
        </div>
        <div>
          <span>Возврат ставок</span>
          <b>{user.stats.spent > 0 ? `${Math.round((realized / user.stats.spent) * 100)}%` : '—'}</b>
        </div>
        <div>
          <span>Пополнено</span>
          <b>{money(user.depositedTotal)}</b>
        </div>
        <div>
          <span>Инвентарь</span>
          <b>{money(facts?.inventoryValue ?? 0)}</b>
        </div>
      </div>

      {caseRows.length > 0 && (
        <section className="profilePanel caseMasteryPanel" aria-labelledby="profile-cases-title">
          <div className="profileSectionHead">
            <div>
              <span className="eyebrow">Ваши кейсы</span>
              <h2 id="profile-cases-title">Звания по открытиям</h2>
            </div>
            <span className="profileAchCount">{caseRows.length}</span>
          </div>
          <p className="profileHint">
            Звание растёт от числа открытий кейса и не меняет шансы. Это отметка прогресса, а не бонус.
          </p>
          <div className="caseMasteryGrid">
            {caseRows.slice(0, 6).map((row) => (
              <article className="caseMasteryCard" key={row.caseId}>
                <div className="caseMasteryHead">
                  <b>{row.name}</b>
                  <span>{row.mastery.title}</span>
                </div>
                <div className="caseMasteryBar" aria-hidden="true">
                  <i style={{ width: `${Math.round(row.mastery.progress * 100)}%` }} />
                </div>
                <small>
                  {row.opens} открытий
                  {row.mastery.next
                    ? ` · до «${row.mastery.next.title}» ${row.mastery.next.left}`
                    : ' · максимум'}
                </small>
                <em>лучший дроп {money(row.best)}</em>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="profileAchievements" aria-labelledby="profile-achievements-title">
        <div className="profileSectionHead">
          <div>
            <span className="eyebrow">Прогресс</span>
            <h2 id="profile-achievements-title">Достижения</h2>
          </div>
          <span className="profileAchCount">
            {unlocked} / {total || '…'}
          </span>
        </div>
        <p className="profileAchNote">
          Это отметки прогресса, а не скрытые награды: достижения не начисляют капли и не меняют шансы.
        </p>
        <div className="achievementGrid">
          {(data?.achievements ?? []).map((view) => {
            const Icon = CATEGORY_ICON[view.category] ?? Award;
            return (
              <article className={`achievementCard${view.unlocked ? ' isUnlocked' : ''}`} key={view.id}>
                <span className="achievementIcon" aria-hidden="true">
                  {view.unlocked ? <Check size={16} /> : <Icon size={16} />}
                </span>
                <div>
                  <b>{view.title}</b>
                  <p>{view.description}</p>
                  <span className="achievementProgress" aria-hidden="true">
                    <i style={{ width: `${Math.round(view.progress * 100)}%` }} />
                  </span>
                  <small>{factText(view)}</small>
                </div>
              </article>
            );
          })}
          {!data && <p className="profileHint">Считаем прогресс…</p>}
        </div>
      </section>

      <div className="profileSplit">
        <section className="profilePanel" aria-labelledby="profile-recent-title">
          <div className="profileSectionHead">
            <h2 id="profile-recent-title">Последние операции</h2>
            <Link to="/inventory" className="profileMore">
              вся история <ArrowUpRight size={13} />
            </Link>
          </div>
          <div className="profileHistory">
            {user.history.slice(0, 10).map((entry) => (
              <div className="profileHistoryRow" key={entry.id}>
                <span className="profileHistoryKind">{KIND_LABEL[entry.kind] ?? entry.kind}</span>
                <div>
                  <b>{entry.title}</b>
                  <small>{when(entry.at)}</small>
                </div>
                <span
                  className={`profileHistoryValue${
                    entry.kind === 'sale' || entry.kind === 'bonus' || entry.kind === 'deposit' ? ' isPlus' : ''
                  }`}
                >
                  {entry.kind === 'sale' || entry.kind === 'bonus' || entry.kind === 'deposit' ? '+' : ''}
                  {money(entry.value)}
                </span>
              </div>
            ))}
            {user.history.length === 0 && <p className="profileHint">Пока пусто: первый кейс появится здесь.</p>}
          </div>
        </section>

        <aside className="profileSide">
          <section className="profilePanel" aria-labelledby="profile-ref-title">
            <div className="profileSectionHead">
              <h2 id="profile-ref-title">Приглашения</h2>
              {referral && <span className="profileTier">{referral.partner.tier.name} · {percent(referral.partner.percent / 100)}</span>}
            </div>
            {referral ? (
              <>
                <div className="profileRefCode">
                  <span>ваш код</span>
                  <b>{referral.code}</b>
                </div>
                <div className="profileRefStats">
                  <span>
                    пришли <b>{referral.invited}</b>
                  </span>
                  <span>
                    с депозитом <b>{referral.credited}</b>
                  </span>
                  <span>
                    заработано <b>{money(referral.earned)}</b>
                  </span>
                </div>
                {referral.pending > 0 && <p className="profileHint">В удержании: {money(referral.pending)} — выплата после проверки.</p>}
                <div className="profileRefActions">
                  <button className="btn btnSm" onClick={() => void share()}>
                    <Share2 size={13} /> Поделиться
                  </button>
                  <Link className="btn btnSm" to="/partners">
                    Дашборд
                  </Link>
                </div>
              </>
            ) : (
              <p className="profileHint">Партнёрская ссылка загрузится вместе с профилем.</p>
            )}
          </section>

          <section className="profilePanel" aria-labelledby="profile-safety-title">
            <div className="profileSectionHead">
              <h2 id="profile-safety-title">Безопасность и данные</h2>
              <ShieldCheck size={16} aria-hidden="true" />
            </div>
            <ul className="profileSafetyList">
              <li>
                <span>Проверка личности</span>
                <b>{user.kyc.status === 'verified' ? 'пройдена' : user.kyc.status === 'pending' ? 'на проверке' : 'не начата'}</b>
              </li>
              <li>
                <span>Лимит трат в день</span>
                <b>{user.limits.dailySpend > 0 ? money(user.limits.dailySpend) : 'не задан'}</b>
              </li>
              <li>
                <span>Лимит проигрыша</span>
                <b>{user.limits.dailyLoss > 0 ? money(user.limits.dailyLoss) : 'не задан'}</b>
              </li>
              <li>
                <span>Пауза</span>
                <b>{user.limits.selfExclusionUntil ? dateRu(user.limits.selfExclusionUntil) : 'нет'}</b>
              </li>
            </ul>
            <div className="profileSafetyActions">
              <Link className="btn btnSm" to="/inventory">
                Настроить лимиты
              </Link>
              <a className="btn btnSm" href="/api/me/export.csv" download>
                <Download size={13} /> CSV
              </a>
            </div>
            <div className={`profilePublic ${publicOn ? 'isOn' : ''}`}>
              <div>
                <b>{publicOn ? 'Витрина открыта' : 'Публичная витрина'}</b>
                <span>
                  {publicOn
                    ? 'Друзья видят уровень, статистику и лучшие дропы. Баланс и платежи — нет.'
                    : 'Показывайте лучшие дропы по ссылке. Баланс, KYC и история остаются закрытыми.'}
                </span>
              </div>
              <div className="profilePublicActions">
                <button className="btn btnSm" onClick={() => void togglePublic()} disabled={publicBusy}>
                  {publicBusy ? 'Сохраняем…' : publicOn ? <><EyeOff size={13} /> Закрыть</> : <><Eye size={13} /> Открыть</>}
                </button>
                {publicOn && (
                  <>
                    <Link className="btn btnSm" to={`/u/${encodeURIComponent(user.id)}`}>
                      <ExternalLink size={13} /> Витрина
                    </Link>
                    <button className="btn btnSm" onClick={() => void sharePublic()}>
                      <Share2 size={13} /> Ссылка
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="profileSessions">
              <div className="profileSessionsHead">
                <b>Входы в аккаунт</b>
                <span>{sessionLimitRu(sessions.length, sessionLimit)}</span>
              </div>
              {sessions.length === 0 ? (
                <p className="profileHint">Список входов загрузится вместе с профилем.</p>
              ) : (
                <ul>
                  {sessions.slice(0, 8).map((entry) => (
                    <li key={entry.id}>
                      <div>
                        <b>
                          {entry.device}
                          {entry.current && <em>это устройство</em>}
                        </b>
                        <span>
                          {entry.ipMasked} · активность {when(entry.lastSeenAt)}
                        </span>
                      </div>
                      {!entry.current && (
                        <button
                          className="btn btnSm"
                          onClick={() => void revokeSession(entry.id)}
                          disabled={sessionBusy === entry.id}
                        >
                          {sessionBusy === entry.id ? 'Закрываем…' : 'Закрыть'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {sessions.length > 0 && (
                <p className="profileHint">
                  Если устройство не узнаёте — закройте вход и смените пароль Steam. Мы не показываем полный IP и токен.
                </p>
              )}
            </div>

            <button className="profileLogoutAll" onClick={() => void logoutAll()} disabled={busy}>
              <Lock size={13} /> {busy ? 'Закрываем…' : 'Выйти на всех устройствах'}
            </button>
          </section>
        </aside>
      </div>

      <div className="profileFoot">
        <DropGlyph size={14} aria-hidden="true" />
        <span>
          Капли — внутренняя валюта, вывод только скинами. Если игра перестала приносить удовольствие, сделайте
          паузу: <Link to="/legal">правила и ответственная игра</Link>.
        </span>
      </div>
    </div>
  );
}
