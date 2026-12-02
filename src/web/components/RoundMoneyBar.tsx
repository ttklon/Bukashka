import { settleBalanceRound, settleItemRound } from '../../shared/round-math.ts';
import { money } from '../lib/format.ts';

function formatSigned(value: number): string {
  if (value === 0) return '0';
  return `${value > 0 ? '+' : '−'}${money(Math.abs(value))}`;
}

/**
 * Единая денежная лента раунда для игр на баланс (мины, плинко, кости, краш, колесо).
 * Всегда разделяет списание ставки, валовую выплату и чистый итог (`выплата − ставка`),
 * чтобы возврат ×0.5 никогда не выглядел как выигрыш.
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
  const toneClass = row.net > 0 ? 'isUp' : row.net < 0 ? 'isDown' : 'isEven';
  return (
    <div className={`moneyTrail roundMoneyBar${compact ? ' isCompact' : ''}`} role="status" aria-label="Разбор раунда">
      <span>
        ставка <b className="moneyMinus">−{money(row.stake)}</b>
      </span>
      <span>
        выплата <b className={row.payout > 0 ? 'moneyPlus' : ''}>{row.payout > 0 ? `+${money(row.payout)}` : '0'}</b>
      </span>
      <span className={toneClass}>
        чистый итог <b>{formatSigned(row.net)}</b>
      </span>
      {typeof balance === 'number' && Number.isFinite(balance) && (
        <span>
          баланс <b>{money(Math.round(balance))}</b>
        </span>
      )}
    </div>
  );
}

/**
 * Единая денежная лента для предметных режимов (кейсы, апгрейд, раскладка, баттлы):
 * показывает и каталожную стоимость полученного скина, и реальную сумму при продаже на баланс.
 */
export function ItemRoundBar({
  spent,
  itemValue,
  sellbackRate,
  spentLabel = 'вложено',
  gotLabel = 'скином',
}: {
  spent: number;
  itemValue: number;
  sellbackRate: number;
  spentLabel?: string;
  gotLabel?: string;
}) {
  const row = settleItemRound(spent, itemValue, sellbackRate);
  const cashTone = row.netByCash > 0 ? 'isUp' : row.netByCash < 0 ? 'isDown' : 'isEven';
  return (
    <div className="moneyTrail roundMoneyBar" role="status" aria-label="Разбор раунда по скинам и балансу">
      <span>
        {spentLabel} <b className="moneyMinus">−{money(row.spent)}</b>
      </span>
      <span>
        {gotLabel}{' '}
        <b className={row.itemValue > 0 ? 'moneyPlus' : ''}>
          {row.itemValue > 0 ? `+${money(row.itemValue)}` : '0'}
        </b>
      </span>
      <span>
        на баланс ({row.sellbackPercent}%) <b>{row.sellValue > 0 ? `+${money(row.sellValue)}` : '0'}</b>
      </span>
      <span className={cashTone}>
        итог <b>{formatSigned(row.netByCash)}</b>
      </span>
    </div>
  );
}
