import { useCallback, useEffect, useState } from 'react';
import { Dices, ShieldCheck, Sliders, TrendingUp, Zap } from 'lucide-react';
import { api } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { resetEconomyCache } from '../lib/economy.ts';
import { simulateOwnerCashflow, type YieldPresetId } from '../../shared/treasury-engine.ts';
import type { MonteCarloAuditResult, WholesaleSkinQuote } from '../../shared/wholesale-pricer.ts';
import type { CohortSimulationResult } from '../../shared/ticket-ranges.ts';
import type { GlobalSolvencyReport } from '../../shared/house-pool.ts';
import type { SkinProcurementRoute } from '../../shared/cs2-venue-router.ts';

interface TreasuryPayload {
  pool: {
    realDepositsRub: number;
    completedWithdrawCatalogRub: number;
    estimatedWholesaleCostRub: number;
    netCashPoolRub: number;
    shieldHeldCount: number;
  };
  solvency?: GlobalSolvencyReport;
  procurementSample?: SkinProcurementRoute[];
  housePool?: {
    poolGuardEnabled: boolean;
    lockedProfitSharePct: number;
    lockedOwnerVaultRub: number;
    availablePrizePoolRub: number;
    maxSingleDropCapRub: number;
    estimatedOwnerNetCashRub: number;
    knifePoolState: 'accumulating' | 'ready_covert' | 'ready_knives';
    headline: string;
  };
  activePreset: YieldPresetId | null;
  presets: {
    id: YieldPresetId;
    title: string;
    subtitle: string;
    targetRtp: number;
    sellbackRate: number;
    changerEdge: number;
    projectedPer500k: {
      netOwnerCashProfitRub: number;
      netOwnerCashMarginPct: number;
    };
  }[];
  economy: {
    targetRtp: number;
    sellbackRate: number;
    bonusBudgetCapPct: number;
  };
  autoRtp?: {
    enabled: boolean;
    state: string;
    effectiveRtp: number;
    headline: string;
  };
}

