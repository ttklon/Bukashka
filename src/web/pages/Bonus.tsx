import { useCallback, useEffect, useState } from 'react';
import { Crown, Gift, LogIn, Ticket } from 'lucide-react';
import type { BonusState } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useApp } from '../state.tsx';
import { Link } from '../lib/router.tsx';
import { Coins } from '../components/Coins.tsx';

function formatLeft(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = String(Math.floor(total / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const seconds = String(total % 60).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

interface ReferralState {
  code: string;
  earned: number;
  invited: number;
  credited: number;
  level2: number;
  percent: number;
  l2Percent: number;
}

export function Bonus() {
  const { user, refresh, toast, setAuthOpen, setUser } = useApp();
  const [referral, setReferral] = useState<ReferralState | null>(null);
  const [bonusInfo, setBonusInfo] = useState<{ percent: number; max: number } | null>(null);
  const [state, setState] = useState<BonusState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'daily' | 'promo' | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setState(null);
      return;
    }
    try {
      setState(await api.get<BonusState>('/api/bonus'));
    } catch {
      setState(null);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void api
      .get<{ depositBonus: { percent: number; max: number } }>('/api/stats')
      .then((data) => setBonusInfo(data.depositBonus))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!user) {
      setReferral(null);
      return;
    }
    void api
      .get<ReferralState>('/api/me/referral')
      .then(setReferral)
      .catch(() => undefined);
  }, [user]);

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

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const claimDaily = async () => {
    if (!user) return;
    setBusy('daily');
    try {
      const data = await api.post<{ balance: number; amount: number }>('/api/bonus/daily');
      setUser({ ...user, balance: data.balance });
      toast(`+${money(data.amount)} капель: ежедневный бонус`, 'ok');
      void refresh();
      void load();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось', 'error');
    } finally {
      setBusy(null);
    }
  };

  const applyPromo = async () => {
    if (!user) return;
    setBusy('promo');
    try {
      const data = await api.post<{ balance: number; amount: number; code: string }>('/api/bonus/promo', { code });
      setUser({ ...user, balance: data.balance });
      setCode('');
      toast(`Промокод ${data.code}: +${money(data.amount)} капель`, 'ok');
      void refresh();
      void load();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Промокод не принят', 'error');
    } finally {
      setBusy(null);
    }
  };

  const left = state ? new Date(state.nextDailyAt).getTime() - now : 0;
  const canClaim = Boolean(state?.dailyAvailable);

  return (
    <div className="container page">
      <span className="eyebrow">Бонусы</span>
      <h1 className="pageTitle">Бонусы и промокоды</h1>
      <p className="pageLead">
        Ежедневная капля и промокоды — без условий по депозиту и без «сгорающих» таймеров. Бонусы зачисляются в
        капли, вывести их деньгами нельзя: только скинами.
      </p>

      {!user ? (
        <div className="empty">
          <Gift size={30} aria-hidden="true" color="var(--pink)" />
          <h2>Бонусы доступны в профиле</h2>
          <p>Войдите через Steam, чтобы забрать ежедневный бонус.</p>
          <button className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
            <LogIn size={16} />
            Войти
          </button>
        </div>
      ) : (
        <>
          <div className="bonusGrid">
            <section className="panel bonusCard">
              <div className="bonusCardHead">
                <div>
                  <span className="eyebrow">Ежедневно</span>
                  <h2>Капля дня</h2>
                </div>
                <span className="bonusAmount">
                  <Coins value={state?.dailyAmount ?? 150} size={16} />
                </span>
              </div>
              {state?.vip && state.vip.tier.dailyMultiplier > 1 && (
                <span className="vipBonusNote" style={{ ['--vip-accent' as string]: state.vip.tier.color }}>
                  <Crown size={12} aria-hidden="true" /> VIP {state.vip.tier.name} · капля ×
                  {state.vip.tier.dailyMultiplier.toLocaleString('ru-RU')}
                </span>
              )}
              <p>
                Заходите раз в 24 часа и забирайте бонус. Он не требует депозита и не сгорает, если пропустите день —
                просто отсчёт начнётся заново.
              </p>
              <div className="bonusTimer">
                {canClaim ? 'готово к получению' : `следующая через ${formatLeft(left)}`}
              </div>
              <button className="btn btnGreen btnBlock" onClick={() => void claimDaily()} disabled={!canClaim || busy === 'daily'}>
                {busy === 'daily' ? 'Начисляем…' : canClaim ? 'Забрать бонус' : 'Уже получен'}
              </button>
            </section>

            <section className="panel">
              <div className="bonusCardHead">
                <div>
                  <span className="eyebrow">Промокод</span>
                  <h2>Активация</h2>
                </div>
                <Ticket size={20} aria-hidden="true" color="var(--gold)" />
              </div>
              <p>Один код — один раз на профиль. Регистр не важен.</p>
              <div className="promoRow">
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  placeholder="BUBS150"
                  maxLength={16}
                  aria-label="Промокод"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && code.trim()) void applyPromo();
                  }}
                />
                <button className="btn btnPrimary" onClick={() => void applyPromo()} disabled={!code.trim() || busy === 'promo'}>
                  Применить
                </button>
              </div>
              <div className="promoUsed">
                {state?.promos.length ? (
                  state.promos.map((promo) => (
                    <span className="promoTag" key={promo}>
                      {promo} · использован
                    </span>
                  ))
                ) : (
                  <span className="promoEmpty">Пока ни один код не активирован</span>
                )}
              </div>
            </section>
          </div>

          <section className="section">
            <div className="sectionHead">
              <div>
                <span className="eyebrow">Пополнение</span>
                <h2 className="sectionTitle">Бонус к первому депозиту</h2>
              </div>
              <p className="sectionNote">
                Начисляется один раз после первого успешного платежа. Процент и потолок публичны, условие одно:
                оплата прошла через провайдера, а не «зачислена» вручную.
              </p>
            </div>
            <div className="bonusTiles">
              <div className={`bonusTile${user?.depositBonusUsed ? ' isUsed' : ''}`}>
                <span className="bonusTilePercent">+{bonusInfo?.percent ?? 10}%</span>
                <span className="bonusTileLabel">к первому пополнению</span>
                <em>{user?.depositBonusUsed ? 'уже получен' : `до ${money(bonusInfo?.max ?? 5000)} капель`}</em>
              </div>
            </div>
          </section>

          {user && referral && (
            <section className="section">
              <div className="sectionHead">
                <div>
                  <span className="eyebrow">Рефералка</span>
                  <h2 className="sectionTitle">Пригласи друга</h2>
                </div>
                <p className="sectionNote">
                  Вы получаете {referral.percent}% от первого пополнения приглашённого и ещё {referral.l2Percent}% —
                  с пополнений второго уровня. Бонус начисляется по факту оплаты и виден в леджере. Подробная
                  статистика и UTM-каналы — в партнёрском дашборде.
                </p>
              </div>
              <div className="referralCard">
                <div className="referralCode">
                  <span>ваш код</span>
                  <b>{referral.code}</b>
                </div>
                <button className="btn btnSm" onClick={() => void copyReferral()}>
                  Скопировать ссылку
                </button>
                <Link className="btn btnSm" to="/partners">
                  Дашборд
                </Link>
                <dl className="referralStats">
                  <div>
                    <dt>пришло</dt>
                    <dd>{referral.invited}</dd>
                  </div>
                  <div>
                    <dt>пополнили</dt>
                    <dd>{referral.credited}</dd>
                  </div>
                  <div>
                    <dt>2-й уровень</dt>
                    <dd>{referral.level2}</dd>
                  </div>
                  <div>
                    <dt>заработано</dt>
                    <dd>
                      <Coins value={referral.earned} size={11} />
                    </dd>
                  </div>
                </dl>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
