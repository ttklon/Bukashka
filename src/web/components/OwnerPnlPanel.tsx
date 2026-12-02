import { useState } from 'react';
import type { OwnerPnlReport } from '../../shared/owner-pl.ts';
import { money } from '../lib/format.ts';

const pct = (value: number | null, digits = 1) =>
  value === null || !Number.isFinite(value) ? '—' : `${(value * 100).toFixed(digits)}%`;

const levelLabel: Record<OwnerPnlReport['status']['level'], string> = {
  ok: 'в норме',
  watch: 'наблюдать',
  risk: 'риск',
  warming: 'мало данных',
};

const modeLabel: Record<OwnerPnlReport['modes'][number]['mode'], string> = {
  cases: 'Кейсы',
  games: 'Мини-игры',
  battles: 'Баттлы',
  upgrade: 'Апгрейд',
  contract: 'Раскладка',
};

const dayLabel = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/**
 * Один экран для вопроса «сколько мы реально заработали».
 * Специально без графиков-бирюлек: сначала цифры, потом ряд и игроки.
 */
export function OwnerPnlPanel({
  report,
  days,
  includeTest,
  onDays,
  onIncludeTest,
  onExport,
}: {
  report: OwnerPnlReport | null;
  days: number;
  includeTest: boolean;
  onDays: (days: number) => void;
  onIncludeTest: () => void;
  onExport: () => void;
}) {
  const [scenario, setScenario] = useState(100_000);
  if (!report) {
    return (
      <section className="panel adminPnl" id="admin-pnl" aria-label="P&L владельца">
        <div className="historyHead">
          <div>
            <h2>Деньги площадки</h2>
            <span className="historyHint">Считаем оборот, выплаты, sellback и бонусы…</span>
          </div>
        </div>
        <p className="adminHint">Загружаем P&L…</p>
      </section>
    );
  }

  const peak = Math.max(1, ...report.series.flatMap((point) => [point.deposits, point.turnover]));
  const paidPrize = report.turnover - report.grossGgr;
  const deductions = report.bonusCost + report.freeCaseCost + report.referralCost;
  const flow = [
    { label: 'Оборот', value: report.turnover, tone: 'base' },
    { label: 'Выплаты игрокам', value: -paidPrize, tone: 'out' },
    { label: 'GGR после выплат', value: report.grossGgr, tone: report.grossGgr >= 0 ? 'in' : 'out' },
    { label: 'Sellback', value: report.sellbackProfit, tone: 'in' },
    { label: 'Бонусы и акции', value: -deductions, tone: 'out' },
    { label: 'NET владельца', value: report.netRevenue, tone: report.netRevenue >= 0 ? 'netGood' : 'netBad' },
  ];
  const flowPeak = Math.max(1, ...flow.map((row) => Math.abs(row.value)));
  const scenarioBefore = Math.round(scenario * report.expectedMarginAllSold);
  const scenarioBonus = report.bonusShare ?? 0;
  const scenarioAfter = Math.round(scenarioBefore - scenario * scenarioBonus);
  const signed = (value: number) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;

  return (
    <section className="panel adminPnl" id="admin-pnl" aria-label="P&L владельца">
      <div className="historyHead">
        <div>
          <span className="pnlEyebrow">пульт владельца</span>
          <h2>Деньги площадки</h2>
          <span className="historyHint">
            за всё время · формулы: GGR + sellback − бонусы − кейсы дня − рефералы
          </span>
        </div>
        <div className="adminHeadActions">
          {[7, 14, 30].map((value) => (
            <button
              key={value}
              className={`btn btnSm ${days === value ? 'isActive' : ''}`}
              onClick={() => onDays(value)}
              type="button"
            >
              {value} дн.
            </button>
          ))}
          <button
            className={`btn btnSm ${includeTest ? 'isActive' : ''}`}
            onClick={onIncludeTest}
            type="button"
            aria-pressed={includeTest}
            title="Показать смоук и QA-профили стенда"
          >
            тестовые
          </button>
          <button className="btn btnSm" onClick={onExport} type="button" title="Скачать P&L для бухгалтерии">
            CSV
          </button>
          <span className={`pnlStatus is-${report.status.level}`}>{levelLabel[report.status.level]}</span>
        </div>
      </div>

      <div className="pnlHero">
        <div className="pnlHeroMain">
          <span>Чистыми после выплат</span>
          <b className={report.netRevenue >= 0 ? 'moneyPlus' : 'moneyMinus'}>{money(report.netRevenue)}</b>
          <small>{report.status.headline}</small>
        </div>
        <div>
          <span>Маржа</span>
          <b>{pct(report.ownerMargin)}</b>
          <small>от оборота {money(report.turnover)}</small>
        </div>
        <div>
          <span>Фактический RTP</span>
          <b>{pct(report.nominalRtp)}</b>
          <small>цель {pct(report.targetRtp, 0)} · после продаж {pct(report.realizedRtp)}</small>
        </div>
        <div>
          <span>Обязательства</span>
          <b>{money(report.liability)}</b>
          <small>баланс + инвентарь + выводы в работе</small>
        </div>
      </div>

      <div className="pnlMath">
        <div><span>Депозиты</span><b>{money(report.deposits)}</b></div>
        <div><span>Выведено</span><b>{money(report.withdrawnDone)}</b></div>
        <div><span>В работе</span><b>{money(report.withdrawnPending)}</b></div>
        <div><span>GGR</span><b>{money(report.grossGgr)}</b></div>
        <div><span>Sellback</span><b className="moneyPlus">+{money(report.sellbackProfit)}</b></div>
        {(report.exchangeBurnProfit ?? 0) > 0 && (
          <div title="Снижение обязательств по инвентарю за счёт комиссии Апгрейда, Контрактов и Обменника скинов">
            <span>Сжигание скинов</span>
            <b className="moneyPlus">+{money(report.exchangeBurnProfit ?? 0)}</b>
          </div>
        )}
        <div><span>Бонусы</span><b className="moneyMinus">−{money(report.bonusCost)}</b></div>
        <div><span>Кейс дня</span><b className="moneyMinus">−{money(report.freeCaseCost)}</b></div>
        <div><span>Рефералы</span><b className="moneyMinus">−{money(report.referralCost)}</b></div>
        <div><span>Касса</span><b>{money(report.cash)}</b></div>
        <div><span>Капитал</span><b className={report.equity >= 0 ? 'moneyPlus' : 'moneyMinus'}>{money(report.equity)}</b></div>
      </div>

      <div className="pnlModes" aria-label="Маржа по режимам">
        <div className="pnlBlockHead">
          <div>
            <h3>Где остаётся маржа</h3>
            <span>
              остаток = ставки − выплаты · предметы не входят в денежный GGR · у профилей до P30 разбивки нет,
              новые ставки считаются сразу
            </span>
          </div>
        </div>
        <div className="pnlModeGrid">
          {report.modes.map((row) => (
            <article className={`pnlMode is-${row.cash ? 'cash' : 'items'}`} key={row.mode}>
              <span>
                {modeLabel[row.mode]} <em>{row.cash ? 'деньги' : 'предметы'}</em>
              </span>
              <b className={row.net >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                {row.stake > 0 ? signed(row.net) : '—'}
              </b>
              <small>
                {row.stake > 0
                  ? `${money(row.stake)} ставок · RTP ${pct(row.rtp)}`
                  : 'пока нет ставок'}
              </small>
              <i aria-hidden="true" style={{ width: `${row.stake > 0 ? Math.min(100, Math.max(2, (Math.abs(row.net) / Math.max(1, row.stake)) * 100)) : 2}%` }} />
            </article>
          ))}
        </div>
      </div>

      <div className="pnlFlow">
        <div className="pnlBridge">
          <div className="pnlBlockHead">
            <div>
              <h3>Куда уходят деньги</h3>
              <span>от оборота до чистых, без скрытых строк</span>
            </div>
          </div>
          <div className="pnlBridgeRows">
            {flow.map((row) => (
              <div className={`pnlBridgeRow is-${row.tone}`} key={row.label}>
                <span>{row.label}</span>
                <div className="pnlBridgeBar" aria-hidden="true">
                  <i style={{ width: `${Math.max(1, (Math.abs(row.value) / flowPeak) * 100)}%` }} />
                </div>
                <b>{signed(row.value)}</b>
              </div>
            ))}
          </div>
        </div>

        <div className="pnlScenario">
          <div className="pnlBlockHead">
            <div>
              <h3>Сценарий оборота</h3>
              <span>что останется при текущей доле бонусов</span>
            </div>
          </div>
          <label className="pnlScenarioRange">
            <span>Оборот за период</span>
            <b>{money(scenario)}</b>
            <input
              type="range"
              min={10_000}
              max={1_000_000}
              step={10_000}
              value={scenario}
              onChange={(event) => setScenario(Number(event.target.value))}
              aria-label="Оборот для сценария"
            />
          </label>
          <div className="pnlScenarioOut">
            <div>
              <span>до бонусов</span>
              <b className="moneyPlus">+{money(scenarioBefore)}</b>
            </div>
            <div>
              <span>после бонусов</span>
              <b className={scenarioAfter >= 0 ? 'moneyPlus' : 'moneyMinus'}>{signed(scenarioAfter)}</b>
            </div>
          </div>
          <small>
            Расчёт: цена при цели {pct(report.targetRtp, 0)} и продаже {pct(report.sellbackRate, 0)}; бонусы —{' '}
            {pct(scenarioBonus)} оборота по текущему окну. Это ориентир, а не гарантия: дисперсия может дать минус.
          </small>
        </div>
      </div>

      <div className="pnlColumns">
        <div className="pnlSeries">
          <div className="pnlBlockHead">
            <div>
              <h3>Движение по дням</h3>
              <span>депозиты и оборот по последним записям леджера · окно {report.days} дн.</span>
            </div>
            <div className="pnlLegend"><i className="isDeposit" />депозит <i className="isTurnover" />оборот</div>
          </div>
          {report.series.length === 0 ? (
            <p className="adminHint">Пока нет операций за окно.</p>
          ) : (
            <div className="pnlBars" role="img" aria-label="Депозиты и оборот по дням">
              {report.series.map((point) => (
                <div className="pnlBarDay" key={point.date}>
                  <div className="pnlBarPair">
                    <i className="isDeposit" style={{ height: `${Math.max(2, (point.deposits / peak) * 100)}%` }} title={`Депозиты: ${money(point.deposits)}`} />
                    <i className="isTurnover" style={{ height: `${Math.max(2, (point.turnover / peak) * 100)}%` }} title={`Оборот: ${money(point.turnover)}`} />
                  </div>
                  <span>{dayLabel(point.date)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="pnlNotes">
          <div className="pnlBlockHead">
            <div>
              <h3>Что делать</h3>
              <span>подсказки по цифрам, а не общие слова</span>
            </div>
          </div>
          <ul>
            {report.status.notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
          {includeTest ? (
            <small className="pnlHidden isTest">Показаны тестовые профили — это не бизнес-метрики.</small>
          ) : report.excludedAccounts > 0 ? (
            <small className="pnlHidden">
              {report.accounts === 0
                ? `Реальных игроков пока нет. ${report.excludedAccounts} тестовых профилей скрыто — включите «тестовые», чтобы увидеть их цифры.`
                : `${report.excludedAccounts} тестовых профилей стенда не входят в расчёт`}
            </small>
          ) : null}
          <div className="pnlExpectation">
            <span>Если всё продавать сразу</span>
            <b>+{money(report.expectedNetPer1000)} на 1 000 оборота</b>
            <small>цель {pct(report.targetRtp, 0)} · продажа {pct(report.sellbackRate, 0)}</small>
          </div>
        </div>
      </div>

      <div className="pnlPlayers">
        <div className="pnlTable">
          <h3>Кто приносит</h3>
          <div className="pnlRow pnlHead"><span>игрок</span><span>депозит</span><span>обязательства</span><span>вклад</span></div>
          {report.topContributors.length === 0 ? <p className="adminHint">Нет положительного вклада.</p> : report.topContributors.map((player) => (
            <div className="pnlRow" key={player.id}>
              <b>{player.name}</b>
              <span>{money(player.deposits)}</span>
              <span>{money(player.liability)}</span>
              <span className="moneyPlus">+{money(player.contribution)}</span>
            </div>
          ))}
        </div>
        <div className="pnlTable">
          <h3>Кто забрал больше</h3>
          <div className="pnlRow pnlHead"><span>игрок</span><span>выведено</span><span>обязательства</span><span>вклад</span></div>
          {report.topWinners.length === 0 ? <p className="adminHint">Никто не в минусе — редкий день.</p> : report.topWinners.map((player) => (
            <div className="pnlRow" key={player.id}>
              <b>{player.name}</b>
              <span>{money(player.withdrawals)}</span>
              <span>{money(player.liability)}</span>
              <span className="moneyMinus">{money(player.contribution)}</span>
            </div>
          ))}
        </div>
      </div>

      <p className="pnlFoot">
        {report.accounts} аккаунтов · {report.ledgerRows} записей леджера (глубина {report.ledgerCoverageDays} дн.) · обновлено{' '}
        {new Date(report.generatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
        {report.ledgerRows === 0 ? ' · дневной ряд появится после первых операций' : ''}
      </p>
    </section>
  );
}
