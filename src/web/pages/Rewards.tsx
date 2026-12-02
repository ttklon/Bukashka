import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, Crown, Gift, LogIn, Sparkles, Trophy, Users } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { Coins } from '../components/Coins.tsx';

interface LevelInfo {
  xp: number;
  level: number;
  into: number;
  span: number;
  nextAt: number;
  percent: number;
  maxed: boolean;
}

interface QuestItem {
  id: string;
  title: string;
  metric: string;
  target: number;
  reward: number;
  unit: string;
  progress: number;
  done: boolean;
  claimed: boolean;
  percent: number;
}

interface RakebackInfo {
  week: string;
  wagered: number;
  amount: number;
  claimed: boolean;
}

interface RewardsPayload {
  level: LevelInfo;
  quests: QuestItem[];
  rakeback: RakebackInfo;
  vip?: {
    tier: { id: string; name: string; color: string };
    next: { name: string } | null;
    toNext: number;
    progress: number;
  };
  config: {
    rakebackPercent: number;
    rakebackEffectivePercent?: number;
    levelReward: number;
    welcomeBonus: number;
    questsPerDay: number;
  };
  balance: number;
}

interface Invitee {
  id: string;
  name: string;
  joinedAt: string | null;
  deposited: number;
  credited: boolean;
  level: number;
}

interface ReferralPayload {
  code: string;
  earned: number;
  invited: number;
  credited: number;
  clicks: number;
  level2: number;
  percent: number;
  l2Percent: number;
  invitees: Invitee[];
}

const when = (iso: string | null) => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' });
};