export function AdminTreasuryPanel({
  headers,
  onApplied,
}: {
  headers: Record<string, string>;
  onApplied?: () => void;
}) {
  const [data, setData] = useState<TreasuryPayload | null>(null);
  const [busyPreset, setBusyPreset] = useState<string | null>(null);
  const [simDeposits, setSimDeposits] = useState(500_000);
  const [simDiscountPct, setSimDiscountPct] = useState(22);
  const [mcBusy, setMcBusy] = useState(false);
  const [mcReport, setMcReport] = useState<{
    audit: MonteCarloAuditResult;
    sampleItems: { name: string; quote: WholesaleSkinQuote }[];
  } | null>(null);
  const [cohortBusy, setCohortBusy] = useState(false);
  const [cohortAvgDep, setCohortAvgDep] = useState(2500);
  const [cohortPromoPct, setCohortPromoPct] = useState(15);
  const [cohortReport, setCohortReport] = useState<{
    cohort: CohortSimulationResult;
  } | null>(null);
  const [purgeBusy, setPurgeBusy] = useState(false);

  const purgeSmoke = async () => {
    setPurgeBusy(true);
    try {
      await api.post('/api/admin/cleanup-smoke', {}, headers);
      await load();
      onApplied?.();
    } finally {
      setPurgeBusy(false);
    }
  };

  const runCohortSim = async () => {
    setCohortBusy(true);
    try {
      const res = await api.post<{ cohort: CohortSimulationResult }>(
        '/api/admin/treasury/simulate-cohort',
        { players: 100, avgDepositRub: cohortAvgDep, promoDepositBonusPct: cohortPromoPct },
        headers,
      );
      setCohortReport(res);
    } finally {
      setCohortBusy(false);
    }
  };

  const runMonteCarlo = async () => {
    setMcBusy(true);
    try {
      const res = await api.post<{
        audit: MonteCarloAuditResult;
        sampleItems: { name: string; quote: WholesaleSkinQuote }[];
      }>('/api/admin/treasury/monte-carlo', { spins: 10_000 }, headers);
      setMcReport(res);
    } finally {
      setMcBusy(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const next = await api.get<TreasuryPayload>('/api/admin/treasury', headers);
      setData(next);
    } catch {
      // Если токен ещё не прошёл 2FA, панель просто подождёт.
    }
  }, [headers]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyPreset = async (presetId: YieldPresetId) => {
    setBusyPreset(presetId);
    try {
      const next = await api.post<TreasuryPayload>(
        '/api/admin/treasury/preset',
        { presetId },
        headers,
      );
      resetEconomyCache();
      setData(next);
      onApplied?.();
    } finally {
      setBusyPreset(null);
    }
  };

  if (!data) return null;

  const sim = simulateOwnerCashflow({
    monthlyDepositsRub: simDeposits,
    targetRtp: data.economy.targetRtp,
    sellbackRate: data.economy.sellbackRate,
    marketWholesaleDiscount: simDiscountPct / 100,
    bonusBudgetCapPct: data.economy.bonusBudgetCapPct,
  });

  return (
    <section className="treasuryCockpit" aria-label="Пульт автоматического дохода владельца">
      <div className="treasuryHead">
        <div>
          <span className="treasuryEyebrow">
            <TrendingUp size={13} aria-hidden="true" /> Автоматическая экономика владельца
          </span>
          <h2>Пульт Доходности и Казначейский Щит</h2>
          <p>
            Переключайте коммерческий профиль маржи в один клик: все 42 кейса, баттлы, апгрейд, обменник и клапан
            бонусов пересчитываются мгновенно, а бездепозитные выводы автоматически уходят на паузу.
          </p>
        </div>
        <div className="treasuryShieldPill">
          <ShieldCheck size={16} aria-hidden="true" />
          <div>
            <b>Щит выплат + Авто-RTP активны</b>
            <span>
              Касса: {money(data.pool.netCashPoolRub)} ₽ · На паузе: {data.pool.shieldHeldCount}
              {data.autoRtp ? ` · Эфф. RTP ${(data.autoRtp.effectiveRtp * 100).toFixed(1)}%` : ''}
            </span>
          </div>
        </div>
      </div>

      {data.housePool && (
        <div className="ownerVaultPanel" aria-label="Несгораемый сейф владельца и оперативный банк выдачи">
          <div className="ownerVaultHeader">
            <div>
              <b>Несгораемый сейф владельца + Оперативный банк выдачи</b>
              <span>{data.housePool.headline}</span>
            </div>
            <button
              type="button"
              className="btn btnSm"
              onClick={() => void purgeSmoke()}
              disabled={purgeBusy}
              title="Удалить автоматические смоук-аккаунты и их тестовые тикеты"
            >
              {purgeBusy ? 'Очистка…' : 'Очистить смоук-ботов'}
            </button>
          </div>
          <div className="ownerVaultGrid">
            <div className="ownerVaultCard isVault">
              <span>Несгораемый сейф ({data.housePool.lockedProfitSharePct}% с оборота)</span>
              <strong>+{money(data.housePool.lockedOwnerVaultRub)} ₽</strong>
              <small>Фиксируется сразу до розыгрыша и не расходуется на призы</small>
            </div>
            <div className="ownerVaultCard">
              <span>Оперативный банк выдачи (Пул)</span>
              <strong>{money(data.housePool.availablePrizePoolRub)} ₽</strong>
              <small>Потолок единичного дропа из пула: до {money(data.housePool.maxSingleDropCapRub)} ₽</small>
            </div>
            <div className="ownerVaultCard">
              <span>Статус выдачи редких скинов</span>
              <strong>
                {data.housePool.knifePoolState === 'ready_knives'
                  ? '★ Ножи открыты из пула'
                  : data.housePool.knifePoolState === 'ready_covert'
                    ? 'Тайное открыто · копим ножи'
                    : 'Накопление резерва пула'}
              </strong>
              <small>Крупные скины оплачиваются накопленным пулом игроков</small>
            </div>
            <div className="ownerVaultCard isNet">
              <span>Расчётный чистый кэш владельца</span>
              <strong className={data.housePool.estimatedOwnerNetCashRub >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                {data.housePool.estimatedOwnerNetCashRub >= 0 ? '+' : ''}
                {money(data.housePool.estimatedOwnerNetCashRub)} ₽
              </strong>
              <small>С учётом оптового закупа скинов (−24% P2P) и эквайринга (3.2%)</small>
            </div>
          </div>

          {data.solvency && (
            <div className="solvencyEquationBar" style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <div>
                  <b style={{ color: 'var(--ink)' }}>
                    Математический замок выплат: {data.solvency.formulaSummary}
                  </b>
                  <small style={{ display: 'block', color: 'var(--ink-dim)', marginTop: 2 }}>
                    Ни один игрок и ни одна серия открытий не может вывести со склада больше, чем суммарно внесли реальными деньгами все игроки минус ваш 20% сейф (загрузка пула: {data.solvency.utilizationPct}%).
                  </small>
                </div>
                <span className="treasuryPresetBadge" style={{ whiteSpace: 'nowrap' }}>
                  Гарантированный кэш: {money(data.solvency.guaranteedOwnerCashFloorRub)} ₽
                </span>
              </div>
              {data.procurementSample && data.procurementSample.length > 0 && (
                <div className="treasuryWholesaleStrip" style={{ marginTop: 10 }}>
                  {data.procurementSample.slice(0, 4).map((route) => (
                    <span key={route.skinId} className="wholesaleSampleChip">
                      <b>{route.skinName}</b> ({route.wearCode}): витрина {money(route.catalogPriceRub)} ₽ → авто-закуп{' '}
                      <em>{money(route.wholesaleBuyRub)} ₽</em> на <b>{route.bestVenue}</b> (арбитраж +{money(route.ownerArbitrageRub)} ₽ / +{route.ownerArbitragePct}%, ~{route.deliveryEtaMin} мин)
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="treasuryPresets">
        {data.presets.map((preset) => {
          const isCurrent = data.activePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`treasuryPresetCard${isCurrent ? ' isCurrent' : ''}`}
              disabled={busyPreset !== null}
              onClick={() => void applyPreset(preset.id)}
            >
              <div className="treasuryPresetTop">
                <b>{preset.title}</b>
                <span className="treasuryPresetBadge">
                  {isCurrent ? 'Включён' : `RTP ${Math.round(preset.targetRtp * 100)}%`}
                </span>
              </div>
              <p>{preset.subtitle}</p>
              <div className="treasuryPresetStats">
                <span>Выкуп: {Math.round(preset.sellbackRate * 100)}%</span>
                <span>Чейнджер: {Math.round(preset.changerEdge * 100)}%</span>
                <strong>
                  +{money(preset.projectedPer500k.netOwnerCashProfitRub)} ₽ ({preset.projectedPer500k.netOwnerCashMarginPct}%) с 500k ₽
                </strong>
              </div>
            </button>
          );
        })}
      </div>

      <div className="treasurySimBox">
        <div className="treasurySimControls">
          <div className="treasurySimHeader">
            <Sliders size={14} aria-hidden="true" />
            <b>Калькулятор чистой рублёвой прибыли владельца (при текущем RTP {Math.round(data.economy.targetRtp * 100)}%)</b>
          </div>
          <label className="treasurySliderRow">
            <span>
              Живые пополнения игроков в месяц: <b>{money(simDeposits)} ₽</b>
            </span>
            <input
              type="range"
              min={50_000}
              max={5_000_000}
              step={50_000}
              value={simDeposits}
              onChange={(e) => setSimDeposits(Number(e.target.value))}
            />
          </label>
          <label className="treasurySliderRow">
            <span>
              Оптовый дисконт закупа скинов трейд-ботом к цене сайта: <b>{simDiscountPct}%</b>
            </span>
            <input
              type="range"
              min={0}
              max={35}
              step={1}
              value={simDiscountPct}
              onChange={(e) => setSimDiscountPct(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="treasurySimMetrics">
          <div className="treasuryMetric">
            <span>Оборот ставок (×{sim.wagerMultiplier})</span>
            <b>{money(sim.expectedSpinTurnoverRub)} ₽</b>
          </div>
          <div className="treasuryMetric">
            <span>Закуп скинов ботом</span>
            <b>−{money(sim.wholesaleSkinCostRub)} ₽</b>
            <small>экономия опта +{money(sim.wholesaleSavedRub)} ₽</small>
          </div>
          <div className="treasuryMetric">
            <span>Эквайринг (3,5%)</span>
            <b>−{money(sim.paymentGatewayFeeRub)} ₽</b>
          </div>
          <div className="treasuryMetric isProfit">
            <span>
              <Zap size={12} aria-hidden="true" /> Чистая прибыль в карман владельца
            </span>
            <b>
              +{money(sim.netOwnerCashProfitRub)} ₽ ({sim.netOwnerCashMarginPct}%)
            </b>
          </div>
        </div>
      </div>

      <div className="treasuryMonteCarlo">
        <div className="treasuryMcBar">
          <div>
            <b>Живой стресс-аудит Монте-Карло + Оптовый Прайсер скинов (CSFloat / Market.CSGO)</b>
            <span>
              Прогоняет 10 000 реальных открытий по всем 42 кейсам каталога с учётом выкупа, чейнджера и оптового закупа скинов трейд-ботом
            </span>
          </div>
          <button type="button" className="btn btnSm btnGreen" onClick={() => void runMonteCarlo()} disabled={mcBusy}>
            <Dices size={14} />
            {mcBusy ? 'Прогон 10 000 спинов…' : 'Прогнать 10 000 спинов'}
          </button>
        </div>

        {mcReport && (
          <div className="treasuryMcBody">
            <div className="treasurySimMetrics">
              <div className="treasuryMetric">
                <span>Депозиты на {money(mcReport.audit.spins)} спинов</span>
                <b>{money(mcReport.audit.totalDepositsSimulatedRub)} ₽</b>
                <small>факт RTP каталога: {mcReport.audit.realizedCatalogRtpPct}%</small>
              </div>
              <div className="treasuryMetric">
                <span>Сгорело (выкуп + апгрейд)</span>
                <b>+{money(mcReport.audit.sellbackBurnProfitDrops + mcReport.audit.changerAndUpgradeBurnDrops)}</b>
                <small>макс. просадка банка: {mcReport.audit.maxBankDrawdownPct}%</small>
              </div>
              <div className="treasuryMetric">
                <span>Оптовый арбитраж выдачи</span>
                <b>+{money(mcReport.audit.wholesaleArbitrageSavedRub)} ₽</b>
                <small>витрина {money(mcReport.audit.skinsWithdrawnSiteValue)} → закуп {money(mcReport.audit.skinsWithdrawnWholesaleCostRub)} ₽</small>
              </div>
              <div className="treasuryMetric isProfit">
                <span>Доказанный плюс владельца</span>
                <b>
                  +{money(mcReport.audit.netOwnerProfitRub)} ₽ ({mcReport.audit.netOwnerMarginOfDepositsPct}%)
                </b>
                <small>после эквайринга и бонусов</small>
              </div>
            </div>
            {mcReport.sampleItems.length > 0 && (
              <div className="treasuryWholesaleStrip">
                {mcReport.sampleItems.map((row) => (
                  <span key={row.name} className="wholesaleSampleChip">
                    <b>{row.name}</b>: витрина {money(row.quote.sitePriceRub)} ₽ → закуп бота{' '}
                    <em>{money(row.quote.wholesaleCostRub)} ₽</em> ({row.quote.sourceMarket}, −{row.quote.discountPct}%)
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="treasuryMonteCarlo" style={{ marginTop: 14 }}>
        <div className="treasuryMcBar">
          <div>
            <b>Когортный водопад 100 игроков по всем режимам (Кейсы + Баттлы + Апгрейд + Чейнджер + Быстрые игры)</b>
            <span>
              Считает путь живых рублей от пополнения с промокодом +{cohortPromoPct}% до закупа выводимых скинов трейд-ботом со скидкой 22% и отсечения фрилоадеров Щитом 3x
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              Средний чек ₽:
              <input
                type="number"
                min={200}
                max={50000}
                step={100}
                value={cohortAvgDep}
                onChange={(e) => setCohortAvgDep(Math.max(200, Number(e.target.value) || 2500))}
                style={{ width: 84, padding: '4px 8px', borderRadius: 8 }}
              />
            </label>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              Промо %:
              <input
                type="number"
                min={0}
                max={40}
                step={5}
                value={cohortPromoPct}
                onChange={(e) => setCohortPromoPct(Math.max(0, Math.min(40, Number(e.target.value) || 0)))}
                style={{ width: 62, padding: '4px 8px', borderRadius: 8 }}
              />
            </label>
            <button type="button" className="btn btnSm btnPrimary" onClick={() => void runCohortSim()} disabled={cohortBusy}>
              <TrendingUp size={14} />
              {cohortBusy ? 'Расчёт когорты…' : 'Симуляция 100 игроков'}
            </button>
          </div>
        </div>

        {cohortReport && (
          <div className="treasuryMcBody">
            <div className="treasurySimMetrics">
              <div className="treasuryMetric">
                <span>Внесено живыми деньгами ({cohortReport.cohort.players} игр.)</span>
                <b>{money(cohortReport.cohort.grossDepositsRub)} ₽</b>
                <small>промо-бонус на счёте: +{money(cohortReport.cohort.promoBonusIssuedRub)} капель</small>
              </div>
              <div className="treasuryMetric">
                <span>Маржа всех игровых режимов</span>
                <b>
                  +{money(cohortReport.cohort.modes.reduce((s, m) => s + m.ownerGainRub, 0) + cohortReport.cohort.sellbackRetainedRub)}
                </b>
                <small>
                  оборот ставок: {money(cohortReport.cohort.totalTurnoverRub)} (×{cohortReport.cohort.wagerVelocity})
                </small>
              </div>
              <div className="treasuryMetric">
                <span>Закуп скинов ботом + Щит 3x</span>
                <b>−{money(cohortReport.cohort.wholesaleBotPaidRub)} ₽</b>
                <small>задержано Щитом: {money(cohortReport.cohort.shieldHeldRub)} ₽ · опт +{money(cohortReport.cohort.wholesaleArbitrageSavedRub)} ₽</small>
              </div>
              <div className="treasuryMetric isProfit">
                <span>Чистая прибыль владельца на расчётный счёт</span>
                <b>
                  +{money(cohortReport.cohort.netOwnerCashProfitRub)} ₽ ({cohortReport.cohort.netOwnerRoiPct}%)
                </b>
                <small>после эквайринга (−{money(cohortReport.cohort.paymentGatewayFeeRub)} ₽) и закупа скинов</small>
              </div>
            </div>
            <div className="treasuryWholesaleStrip">
              {cohortReport.cohort.modes.map((m) => (
                <span key={m.mode} className="wholesaleSampleChip">
                  <b>{m.mode}</b>: оборот {money(m.turnoverRub)} · edge {m.houseEdgePct}% →{' '}
                  <em>+{money(m.ownerGainRub)}</em>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
