import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Sliders, TrendingUp, Zap } from 'lucide-react';
import { api } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { resetEconomyCache } from '../lib/economy.ts';
import { simulateOwnerCashflow, type YieldPresetId } from '../../shared/treasury-engine.ts';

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
    </section>
  );
}