export function Rewards() {
  const { user, refresh, toast, setAuthOpen } = useApp();
  const [data, setData] = useState<RewardsPayload | null>(null);
  const [referral, setReferral] = useState<ReferralPayload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setData(null);
      setReferral(null);
      return;
    }
    try {
      const [rewards, ref] = await Promise.all([
        api.get<RewardsPayload>('/api/me/rewards'),
        api.get<ReferralPayload>('/api/me/referral'),
      ]);
      setData(rewards);
      setReferral(ref);
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401) toast(error.message, 'error');
      setData(null);
    }
  }, [user, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const claimQuest = async (quest: QuestItem) => {
    if (busy) return;
    setBusy(quest.id);
    try {
      const result = await api.post<{ balance: number; reward: number; quests: QuestItem[] }>(
        '/api/me/quests/claim',
        { id: quest.id },
      );
      setData((current) => (current ? { ...current, quests: result.quests, balance: result.balance } : current));
      toast(`Квест «${quest.title}»: +${money(result.reward)} ₽`, 'ok');
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось забрать награду', 'error');
    } finally {
      setBusy(null);
    }
  };

  const claimRakeback = async () => {
    if (busy) return;
    setBusy('rakeback');
    try {
      const result = await api.post<{ balance: number; amount: number; rakeback: RakebackInfo }>(
        '/api/me/rakeback/claim',
      );
      setData((current) => (current ? { ...current, rakeback: result.rakeback, balance: result.balance } : current));
      toast(`Рейкбек за неделю: +${money(result.amount)} ₽`, 'ok');
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось забрать рейкбек', 'error');
    } finally {
      setBusy(null);
    }
  };

  const copyReferral = async () => {
    if (!referral) return;
    const link = `${window.location.origin}/?ref=${referral.code}`;
    try {
      await navigator.clipboard.writeText(link);
      toast('Ссылка скопирована', 'ok');
    } catch {
      toast(link, 'info');
    }
  };

  if (!user) {
    return (
      <div className="container page">
        <span className="eyebrow">Прогресс</span>
        <h1 className="pageTitle">Уровни и награды</h1>
        <p className="pageLead">
          Оборот даёт опыт и уровень, каждую неделю возвращается процент рейкбеком, а три квеста дня приносят
          дополнительные бонусы в ₽. Всё считается сервером и видно в леджере.
        </p>
        <div className="empty">
          <Trophy size={30} aria-hidden="true" color="var(--gold)" />
          <h2>Награды доступны в профиле</h2>
          <p>Войдите через Steam, чтобы видеть уровень, квесты и рейкбек.</p>
          <button className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
            <LogIn size={16} />
            Войти
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="container page">
      <span className="eyebrow">Прогресс</span>
      <h1 className="pageTitle">Уровни и награды</h1>
      <p className="pageLead">
        Уровень профиля растёт от каждого раунда в кейсах, апгрейде и арене. Еженедельный рейкбек возвращает процент
        с оборота на чистый баланс, а три ежедневных задания приносят дополнительные награды.
      </p>

      <Link className="raceTeaser" to="/race">
        <span className="raceTeaserIcon" aria-hidden="true">
          <Trophy size={18} />
        </span>
        <div>
          <b>Гонка недели</b>
          <span>Призовой кубок недели делится между топ-3 игроками по обороту. Автовыплата каждый понедельник.</span>
        </div>
        <span className="raceTeaserCta">
          Таблица <ArrowRight size={14} aria-hidden="true" />
        </span>
      </Link>

      {data && data.vip && (
        <Link
          className="raceTeaser vipTeaser"
          to="/vip"
          style={{ ['--vip-accent' as string]: data.vip.tier.color }}
        >
          <span className="raceTeaserIcon vipTeaserIcon" aria-hidden="true">
            <Crown size={18} />
          </span>
          <div>
            <b>
              VIP · {data.vip.tier.name}
              {data.vip.next && <em>до {data.vip.next.name} — {money(data.vip.toNext)}</em>}
            </b>
            <span>
              Рейкбек уже {data.config.rakebackEffectivePercent ?? data.config.rakebackPercent}% — статус даёт прибавку
              к недельному рейкбеку и ежедневному бонусу.
            </span>
          </div>
          <span className="raceTeaserCta">
            Клуб <ArrowRight size={14} aria-hidden="true" />
          </span>
        </Link>
      )}

      {!data ? (
        <div className="empty" aria-busy="true">
          <p>Загружаем прогресс…</p>
        </div>
      ) : (
        <>
          <div className="rewardsGrid">
            <section className="panel levelCard" aria-label="Уровень и опыт">
              <div className="levelHead">
                <div>
                  <span className="eyebrow">Уровень</span>
                  <b className="levelBadge">{data.level.level}</b>
                </div>
                <Trophy size={26} aria-hidden="true" color="var(--gold)" />
              </div>
              <div className="levelBar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(data.level.percent * 100)}>
                <span style={{ width: `${Math.round(data.level.percent * 100)}%` }} />
              </div>
              <p className="levelHint">
                {data.level.maxed
                  ? `Максимальный уровень. Опыт: ${money(data.level.xp)} XP`
                  : `${money(data.level.into)} из ${money(data.level.span)} XP до уровня ${data.level.level + 1}`}
              </p>
              <div className="levelFoot">
                <span>
                  <Sparkles size={13} aria-hidden="true" /> +{money(data.config.levelReward)} ₽ за уровень
                </span>
                <span>всего {money(data.level.xp)} XP</span>
              </div>
            </section>

            <section className="panel rakebackCard" aria-label="Недельный рейкбек">
              <div className="bonusCardHead">
                <div>
                  <span className="eyebrow">Каждую неделю</span>
                  <h2>Рейкбек {data.config.rakebackEffectivePercent ?? data.config.rakebackPercent}%</h2>
                </div>
                <Gift size={22} aria-hidden="true" color="var(--mint)" />
              </div>
              <p>
                Возвращаем {data.config.rakebackEffectivePercent ?? data.config.rakebackPercent}% от оборота за
                ISO-неделю {data.rakeback.week}. Оборот этой недели: {money(data.rakeback.wagered)} ₽.
              </p>
              <div className="rakebackAmount">
                <Coins value={data.rakeback.amount} size={18} />
                <span>{data.rakeback.claimed ? 'уже получено' : 'готово к получению'}</span>
              </div>
              <button
                className="btn btnGreen btnBlock"
                onClick={() => void claimRakeback()}
                disabled={data.rakeback.claimed || data.rakeback.amount < 1 || busy === 'rakeback'}
              >
                {busy === 'rakeback' ? 'Начисляем…' : data.rakeback.claimed ? 'Забрано' : 'Забрать рейкбек'}
              </button>
            </section>
          </div>

          <section className="section" aria-label="Ежедневные квесты">
            <div className="sectionHead">
              <div>
                <span className="eyebrow">Каждый день</span>
                <h2 className="sectionTitle">Три квеста дня</h2>
              </div>
              <p className="sectionNote">
                Набор одинаковый у всех и меняется в 00:00 UTC. Прогресс считается по фактическим действиям и
                сбрасывается вместе с квестами; награда начисляется один раз.
              </p>
            </div>
            <div className="questList">
              {data.quests.map((quest) => (
                <article className={`questCard${quest.claimed ? ' isDone' : quest.done ? ' isReady' : ''}`} key={quest.id}>
                  <div className="questHead">
                    <h3>{quest.title}</h3>
                    <span className="questReward">
                      <Coins value={quest.reward} size={12} />
                    </span>
                  </div>
                  <div className="questBar" role="progressbar" aria-valuemin={0} aria-valuemax={quest.target} aria-valuenow={quest.progress}>
                    <span style={{ width: `${Math.round(quest.percent * 100)}%` }} />
                  </div>
                  <div className="questFoot">
                    <span>
                      {quest.progress} / {quest.target} {quest.unit}
                    </span>
                    {quest.claimed ? (
                      <span className="questDone">
                        <Check size={13} aria-hidden="true" /> получено
                      </span>
                    ) : (
                      <button
                        className="btn btnSm"
                        onClick={() => void claimQuest(quest)}
                        disabled={!quest.done || busy === quest.id}
                      >
                        {busy === quest.id ? '…' : quest.done ? 'Забрать' : 'В процессе'}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>

          {referral && (
            <section className="section" aria-label="Партнёрская программа">
              <div className="sectionHead">
                <div>
                  <span className="eyebrow">Партнёрка</span>
                  <h2 className="sectionTitle">Приглашайте и зарабатывайте</h2>
                </div>
                <p className="sectionNote">
                  {referral.percent}% от первого пополнения приглашённого и {referral.l2Percent}% — тому, кто привёл
                  вас. Оба бонуса начисляются в леджер, а не «рисуются» в балансе.
                </p>
              </div>
              <div className="referralCard">
                <div className="referralCode">
                  <span>ваш код</span>
                  <b>{referral.code}</b>
                </div>
                <button className="btn btnSm" onClick={() => void copyReferral()}>
                  <Copy size={14} aria-hidden="true" /> Скопировать ссылку
                </button>
                <Link className="btn btnSm" to="/partners">
                  Партнёрский дашборд <ArrowRight size={13} aria-hidden="true" />
                </Link>
                <dl className="referralStats">
                  <div>
                    <dt>клики</dt>
                    <dd>{referral.clicks}</dd>
                  </div>
                  <div>
                    <dt>пришло</dt>
                    <dd>{referral.invited}</dd>
                  </div>
                  <div>
                    <dt>2-й уровень</dt>
                    <dd>{referral.level2}</dd>
                  </div>
                  <div>
                    <dt>пополнили</dt>
                    <dd>{referral.credited}</dd>
                  </div>
                  <div>
                    <dt>заработано</dt>
                    <dd>
                      <Coins value={referral.earned} size={11} />
                    </dd>
                  </div>
                </dl>
              </div>
              {referral.invitees.length > 0 ? (
                <div className="inviteTableWrap">
                  <table className="inviteTable">
                    <thead>
                      <tr>
                        <th>Игрок</th>
                        <th>Пришёл</th>
                        <th>Уровень</th>
                        <th>Пополнил</th>
                        <th>Бонус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {referral.invitees.map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.name}</td>
                          <td>{when(entry.joinedAt)}</td>
                          <td>{entry.level}</td>
                          <td>{money(entry.deposited)}</td>
                          <td>{entry.credited ? 'начислен' : 'ждём депозит'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="inviteEmpty">
                  <Users size={15} aria-hidden="true" /> Пока никого нет. Отправьте ссылку другу — бонус придёт после
                  его первого пополнения.
                </p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
