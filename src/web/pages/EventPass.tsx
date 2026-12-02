import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Flame, Lock, LogIn, Plus, Sparkles, Trophy } from 'lucide-react';
import type { EventPassState } from '../../shared/event-pass.ts';
import type { DepositCoupon } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';

export function EventPass() {
  const { user, setUser, refresh, toast, setAuthOpen, setDepositOpen } = useApp();
  const [state, setState] = useState<EventPassState | null>(null);
  const [busyLevel, setBusyLevel] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await api.get<EventPassState>('/api/event-pass'));
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, user?.id, user?.stats.spent, user?.depositedTotal]);

  const claim = async (level: number) => {
    if (!user) return setAuthOpen(true);
    setBusyLevel(level);
    try {
      const res = await api.post<{
        balance: number;
        activeDepositCoupon: DepositCoupon | null;
        pass: EventPassState;
      }>('/api/event-pass/claim', { level });
      setState(res.pass);
      setUser({
        ...user,
        balance: res.balance,
        activeDepositCoupon: res.activeDepositCoupon,
      });
      toast(`Награда ступени #${level} получена!`, 'ok');
      void refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'locked_deposit') {
        setDepositOpen(true);
      }
      toast(error instanceof ApiError ? error.message : 'Не удалось забрать награду', 'error');
    } finally {
      setBusyLevel(null);
    }
  };

  return (
    <div className="container page eventPassPage">
      <section className="modeHeroBand">
        <img className="modeHeroArt" src="/art/modes/event-pass.jpg" alt="" loading="eager" decoding="async" />
        <div className="modeHeroCopy">
          <span className="eyebrow">
            <Flame size={13} /> {state?.seasonName ?? 'Операция АРЕНА · Сезон I'}
          </span>
          <h1>Проходи рубежи операции за открытия кейсов, баттлы и апгрейды</h1>
          <p>
            Каждые 10 капель игрового оборота приносят 1 очко операции. Открывай 8 ступеней с мгновенными каплями на
            баланс и персональными VIP-купонами до +30% к пополнению.
          </p>
        </div>
        <div className="eventHeroMeter">
          <span>Очки операции</span>
          <b>{money(state?.points ?? 0)}</b>
          <small>Уровень {state?.currentLevel ?? 0} / 8</small>
        </div>
      </section>

      <section className="panel eventProgressCard" aria-label="Прогресс операции">
        <div className="eventProgressHead">
          <div>
            <span>Текущий оборот сезона: <b>{money(state?.wagered ?? 0)}</b> капель</span>
            {state?.nextTierPoints ? (
              <small>До следующей ступени: {money(Math.max(0, state.nextTierPoints - state.points))} очк.</small>
            ) : (
              <small>Все 8 ступеней операции покорены!</small>
            )}
          </div>
          <div className="eventProgressActions">
            {!user ? (
              <button className="btn btnGreen btnSm" onClick={() => setAuthOpen(true)}>
                <LogIn size={14} /> Войти в операцию
              </button>
            ) : (
              <>
                <Link className="btn btnPrimary btnSm" to="/">
                  Открывать кейсы <ArrowRight size={14} />
                </Link>
                <button className="btn btnGreen btnSm" onClick={() => setDepositOpen(true)}>
                  <Plus size={14} /> Пополнить счёт
                </button>
              </>
            )}
          </div>
        </div>
        <div className="eventProgressBar" role="progressbar" aria-valuenow={state?.progressPct ?? 0} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${state?.progressPct ?? 0}%` }} />
        </div>
      </section>

      <div className="eventTiersGrid">
        {(state?.tiers ?? []).map((tier) => (
          <article
            key={tier.level}
            className={`eventTierCard${tier.claimed ? ' isClaimed' : tier.canClaim ? ' isReady' : tier.unlocked ? ' isUnlocked' : ''}`}
          >
            <div className="eventTierHead">
              <span className="eventTierNum">Рубеж #{tier.level}</span>
              <span className="eventTierPts">{money(tier.pointsRequired)} очк.</span>
            </div>
            <h3>{tier.title}</h3>
            <div className={`eventTierReward ${tier.rewardKind === 'coupon' ? 'isCoupon' : 'isDrops'}`}>
              {tier.rewardKind === 'coupon' ? <Sparkles size={16} /> : <Trophy size={16} />}
              <b>{tier.rewardLabel}</b>
            </div>
            <small className="eventTierSub">Оборот от {money(tier.wagerRequired)} капель</small>

            {tier.claimed ? (
              <span className="eventTierDone">
                <Check size={14} /> Получено
              </span>
            ) : tier.canClaim ? (
              <button
                type="button"
                className="btn btnGreen btnSm btnBlock"
                onClick={() => void claim(tier.level)}
                disabled={busyLevel !== null}
              >
                {busyLevel === tier.level ? 'Забираем…' : 'Забрать награду'}
              </button>
            ) : tier.lockReason === 'need_deposit' ? (
              <button type="button" className="btn btnSm btnBlock" onClick={() => setDepositOpen(true)}>
                <Plus size={13} /> Открыть депозитом
              </button>
            ) : (
              <span className="eventTierLocked">
                <Lock size={13} /> Ещё {money(Math.max(0, tier.pointsRequired - (state?.points ?? 0)))} очк.
              </span>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
