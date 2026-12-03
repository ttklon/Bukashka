import { useCallback, useEffect, useState } from 'react';
import { Dices, ShieldCheck, Sliders, TrendingUp, Zap } from 'lucide-react';
import { api } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { resetEconomyCache } from '../lib/economy.ts';
import { simulateOwnerCashflow, type YieldPresetId } from '../../shared/treasury-engine.ts';
import type { MonteCarloAuditResult, WholesaleSkinQuote } from '../../shared/wholesale-pricer.ts';
import type { CohortSimulationResult } from '../../shared/ticket-ranges.ts';
import type { GlobalSolvencyReport } from '../../shared/house-pool.ts';
import type { MarketOrderbookEntry, SkinProcurementRoute } from '../../shared/cs2-venue-router.ts';
import type { InfluencerRoiResult } from '../../shared/contract-solver.ts';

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
  lmsrTelemetry?: {
    generatedAt: string;
    targetRtpPct: number;
    effectiveLiveRtpPct: number;
    realDepositsRub: number;
    lockedOwnerReserve20PctRub: number;
    availablePrizePoolRub: number;
    wholesaleArbitrageSavedRub: number;
    maxAllowedDrawdownRub: number;
    calibratedLiquidityDepthB: number;
    provableWorstCaseDrawdownRub: number;
    guaranteedOwnerNetFloorRub: number;
    solvencyMarginPct: number;
    accountingSynced: boolean;
    modes: {
      mode: 'cases' | 'battles' | 'games' | 'upgrade' | 'contract';
      label: string;
      targetRtpPct: number;
      realizedRtpPct: number | null;
      stakeRub: number;
      payoutRub: number;
      ownerNetRub: number;
      status: 'locked_profit' | 'within_target' | 'trim_engaged' | 'idle';
    }[];
    headline: string;
  };
  autoWithdraw?: {
    config: {
      enabled: boolean;
      maxAutoPriceRub: number;
      maxRiskScore: number;
      minWholesaleDiscountPct: number;
      maxPlayerCashoutRatio: number;
    };
    pendingCount: number;
    sentCount: number;
    holdCount: number;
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
  const [orderbook, setOrderbook] = useState<{
    providersCount: number;
    avgSavedPct: number;
    entries: MarketOrderbookEntry[];
  } | null>(null);
  const [orderbookOpen, setOrderbookOpen] = useState(false);
  const [infDepositors, setInfDepositors] = useState(80);
  const [infAvgDep, setInfAvgDep] = useState(1500);
  const [infCpaFee, setInfCpaFee] = useState(25000);
  const [infPromoPct, setInfPromoPct] = useState(15);
  const [infRevSharePct, setInfRevSharePct] = useState(10);
  const [infReport, setInfReport] = useState<InfluencerRoiResult | null>(null);
  const [infBusy, setInfBusy] = useState(false);

  const toggleOrderbook = async () => {
    if (orderbookOpen) {
      setOrderbookOpen(false);
      return;
    }
    setOrderbookOpen(true);
    if (!orderbook) {
      try {
        const res = await api.get<{ providersCount: number; avgSavedPct: number; entries: MarketOrderbookEntry[] }>(
          '/api/admin/orderbook-scanner',
          headers,
        );
        setOrderbook(res);
      } catch {
        /* ignore */
      }
    }
  };

  const runInfluencerSim = async () => {
    setInfBusy(true);
    try {
      const res = await api.post<{ roi: InfluencerRoiResult }>(
        '/api/admin/influencer-roi',
        {
          expectedDepositors: infDepositors,
          avgFirstDepositRub: infAvgDep,
          cpaFixedFeeRub: infCpaFee,
          promoBonusPct: infPromoPct,
          revSharePct: infRevSharePct,
        },
        headers,
      );
      setInfReport(res.roi);
    } finally {
      setInfBusy(false);
    }
  };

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
            <b>Автопилот маржи + Замок 80% активны</b>
            <span>
              В кассе: +{money(data.pool.netCashPoolRub)} ₽ · На паузе: {data.pool.shieldHeldCount}
              {data.autoRtp ? ` · Эфф. RTP ${(data.autoRtp.effectiveRtp * 100).toFixed(1)}%` : ''}
            </span>
          </div>
        </div>
      </div>

      <div className="ownerVaultGrid" style={{ marginBottom: 14 }} aria-label="Прямая рублёвая касса сайта">
        <div className="ownerVaultCard">
          <span>Пришло живых депозитов (Cash IN)</span>
          <strong>{money(data.pool.realDepositsRub)} ₽</strong>
          <small>Все подтверждённые пополнения реальных игроков</small>
        </div>
        <div className="ownerVaultCard">
          <span>Оптовый закуп выданных скинов (Cash OUT)</span>
          <strong>−{money(data.pool.estimatedWholesaleCostRub)} ₽</strong>
          <small>
            витрина {money(data.pool.completedWithdrawCatalogRub)} ₽ · экономия P2P +
            {money(Math.max(0, data.pool.completedWithdrawCatalogRub - data.pool.estimatedWholesaleCostRub))} ₽
          </small>
        </div>
        <div className="ownerVaultCard isVault">
          <span>Неприкосновенный резерв владельца (20%)</span>
          <strong>+{money(data.solvency?.ownerProtectedReserveRub ?? Math.round(data.pool.realDepositsRub * 0.2))} ₽</strong>
          <small>Заблокировано замком кассы и никогда не уходит в выводы</small>
        </div>
        <div className="ownerVaultCard isNet">
          <span>Чистая рублёвая касса владельца сейчас</span>
          <strong className="moneyPlus">+{money(data.pool.netCashPoolRub)} ₽</strong>
          <small>Живой остаток реальных рублей за вычетом всех выданных скинов</small>
        </div>
      </div>

      {data.lmsrTelemetry && (
        <div className="ownerVaultPanel" aria-label="LMSR-контроллер ограниченного убытка пула и Live RTP">
          <div className="ownerVaultHeader">
            <div>
              <b>
                <Dices size={15} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                LMSR-контроллер пула · Live RTP по 5 режимам
              </b>
              <span>{data.lmsrTelemetry.headline}</span>
            </div>
            <span
              className={`treasuryShieldPill ${data.lmsrTelemetry.accountingSynced ? 'isSynced' : 'isDrift'}`}
              style={{ padding: '6px 12px' }}
            >
              {data.lmsrTelemetry.accountingSynced ? '✓ Касса и леджер сверены' : '⚠ Расхождение кассы и леджера'}
            </span>
          </div>
          <div className="ownerVaultGrid" style={{ marginBottom: 12 }}>
            <div className="ownerVaultCard">
              <span>Гарантированный пол прибыли</span>
              <strong className="moneyPlus">+{money(data.lmsrTelemetry.guaranteedOwnerNetFloorRub)} ₽</strong>
              <small>
                Сейф 20% ({money(data.lmsrTelemetry.lockedOwnerReserve20PctRub)} ₽) + P2P-арбитраж (
                {money(data.lmsrTelemetry.wholesaleArbitrageSavedRub)} ₽)
              </small>
            </div>
            <div className="ownerVaultCard">
              <span>LMSR-потолок дисперсии пула</span>
              <strong>≤ {money(data.lmsrTelemetry.provableWorstCaseDrawdownRub)} ₽</strong>
              <small>
                Глубина b = {data.lmsrTelemetry.calibratedLiquidityDepthB} · бюджет просадки{' '}
                {money(data.lmsrTelemetry.maxAllowedDrawdownRub)} ₽
              </small>
            </div>
            <div className="ownerVaultCard isNet">
              <span>Запас платёжеспособности</span>
              <strong>{data.lmsrTelemetry.solvencyMarginPct}%</strong>
              <small>
                Live RTP {data.lmsrTelemetry.effectiveLiveRtpPct}% · цель {data.lmsrTelemetry.targetRtpPct}% · пул{' '}
                {money(data.lmsrTelemetry.availablePrizePoolRub)} ₽
              </small>
            </div>
          </div>
          <div className="modeRtpTable" style={{ overflowX: 'auto' }}>
            <table className="ledgerTable" style={{ width: '100%', fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Режим</th>
                  <th>Оборот</th>
                  <th>Выплаты</th>
                  <th>Маржа</th>
                  <th>Live RTP</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {data.lmsrTelemetry.modes.map((m) => (
                  <tr key={m.mode}>
                    <td>{m.label}</td>
                    <td>{money(m.stakeRub)} ₽</td>
                    <td>{money(m.payoutRub)} ₽</td>
                    <td className={m.ownerNetRub >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                      {m.ownerNetRub >= 0 ? '+' : '−'}
                      {money(Math.abs(m.ownerNetRub))} ₽
                    </td>
                    <td>
                      {m.realizedRtpPct !== null ? `${m.realizedRtpPct}%` : '—'}{' '}
                      <span style={{ color: 'var(--muted)' }}>(цель {m.targetRtpPct}%)</span>
                    </td>
                    <td>
                      <span
                        className={`rtpStatus rtpStatus--${m.status}`}
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color:
                            m.status === 'locked_profit'
                              ? '#3ee07e'
                              : m.status === 'within_target'
                                ? '#ffd166'
                                : m.status === 'trim_engaged'
                                  ? '#ff6b6b'
                                  : 'var(--muted)',
                        }}
                      >
                        {m.status === 'locked_profit'
                          ? 'маржа зафиксирована'
                          : m.status === 'within_target'
                            ? 'в цели'
                            : m.status === 'trim_engaged'
                              ? 'подрезка RTP'
                              : 'ожидание оборота'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data.autoWithdraw && (
        <AutoWithdrawPanel headers={headers} config={data.autoWithdraw} />
      )}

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
                <small>промо-бонус на счёте: +{money(cohortReport.cohort.promoBonusIssuedRub)} ₽</small>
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

      <div className="treasuryMonteCarlo" style={{ marginTop: 14 }}>
        <div className="treasuryMcBar">
          <div>
            <b>Сканер стакана 22 P2P-маркетов CS2 (Buff163 · LIS-Skins · CSFloat · Market.CSGO · White.Market)</b>
            <span>
              Показывает, где трейд-бот закупает скины для выдачи дешевле витрины на 24–28% без 7-дневного трейд-блока
            </span>
          </div>
          <button type="button" className="btn btnSm" onClick={() => void toggleOrderbook()}>
            {orderbookOpen ? 'Скрыть стакан P2P' : 'Открыть стакан 22 площадок'}
          </button>
        </div>
        {orderbookOpen && orderbook && (
          <div className="treasuryMcBody">
            <div className="treasuryWholesaleStrip">
              {orderbook.entries.slice(0, 8).map((row) => (
                <span key={row.skinId} className="wholesaleSampleChip">
                  <b>{row.marketHashName}</b>: витрина {money(row.catalogPriceRub)} ₽ → закуп{' '}
                  <em>{money(row.cheapestOfferRub)} ₽</em> ({row.bestVenueLabel}, {row.tradeLockStatus}, ликв.{' '}
                  {row.liquidityScore}%) · <b>+{money(row.ownerNetSavedRub)} ₽</b> (+{row.ownerNetSavedPct}%)
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="treasuryMonteCarlo" style={{ marginTop: 14 }}>
        <div className="treasuryMcBar">
          <div>
            <b>Калькулятор окупаемости рекламы у блогеров и стримеров (CPA + RevShare + Промокод)</b>
            <span>
              Проверяет до оплаты интеграции, сколько чистых рублей принесёт выпуск промокода при текущем RTP{' '}
              {Math.round(data.economy.targetRtp * 100)}%
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Депозиторов:
              <input
                type="number"
                min={5}
                max={10000}
                value={infDepositors}
                onChange={(e) => setInfDepositors(Math.max(5, Number(e.target.value) || 80))}
                style={{ width: 68, padding: '4px 6px', borderRadius: 8 }}
              />
            </label>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Чек ₽:
              <input
                type="number"
                min={200}
                max={50000}
                step={100}
                value={infAvgDep}
                onChange={(e) => setInfAvgDep(Math.max(200, Number(e.target.value) || 1500))}
                style={{ width: 76, padding: '4px 6px', borderRadius: 8 }}
              />
            </label>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Фикс CPA ₽:
              <input
                type="number"
                min={0}
                max={1000000}
                step={5000}
                value={infCpaFee}
                onChange={(e) => setInfCpaFee(Math.max(0, Number(e.target.value) || 0))}
                style={{ width: 84, padding: '4px 6px', borderRadius: 8 }}
              />
            </label>
            <button type="button" className="btn btnSm btnGreen" onClick={() => void runInfluencerSim()} disabled={infBusy}>
              {infBusy ? 'Считаем…' : 'Рассчитать ROI блогера'}
            </button>
          </div>
        </div>
        {infReport && (
          <div className="treasuryMcBody">
            <div className="treasurySimMetrics">
              <div className="treasuryMetric">
                <span>Касса с трафика блогера</span>
                <b>{money(infReport.grossDepositsRub)} ₽</b>
                <small>точка безубыточности: от {infReport.breakevenDepositors} деп.</small>
              </div>
              <div className="treasuryMetric">
                <span>Закуп скинов (опт −24%)</span>
                <b>−{money(infReport.expectedSkinsWithdrawnWholesaleRub)} ₽</b>
                <small>промо-буст на счёте: +{money(infReport.promoBonusVirtualRub)} ₽</small>
              </div>
              <div className="treasuryMetric">
                <span>Гонорар CPA + RevShare {infRevSharePct}%</span>
                <b>−{money(infReport.cpaFixedFeeRub + infReport.revSharePayoutRub)} ₽</b>
                <small>эквайринг −{money(infReport.acquiringFeeRub)} ₽</small>
              </div>
              <div className="treasuryMetric isProfit">
                <span>Чистая прибыль владельца с интеграции</span>
                <b className={infReport.netOwnerProfitRub >= 0 ? 'moneyPlus' : 'moneyMinus'}>
                  {infReport.netOwnerProfitRub >= 0 ? '+' : ''}
                  {money(infReport.netOwnerProfitRub)} ₽ (ROI {infReport.roiPct}%)
                </b>
                <small>
                  {infReport.verdict === 'profitable'
                    ? 'Выгодная интеграция — смело запускать'
                    : infReport.verdict === 'marginal'
                      ? 'На грани — снизьте фикс CPA'
                      : 'Убыточный фикс — переведите на RevShare'}
                </small>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function AutoWithdrawPanel({
  headers,
  config,
}: {
  headers: Record<string, string>;
  config: NonNullable<TreasuryPayload['autoWithdraw']>;
}) {
  const [cfg, setCfg] = useState(config.config);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const res = await api.post<{ ok: boolean; config: typeof cfg }>(
        '/api/admin/auto-withdraw',
        cfg,
        headers,
      );
      if (res.ok && res.config) {
        setCfg(res.config);
        setSavedAt(new Date().toLocaleTimeString('ru-RU'));
      }
    } catch {
      /* ignore */
    } finally {
      setSaving(false);
    }
  }, [cfg, headers]);

  return (
    <div className="ownerVaultPanel" aria-label="Авто-диспетчер P2P-выводов">
      <div className="ownerVaultHeader">
        <div>
          <b>
            <Zap size={15} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Авто-диспетчер P2P-выводов · 6 контуров защиты
          </b>
          <span>
            Низкорисковые выводы уходят в авто-отправку за секунды · в очереди {config.pendingCount} ·
            отправлено {config.sentCount} · на паузе {config.holdCount}
          </span>
        </div>
        <button
          type="button"
          className={`btn btnSm ${cfg.enabled ? 'btnGreen' : ''}`}
          onClick={() => setCfg((c) => ({ ...c, enabled: !c.enabled }))}
        >
          {cfg.enabled ? 'Авто-выдача вкл' : 'Авто-выдача выкл'}
        </button>
      </div>
      <div className="ownerVaultGrid" style={{ marginBottom: 10 }}>
        <label className="ownerVaultCard" style={{ cursor: 'pointer' }}>
          <span>Лимит чека для автомата</span>
          <strong>{money(cfg.maxAutoPriceRub)} ₽</strong>
          <input
            type="range"
            min={100}
            max={15000}
            step={100}
            value={cfg.maxAutoPriceRub}
            onChange={(e) => setCfg((c) => ({ ...c, maxAutoPriceRub: Number(e.target.value) }))}
            style={{ width: '100%' }}
          />
        </label>
        <label className="ownerVaultCard" style={{ cursor: 'pointer' }}>
          <span>Порог антифрод-риска</span>
          <strong>≤ {cfg.maxRiskScore}</strong>
          <input
            type="range"
            min={5}
            max={60}
            step={1}
            value={cfg.maxRiskScore}
            onChange={(e) => setCfg((c) => ({ ...c, maxRiskScore: Number(e.target.value) }))}
            style={{ width: '100%' }}
          />
        </label>
        <label className="ownerVaultCard" style={{ cursor: 'pointer' }}>
          <span>Мин. дисконт P2P-закупа</span>
          <strong>≥ {cfg.minWholesaleDiscountPct}%</strong>
          <input
            type="range"
            min={5}
            max={35}
            step={1}
            value={cfg.minWholesaleDiscountPct}
            onChange={(e) => setCfg((c) => ({ ...c, minWholesaleDiscountPct: Number(e.target.value) }))}
            style={{ width: '100%' }}
          />
        </label>
        <label className="ownerVaultCard" style={{ cursor: 'pointer' }}>
          <span>Макс. коэффициент выплат</span>
          <strong>×{cfg.maxPlayerCashoutRatio.toFixed(1)}</strong>
          <input
            type="range"
            min={0.8}
            max={5}
            step={0.1}
            value={cfg.maxPlayerCashoutRatio}
            onChange={(e) => setCfg((c) => ({ ...c, maxPlayerCashoutRatio: Number(e.target.value) }))}
            style={{ width: '100%' }}
          />
        </label>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button type="button" className="btn btnGreen btnSm" onClick={save} disabled={saving}>
          <Sliders size={13} aria-hidden="true" /> {saving ? 'Сохранение…' : 'Сохранить конфиг'}
        </button>
        {savedAt && <span style={{ fontSize: 12, color: 'var(--muted)' }}>сохранено в {savedAt}</span>}
      </div>
    </div>
  );
}
