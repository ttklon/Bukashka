import { useCallback, useEffect, useState } from 'react';
import { Crown, Disc3, Gift, LogIn, Plus, Sparkles, Ticket } from 'lucide-react';
import type { BonusState, DepositCoupon } from '../../shared/types.ts';
import { BONUS_DRUM_SECTORS, type BonusDrumSpinOutcome } from '../../shared/auto-rtp-controller.ts';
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
  const { user, refresh, toast, setAuthOpen, setDepositOpen, setUser, reduceMotion } = useApp();
  const [referral, setReferral] = useState<ReferralState | null>(null);
  const [bonusInfo, setBonusInfo] = useState<{ percent: number; max: number } | null>(null);
  const [state, setState] = useState<BonusState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'daily' | 'promo' | 'drum' | null>(null);
  const [drumDeg, setDrumDeg] = useState(0);
  const [drumWin, setDrumWin] = useState<BonusDrumSpinOutcome | null>(null);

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
      toast('Партнёрская ссылка скопирована', 'ok');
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
      toast(`+${money(data.amount)} капель начислено на счёт`, 'ok');
      void refresh();
      void load();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось', 'error');
    } finally {
      setBusy(null);
    }
  };

  const spinDrum = async () => {
    if (!user) return setAuthOpen(true);
    setBusy('drum');
    setDrumWin(null);
    try {
      const data = await api.post<{
        outcome: BonusDrumSpinOutcome;
        balance: number;
        activeDepositCoupon: DepositCoupon | null;
      }>('/api/bonus/drum');
      const sectorAngle = 360 / BONUS_DRUM_SECTORS.length;
      const targetAngle = 360 - (data.outcome.sectorIndex * sectorAngle + sectorAngle / 2);
      const spins = reduceMotion ? 0 : 1440;
      setDrumDeg((prev) => {
        const base = Math.ceil(prev / 360) * 360;
        return base + spins + targetAngle;
      });
      const delay = reduceMotion ? 40 : 2100;
      window.setTimeout(() => {
        setDrumWin(data.outcome);
        setUser({ ...user, balance: data.balance, activeDepositCoupon: data.activeDepositCoupon });
        toast(`Барабан бонусов: ${data.outcome.label}!`, 'ok');
        void refresh();
        void load();
        setBusy(null);
      }, delay);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Барабан сейчас недоступен', 'error');
      setBusy(null);
    }
  };

  const applyPromo = async (overrideCode?: string) => {
    if (!user) return;
    const clean = (overrideCode ?? code).trim().toUpperCase();
    if (!clean) return;
    setBusy('promo');
    try {
      const data = await api.post<{
        balance: number;
        kind?: 'balance' | 'deposit_percent';
        amount: number;
        percent?: number;
        freeDrumSpin?: boolean;
        activeDepositCoupon?: DepositCoupon | null;
        code: string;
      }>('/api/bonus/promo', { code: clean });
      setUser({
        ...user,
        balance: data.balance,
        activeDepositCoupon: data.activeDepositCoupon ?? user.activeDepositCoupon,
      });
      setCode('');
      if (data.kind === 'deposit_percent') {
        toast(
          `Промокод ${data.code}: буст +${data.percent}% к пополнению${data.freeDrumSpin ? ' + бесплатный спин Барабана!' : '!'}`,
          'ok',
        );
      } else {
        toast(`Промокод ${data.code}: +${money(data.amount)} капель`, 'ok');
      }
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
  const drumLeft = state?.nextDrumAt ? new Date(state.nextDrumAt).getTime() - now : 0;
  const canSpinDrum = state?.drumAvailable ?? true;
  const activeCoupon = state?.activeDepositCoupon ?? user?.activeDepositCoupon ?? null;
  const couponLeftMs = activeCoupon ? new Date(activeCoupon.expiresAt).getTime() - now : 0;

  return (
    <div className="container page">
      <section className="modeHeroBand">
        <img className="modeHeroArt" src="/art/modes/bonus-drum.jpg" alt="" loading="eager" decoding="async" />
        <div className="modeHeroCopy">
          <span className="eyebrow">
            <Sparkles size={13} /> Барабан Бонусов · Промокоды · Бусты к пополнению
          </span>
          <h1>Крути барабан каждые 24 часа и забирай буст до +30%</h1>
          <p>
            Выбивай персональный множитель к пополнению, мгновенные капли на игровой баланс и ежедневные подарки за
            VIP-статус.
          </p>
        </div>
      </section>

      {!user ? (
        <div className="empty">
          <Gift size={30} aria-hidden="true" color="var(--gold)" />
          <h2>Войдите, чтобы крутить Барабан Бонусов</h2>
          <p>Бесплатный прокрут барабана и ежедневная капля открываются сразу после входа.</p>
          <button className="btn btnGreen" onClick={() => setAuthOpen(true)}>
            <LogIn size={16} />
            Войти и крутить
          </button>
        </div>
      ) : (
        <>
          {activeCoupon && couponLeftMs > 0 && (
            <div className="activeCouponBanner" role="status">
              <div>
                <span className="eyebrow">Активный буст барабана</span>
                <b>+{activeCoupon.percent}% к следующему пополнению</b>
                <small>Сработает автоматически при зачислении · осталось {formatLeft(couponLeftMs)}</small>
              </div>
              <button className="btn btnGreen" onClick={() => setDepositOpen(true)}>
                <Plus size={15} /> Пополнить с +{activeCoupon.percent}%
              </button>
            </div>
          )}

          {/* Барабан Бонусов */}
          <section className="panel bonusDrumSection" aria-label="Барабан бонусов">
            <div className="bonusDrumStage">
              <div className="bonusDrumWheelWrap">
                <span className="bonusDrumPointer" aria-hidden="true" />
                <div
                  className="bonusDrumDisc"
                  style={{
                    transform: `rotate(${drumDeg}deg)`,
                    transition: busy === 'drum' && !reduceMotion ? 'transform 2.05s cubic-bezier(0.14, 0.86, 0.2, 1)' : 'none',
                  }}
                >
                  {BONUS_DRUM_SECTORS.map((sec) => (
                    <span
                      key={sec.index}
                      className="bonusDrumLabel"
                      style={{
                        transform: `rotate(${sec.index * 45 + 22.5}deg)`,
                        ['--sec-accent' as string]: sec.accent,
                      }}
                    >
                      <b>{sec.shortLabel}</b>
                    </span>
                  ))}
                </div>
                <div className="bonusDrumHub">
                  <Disc3 size={22} />
                </div>
              </div>

              <div className="bonusDrumInfo">
                <span className="eyebrow">Бесплатный спин раз в сутки</span>
                <h2>Барабан Бонусов BUBS</h2>
                <p>
                  8 секторов: бусты <b>+10% … +30%</b> к следующему пополнению на 2 часа или мгновенные капли прямо на
                  баланс.
                </p>
                {drumWin && (
                  <div className="bonusDrumResult">
                    <span>Ваш приз:</span>
                    <b>{drumWin.label}</b>
                  </div>
                )}
                <div className="bonusDrumActions">
                  <button
                    type="button"
                    className="btn btnGreen"
                    onClick={() => void spinDrum()}
                    disabled={!canSpinDrum || busy !== null}
                  >
                    {busy === 'drum'
                      ? 'Барабан крутится…'
                      : canSpinDrum
                        ? 'Крутить Барабан бесплатно'
                        : `Следующий спин через ${formatLeft(drumLeft)}`}
                  </button>
                  {activeCoupon && couponLeftMs > 0 && (
                    <button type="button" className="btn" onClick={() => setDepositOpen(true)}>
                      Использовать +{activeCoupon.percent}%
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          <div className="bonusGrid">
            <section className="panel bonusCard">
              <div className="bonusCardHead">
                <div>
                  <span className="eyebrow">Ежедневно</span>
                  <h2>Капля дня</h2>
                </div>
                <span className="bonusAmount">
                  <Coins value={state?.dailyAmount ?? 20} size={16} />
                </span>
              </div>
              {state?.vip && state.vip.tier.dailyMultiplier > 1 && (
                <span className="vipBonusNote" style={{ ['--vip-accent' as string]: state.vip.tier.color }}>
                  <Crown size={12} aria-hidden="true" /> VIP {state.vip.tier.name} · ×
                  {state.vip.tier.dailyMultiplier.toLocaleString('ru-RU')}
                </span>
              )}
              <p>Заходите каждые 24 часа и забирайте бесплатные капли для кейсов и быстрых режимов.</p>
              <div className="bonusTimer">
                {canClaim ? 'готово к получению' : `следующая через ${formatLeft(left)}`}
              </div>
              <button className="btn btnGreen btnBlock" onClick={() => void claimDaily()} disabled={!canClaim || busy !== null}>
                {busy === 'daily' ? 'Начисляем…' : canClaim ? 'Забрать бонус' : 'Уже получен'}
              </button>
            </section>

            <section className="panel">
              <div className="bonusCardHead">
                <div>
                  <span className="eyebrow">Промокод</span>
                  <h2>Активация кода</h2>
                </div>
                <Ticket size={20} aria-hidden="true" color="var(--gold)" />
              </div>
              <p>Введите промокод из соцсетей или раздачи стримера для мгновенного зачисления.</p>
              <div className="promoRow">
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  placeholder="ARENA15 / START20 / VIP25"
                  maxLength={24}
                  aria-label="Промокод"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && code.trim()) void applyPromo();
                  }}
                />
                <button className="btn btnPrimary" onClick={() => void applyPromo()} disabled={!code.trim() || busy !== null}>
                  Применить
                </button>
              </div>
              <div className="promoQuickChips">
                {[
                  { code: 'ARENA15', label: '+15% + спин Барабана' },
                  { code: 'START20', label: '+20% к пополнению' },
                  { code: 'VIP25', label: '+25% VIP' },
                ]
                  .filter((p) => !(state?.promos ?? user?.promos ?? []).includes(p.code))
                  .map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      className="promoQuickChip"
                      disabled={busy !== null}
                      onClick={() => void applyPromo(p.code)}
                    >
                      <b>{p.code}</b> {p.label}
                    </button>
                  ))}
              </div>
              <div className="promoUsed">
                {state?.promos.length ? (
                  state.promos.map((promo) => (
                    <span className="promoTag" key={promo}>
                      {promo} · активирован
                    </span>
                  ))
                ) : (
                  <span className="promoEmpty">Активированные коды появятся здесь</span>
                )}
              </div>
            </section>
          </div>

          <section className="section">
            <div className="sectionHead">
              <div>
                <span className="eyebrow">Стартовый буст</span>
                <h2 className="sectionTitle">Приветственная прибавка к первому депозиту</h2>
              </div>
            </div>
            <div className="bonusTiles">
              <div className={`bonusTile${user?.depositBonusUsed ? ' isUsed' : ''}`}>
                <span className="bonusTilePercent">+{bonusInfo?.percent ?? 5}%</span>
                <span className="bonusTileLabel">к первому пополнению</span>
                <em>{user?.depositBonusUsed ? 'активирован' : `до ${money(bonusInfo?.max ?? 1500)} капель`}</em>
              </div>
            </div>
          </section>

          {user && referral && (
            <section className="section">
              <div className="sectionHead">
                <div>
                  <span className="eyebrow">Партнёрская сеть</span>
                  <h2 className="sectionTitle">Приглашай друзей и получай {referral.percent}%</h2>
                </div>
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
                  Дашборд партнёра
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
