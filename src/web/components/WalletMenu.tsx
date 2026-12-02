import { useEffect, useRef, useState } from 'react';
import { Crown, Flame, Package, Plus, Sparkles, Ticket, Trophy, Wallet } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';

interface WalletReport {
  balance: number;
  inventory: { count: number; value: number };
  lifetime: {
    deposited: number;
    withdrawn: number;
    spent: number;
    won: number;
    soldPayout: number;
    bonus: number;
    realized: number;
    net: number;
  };
  today: {
    stakes: number;
    drops: number;
    bonus: number;
    sales: number;
    deposits: number;
    opens: number;
    net: number;
  };
  payout: { etaHours: number; source: 'rule' | 'observed'; medianHours: number | null; sample: number };
}

/**
 * Кошелёк в шапке коммерческой арены CS2:
 * мгновенный доступ к счёту, стоимости склада, активному купону/промокоду к пополнению
 * и быстрому вводу промокода (например, ARENA15) без негативных красных плашек.
 */
export function WalletMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, setDepositOpen, refresh, toast } = useApp();
  const [report, setReport] = useState<WalletReport | null>(null);
  const [error, setError] = useState('');
  const [promo, setPromo] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !user) return;
    let alive = true;
    setError('');
    void api
      .get<WalletReport>('/api/me/wallet')
      .then((data) => {
        if (alive) setReport(data);
      })
      .catch(() => {
        if (alive) setError('Кошелёк временно не загрузился');
      });
    return () => {
      alive = false;
    };
  }, [open, user, user?.balance]);

  useEffect(() => {
    if (!open) return;
    const click = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', click);
      document.removeEventListener('keydown', escape);
    };
  }, [open, onClose]);

  if (!open) return null;

  const activeCoupon =
    user?.activeDepositCoupon && new Date(user.activeDepositCoupon.expiresAt).getTime() > Date.now()
      ? user.activeDepositCoupon
      : null;

  const activateQuickPromo = async (codeRaw?: string) => {
    const clean = (codeRaw ?? promo).trim().toUpperCase();
    if (!clean || promoBusy) return;
    setPromoBusy(true);
    try {
      const res = await api.post<{
        kind?: 'balance' | 'deposit_percent';
        amount: number;
        percent?: number;
        freeDrumSpin?: boolean;
        code: string;
      }>('/api/bonus/promo', { code: clean });
      setPromo('');
      await refresh();
      if (res.kind === 'deposit_percent') {
        toast(
          `Код ${res.code}: буст +${res.percent}% к пополнению активирован${res.freeDrumSpin ? ' + спин Барабана!' : '!'}`,
          'ok',
        );
      } else {
        toast(`Код ${res.code}: +${money(res.amount)} зачислено!`, 'ok');
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Промокод не подошёл', 'error');
    } finally {
      setPromoBusy(false);
    }
  };

  return (
    <div className="walletPop" ref={ref} role="dialog" aria-label="Кошелёк игрока">
      <div className="walletPopHead">
        <span className="walletPopIcon" aria-hidden="true">
          <Wallet size={16} />
        </span>
        <div>
          <b>Игровой кошелёк</b>
          <span>баланс, склад скинов и активные бусты</span>
        </div>
      </div>

      {error ? (
        <p className="walletPopError">{error}. Попробуйте ещё раз.</p>
      ) : !report ? (
        <div className="walletPopSkeleton" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      ) : (
        <>
          <div className="walletPopBalance">
            <span>Баланс счёта</span>
            <b>{money(report.balance)} ₽</b>
            <button
              type="button"
              className="btn btnGreen btnSm"
              onClick={() => {
                onClose();
                setDepositOpen(true);
              }}
            >
              <Plus size={13} /> Пополнить
            </button>
          </div>

          <div className="walletPopToday">
            <div>
              <span>На складе</span>
              <b>{money(report.inventory.value)} ₽</b>
            </div>
            <div>
              <span>Лучший дроп</span>
              <b>{money(user?.stats.best ?? 0)} ₽</b>
            </div>
            <div className="moneyPlus">
              <span>Открытий</span>
              <b>{user?.stats.opened ?? 0}</b>
            </div>
          </div>

          {activeCoupon ? (
            <div className="walletCouponRow">
              <Sparkles size={14} color="var(--mint)" />
              <span>
                Активен буст <b>+{activeCoupon.percent}%</b> к следующему пополнению
              </span>
              <button
                type="button"
                className="btn btnSm btnGreen"
                onClick={() => {
                  onClose();
                  setDepositOpen(true);
                }}
              >
                Внести
              </button>
            </div>
          ) : (
            <div className="walletPromoBox">
              <div className="walletPromoRow">
                <Ticket size={13} />
                <input
                  value={promo}
                  onChange={(e) => setPromo(e.target.value.toUpperCase())}
                  placeholder="Промокод (ARENA15)"
                  maxLength={20}
                  onKeyDown={(e) => e.key === 'Enter' && void activateQuickPromo()}
                />
                <button
                  type="button"
                  className="btn btnSm"
                  disabled={promoBusy || !promo.trim()}
                  onClick={() => void activateQuickPromo()}
                >
                  ОК
                </button>
              </div>
              {!(user?.promos ?? []).includes('ARENA15') && (
                <button
                  type="button"
                  className="walletQuickPromoChip"
                  disabled={promoBusy}
                  onClick={() => void activateQuickPromo('ARENA15')}
                >
                  Активировать <b>ARENA15</b> (+15% к пополнению + Барабан)
                </button>
              )}
            </div>
          )}

          <div className="walletPopRows">
            <Link to="/inventory" onClick={onClose}>
              <Package size={14} />
              <span>
                Склад скинов <small>{report.inventory.count} шт. к обмену или выводу</small>
              </span>
              <b>{money(report.inventory.value)}</b>
            </Link>
            <Link to="/event" onClick={onClose}>
              <Flame size={14} />
              <span>
                Операция АРЕНА <small>награды за оборот ставок</small>
              </span>
              <b>8 ступеней</b>
            </Link>
            <Link to="/vip" onClick={onClose}>
              <Crown size={14} />
              <span>
                VIP-статус <small>{user?.vip?.tier.name ?? 'Старт'}</small>
              </span>
              <b>Рейкбек</b>
            </Link>
            <Link to="/bonus" onClick={onClose}>
              <Trophy size={14} />
              <span>
                Барабан Бонусов <small>спин каждые 24ч</small>
              </span>
              <b>до +30%</b>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
