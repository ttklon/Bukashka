import { settleBalanceRound, settleItemRound } from '../../shared/round-math.ts';
import { money } from '../lib/format.ts';

/**
 * Компактная сводка раунда для игр на баланс (мины, плинко, кости, краш, колесо):
 * подсвечивает множитель при окупе и показывает текущий баланс без занудных красных «минусов».
 */
export function BalanceRoundBar({
  stake,
  payout,
  balance,
  compact = false,
}: {
  stake: number;
  payout: number;
  balance?: number | null;
  compact?: boolean;
}) {
  const row = settleBalanceRound(stake, payout);
  const mult = row.stake > 0 && row.payout > 0 ? Math.round((row.payout / row.stake) * 100) / 100 : 0;
  return (
    <div className={`moneyTrail roundMoneyBar${compact ? ' isCompact' : ''}`} role="status" aria-label="Сводка раунда">
      <span>
        ставка <b>{money(row.stake)}</b>
      </span>
      <span>
        выигрыш <b className={row.payout > 0 ? 'moneyPlus' : ''}>{row.payout > 0 ? `+${money(row.payout)}` : '0'}</b>
      </span>
      {row.net > 0 && mult >= 1 && (
        <span className="isUp">
          окуп <b>×{mult.toLocaleString('ru-RU')}</b>
        </span>
      )}
      {typeof balance === 'number' && Number.isFinite(balance) && (
        <span>
          баланс <b>{money(Math.round(balance))}</b>
        </span>
      )}
    </div>
  );
}

/**
 * Компактная сводка предметного раунда (апгрейд, раскладка, баттлы):
 * показывает рыночную оценку полученного скина и сумму мгновенного выкупа.
 */
export function ItemRoundBar({
  spent,
  itemValue,
  sellbackRate,
  spentLabel = 'взнос',
  gotLabel = 'выигрыш',
}: {
  spent: number;
  itemValue: number;
  sellbackRate: number;
  spentLabel?: string;
  gotLabel?: string;
}) {
  const row = settleItemRound(spent, itemValue, sellbackRate);
  const mult = row.spent > 0 && row.itemValue > 0 ? Math.round((row.itemValue / row.spent) * 10) / 10 : 0;
  return (
    <div className="moneyTrail roundMoneyBar" role="status" aria-label="Сводка предметного раунда">
      <span>
        {spentLabel} <b>{money(row.spent)}</b>
      </span>
      <span>
        {gotLabel}{' '}
        <b className={row.itemValue > 0 ? 'moneyPlus' : ''}>
          {row.itemValue > 0 ? `${money(row.itemValue)}` : '0'}
        </b>
      </span>
      {row.itemValue > 0 && (
        <span>
          быстрый выкуп <b>+{money(row.sellValue)}</b>
        </span>
      )}
      {row.itemValue > row.spent && mult >= 1.1 && (
        <span className="isUp">
          окуп <b>×{mult.toLocaleString('ru-RU')}</b>
        </span>
      )}
    </div>
  );
}
