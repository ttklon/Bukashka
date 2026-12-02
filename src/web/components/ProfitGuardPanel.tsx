import { ArrowDownRight, ArrowUpRight, Download, Lock, RefreshCw, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type { ProfitGuardReport } from '../../shared/profit.ts';
import { money } from '../lib/format.ts';

const pct = (value: number | null, digits = 1) =>
  value === null || !Number.isFinite(value) ? '—' : `${(value * 100).toFixed(digits).replace('.', ',')}%`;

const signed = (value: number) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;

const levelLabel: Record<ProfitGuardReport['status']['level'], string> = {
  ok: 'замок включён',
  watch: 'наблюдать',
  risk: 'риск',
  warming: 'мало данных',
};

const when = (iso: string | null) => {
  if (!iso) return 'ещё не запускался';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return 'только что';
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} ч назад` : `${Math.round(hours / 24)} дн назад`;
};

/**
 * Пульт прибыли отвечает на один вопрос: «если оставить всё как есть, сколько
 * площадка заработает и где течёт». Никаких обещаний по отдельному игроку —
 * только математика каталога, бонусов и последних семи дней.
 */
export function ProfitGuardPanel({
  report,
  busy,
  onAutofit,
  onToggleAutoFit,
  onToggleTests,
  onExport,
}: {
  report: ProfitGuardReport | null;
  busy: boolean;
  onAutofit: () => void;
  onToggleAutoFit: () => void;
  onToggleTests: () => void;
  onExport: () => void;
}) {
  if (!report) {
    return (
      <section className="panel profitGuard" id="admin-profit" aria-label="Замок прибыли">
        <div className="historyHead">
          <div>
            <span className="pnlEyebrow">owner mode</span>
            <h2>Замок прибыли</h2>
            <span className="historyHint">Считаем RTP каталога, маржу недели и прогноз…</span>
          </div>
        </div>
        <p className="adminHint">Загружаем пульт прибыли…</p>
      </section>
    );
  }

  const worst = [...report.cases].sort((a, b) => b.rtp - a.rtp).slice(0, 6);
  const modes = report.modes.filter((mode) => mode.stake > 0).sort((a, b) => b.stake - a.stake);
  const positive = report.projection.monthlyNet >= 0;

  return (
    <section className="panel profitGuard" id="admin-profit" aria-label="Замок прибыли">
      <div className="historyHead profitHead">
        <div>
          <span className="pnlEyebrow">owner mode</span>
          <h2>Замок прибыли</h2>
          <span className="historyHint">
            RTP не выше {pct(report.maxRtp, 0)} · цель {pct(report.targetRtp, 0)} · авто-fit {report.autoFit ? 'включён' : 'выключен'} ·{' '}
            {report.tests ? 'с тестовыми профилями' : 'только боевые профили'}
          </span>
        </div>
        <div className="adminHeadActions">
          <button
            type="button"
            className="btn btnSm"
            onClick={onExport}
            disabled={busy}
            title="Скачать статус, прогноз и маржу каждого кейса в CSV"
          >
            <Download size={14} /> CSV
          </button>
          <button
            type="button"
            className={`btn btnSm ${report.tests ? 'isActive' : ''}`}
            onClick={onToggleTests}
            disabled={busy}
            aria-pressed={report.tests}
            title="Тестовые профили QA и dev-стенда не должны давать ложную минусовую маржу"
          >
            {report.tests ? 'с тестовыми' : 'только боевые'}
          </button>
          <button
            type="button"
            className={`btn btnSm ${report.autoFit ? 'isActive' : ''}`}
            onClick={onToggleAutoFit}
            disabled={busy}
            aria-pressed={report.autoFit}
            title="Раз в сутки возвращать кейсы вне коридора к целевой цене"
          >
            <SlidersHorizontal size={14} /> авто-fit
          </button>
          <button className="btn btnSm" type="button" onClick={onAutofit} disabled={busy}>
            <RefreshCw size={14} className={busy ? 'isSpin' : undefined} /> выровнять
          </button>
          <span className={`profitStatus is-${report.status.level}`}>{levelLabel[report.status.level]}</span>
        </div>
      </div>

      <div className="profitHero">
        <div className="profitLead">
          <span>Прогноз на 30 дней</span>
          <b className={positive ? 'moneyPlus' : 'moneyMinus'}>{signed(report.projection.monthlyNet)}</b>
          <small>
            средний темп {signed(report.projection.avgDailyNet)} в день за 7 сут.
          </small>
        </div>
        <div className="profitStats">
          <div>
            <span>NET 7 дней</span>
            <b className={report.week.net >= 0 ? 'moneyPlus' : 'moneyMinus'}>{signed(report.week.net)}</b>
            <small>{pct(report.week.margin)} маржи</small>
          </div>
          <div>
            <span>Оставляет 1 000</span>
            <b className="moneyPlus">+{money(report.projection.edgePer1000)}</b>
            <small>с учётом выкупа скинов</small>
          </div>
          <div>
            <span>Окупает бонусы</span>
            <b>{report.projection.breakEvenTurnover > 0 ? money(report.projection.breakEvenTurnover) : '—'}</b>
            <small>оборота за 7 дней</small>
          </div>
          <div>
            <span>Каталог</span>
            <b>
              {report.coverage.ok}/{report.coverage.published}
            </b>
            <small>кейсов в коридоре</small>
          </div>
          {report.profitValve && (
            <div title={report.profitValve.headline}>
              <span>Клапан бонусов</span>
              <b className={report.profitValve.bonusThrottleActive ? 'moneyMinus' : 'moneyPlus'}>
                {report.profitValve.bonusThrottleActive ? 'Дроссель активен' : 'В бюджете'}
              </b>
              <small>
                {(report.profitValve.observedBonusShare * 100).toFixed(1)}% /{' '}
                {(report.profitValve.bonusBudgetCapPct * 100).toFixed(0)}% лимит
              </small>
            </div>
          )}
        </div>
      </div>

      {report.unitEconomics && (
        <div className="profitEconomics" aria-label="Гарантированная математика владельца">
          <div>
            <span>Каталожный RTP</span>
            <b>{report.unitEconomics.catalogRtpPct.toFixed(1)}%</b>
            <small>маржа витрины {report.unitEconomics.catalogEdgePct.toFixed(1)}%</small>
          </div>
          <div>
            <span>Реальный возврат</span>
            <b>{report.unitEconomics.effectiveRtpPct.toFixed(1)}%</b>
            <small>выкуп {report.unitEconomics.sellbackPct}% ({report.unitEconomics.sellbackSharePct}% дропов)</small>
          </div>
          <div>
            <span>Маржа владельца</span>
            <b className="moneyPlus">+{report.unitEconomics.effectiveEdgePct.toFixed(1)}%</b>
            <small>чистая после бонусов: {report.unitEconomics.netEdgeAfterBonusesPct.toFixed(1)}%</small>
          </div>
          <div>
            <span>Прокрутка депозита</span>
            <b>×{report.unitEconomics.turnoverMultiplier.toFixed(1)}</b>
            <small>{report.unitEconomics.guaranteedPositive ? 'плюсовое МО на дистанции' : 'проверьте бонусы'}</small>
          </div>
        </div>
      )}

      <div className="profitStatusLine">
        <span className="profitLock">
          <Lock size={14} /> {report.status.headline}
        </span>
        <span className="profitWhen">авто-fit: {when(report.lastFitAt)}</span>
      </div>
      {report.status.notes.length > 0 && (
        <ul className="profitNotes">
          {report.status.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <div className="profitGrid">
        <div className="profitBlock">
          <div className="profitBlockHead">
            <h3>Самые тонкие кейсы</h3>
            <span>RTP · остаток с 1 000</span>
          </div>
          <div className="profitCases">
            {worst.map((row) => (
              <div className="profitCaseRow" key={row.id}>
                <span className="profitCaseName">
                  <b>{row.name}</b>
                  <small>
                    {money(row.price)} · ×{row.multiplier}
                    {row.realizedOpens ? ` · откр. ${money(row.realizedOpens)}` : ''}
                    {row.realizedRtp !== null && row.realizedRtp !== undefined
                      ? ` · факт ${(row.realizedRtp * 100).toFixed(1)}%`
                      : ''}
                  </small>
                </span>
                <span className={`profitRtp is-${row.status}`}>{pct(row.rtp)}</span>
                <span className={row.expectedNetPer1000 >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                  {signed(row.expectedNetPer1000)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="profitBlock">
          <div className="profitBlockHead">
            <h3>{report.modesScope === 'week' ? 'Режимы за 7 дней' : 'Режимы за всё время'}</h3>
            <span>ставки · NET · RTP</span>
          </div>
          {modes.length === 0 ? (
            <p className="adminHint">Ставок за неделю нет — включится с первым оборотом.</p>
          ) : (
            <div className="profitModes">
              {modes.map((mode) => (
                <div className="profitModeRow" key={mode.mode}>
                  <span className="profitModeName">
                    <b>{mode.label}</b>
                    <small>{mode.cash ? 'деньги' : 'предметы'}</small>
                  </span>
                  <span>{money(mode.stake)}</span>
                  <span className={mode.net >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                    {mode.net >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                    {signed(mode.net)}
                  </span>
                  <span>{pct(mode.rtp)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="profitFoot">
        <span>
          <ShieldCheck size={14} /> Замок не подкручивает отдельный дроп. Он держит цену так, чтобы на дистанции
          математика была на стороне площадки.
        </span>
        <span>
          сегодня: {money(report.today.stakes)} ставок · {signed(report.today.net)} NET
        </span>
      </div>
    </section>
  );
}
