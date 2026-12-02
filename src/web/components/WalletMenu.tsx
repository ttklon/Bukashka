import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, History, Package, Plus, ShieldCheck, Wallet } from 'lucide-react';
import { api } from '../lib/api.ts';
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

const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${money(Math.abs(value))}`;

/**
 * Кошелёк в шапке: игрок в один клик видит, сколько поставил и сколько выпало
 * сегодня, сколько лежит в инвентаре и сколько уже выведено. Не дублирует
 * профиль, а отвечает на вопрос «где мои деньги» без перехода по трём экранам.
 */
export function WalletMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, setDepositOpen } = useApp();
  const [report, setReport] = useState<WalletReport | null>(null);
  const [error, setError] = useState('');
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
        if (alive) setError('Кошелёк не загрузился');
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

  const today = report?.today;
  const positive = (today?.net ?? 0) >= 0;

  return (
    <div className="walletPop" ref={ref} role="dialog" aria-label="Кошелёк">
      <div className="walletPopHead">
        <span className="walletPopIcon" aria-hidden="true">
          <Wallet size={16} />
        </span>
        <div>
          <b>Кошелёк</b>
          <span>баланс, инвентарь и дропы за день</span>
        </div>
      </div>

      {error ? (
        <p className="walletPopError">{error}. Обновите страницу.</p>
      ) : !report ? (
        <div className="walletPopSkeleton" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      ) : (
        <>
          <div className="walletPopBalance">
            <span>На балансе</span>
            <b>{money(report.balance)}</b>
            <button type="button" className="btn btnGreen btnSm" onClick={() => { onClose(); setDepositOpen(true); }}>
              <Plus size={13} /> Пополнить
            </button>
          </div>

          <div className="walletPopToday">
            <div>
              <span>Сегодня поставили</span>
              <b>{money(today?.stakes ?? 0)}</b>
            </div>
            <div>
              <span>Выпало</span>
              <b>{money((today?.drops ?? 0) + (today?.bonus ?? 0))}</b>
            </div>
            <div className={positive ? 'moneyPlus' : 'moneyMinus'}>
              <span>По дропам</span>
              <b>
                {positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                {signed(today?.net ?? 0)}
              </b>
            </div>
          </div>

          <div className="walletPopRows">
            <Link to="/inventory" onClick={onClose}>
              <Package size={14} />
              <span>
                Инвентарь <small>{report.inventory.count} предметов</small>
              </span>
              <b>{money(report.inventory.value)}</b>
            </Link>
            <Link to="/profile" onClick={onClose}>
              <History size={14} />
              <span>
                Итог по играм <small>с учётом продаж</small>
              </span>
              <b className={report.lifetime.net >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                {signed(report.lifetime.net)}
              </b>
            </Link>
            <Link to="/inventory" onClick={onClose}>
              <Package size={14} />
              <span>
                Выведено в Steam <small>по завершённым заявкам</small>
              </span>
              <b>{report.lifetime.withdrawn > 0 ? money(report.lifetime.withdrawn) : '—'}</b>
            </Link>
          </div>

          <div className="walletPopFoot">
            <ShieldCheck size={13} />
            <span>
              {report.payout.sample > 0
                ? `Вывод: медиана ${report.payout.medianHours ?? '—'} ч по ${report.payout.sample} заявкам`
                : `Вывод: ориентир ${report.payout.etaHours} ч, минимум 100 капель`}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
