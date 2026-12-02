import { useCallback, useEffect, useState } from 'react';
import { Dices, ShieldCheck, Sliders, TrendingUp, Zap } from 'lucide-react';
import { api } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { resetEconomyCache } from '../lib/economy.ts';
import { simulateOwnerCashflow, type YieldPresetId } from '../../shared/treasury-engine.ts';
import type { MonteCarloAuditResult, WholesaleSkinQuote } from '../../shared/wholesale-pricer.ts';

interface TreasuryPayload {
  pool: {
    realDepositsRub: number;
    completedWithdrawCatalogRub: number;
    estimatedWholesaleCostRub: number;
    netCashPoolRub: number;
    shieldHeldCount: number;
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
    </section>
  );
}
