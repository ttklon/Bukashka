import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Wallet } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useApp } from '../state.tsx';

interface Funnel {
  users: number;
  usersWithInventory: number;
  belowUsers: number;
  eligibleUsers: number;
  belowItems: number;
  eligibleItems: number;
  stuckGross: number;
  stuckSaleValue: number;
  buckets: { label: string; items: number; gross: number }[];
  withdrawUsers: number;
  requestTotal: number;
  requests: Record<string, number>;
  bundleRequests: number;
  bundleItems: number;
  bundleValue: number;
  conversion: number;
  last30: { requests: number; done: number; failed: number; saleCount: number; saleValue: number; bundleRequests: number };
  eta?: {
    sample: number;
    medianHours: number | null;
    p90Hours: number | null;
    maxHours: number | null;
    effectiveHours: number;
    configuredHours: number;
    source: 'rule' | 'observed';
    breaches: number;
    breachRate: number;
    lastAt: string | null;
  };
  minValue: number;
  sellbackRate: number;
  rules: { minValue: number; maxActive: number };
  alert: { level: 'amber' | 'red'; title: string; detail: string; belowShare: number } | null;
}

export function AdminWithdrawFunnel({ token }: { token: string }) {
  const { toast } = useApp();
  const [data, setData] = useState<Funnel | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    try {
      setData(await api.get<Funnel>('/api/admin/withdrawals/funnel', { 'x-admin-token': token }));
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Воронка вывода недоступна', 'error');
    } finally {
      setBusy(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxBucket = data ? Math.max(1, ...data.buckets.map((bucket) => bucket.items)) : 1;

  return (
    <div className="withdrawFunnel" aria-label="Воронка вывода">
      <div className="withdrawFunnelHead">
        <div>
          <h3>
            <Wallet size={14} /> Воронка вывода
          </h3>
          <span>
            минимум {money(data?.minValue ?? 100)} · продажа {Math.round((data?.sellbackRate ?? 0.9) * 100)} % ·
            агрегаты без имён
          </span>
        </div>
        <button className="btn btnSm" onClick={() => void load()} disabled={busy}>
          <RefreshCw size={13} /> Обновить
        </button>
      </div>
      {data?.alert && (
        <div className={`withdrawFunnelAlert is-${data.alert.level}`}>
          <b>{data.alert.title}</b>
          <span>{data.alert.detail}</span>
        </div>
      )}
      {!data ? (
        <p className="adminHint">Считаем предметы и заявки…</p>
      ) : (
        <>
          {data.eta && (
            <div className={`withdrawEtaStat is-${data.eta.source}`}>
              <div>
                <span>{data.eta.source === 'observed' ? 'срок по факту' : 'срок по правилу'}</span>
                <b>
                  {data.eta.effectiveHours > 0 ? `${data.eta.effectiveHours} ч` : 'не обещаем'}
                </b>
              </div>
              <p>
                {data.eta.source === 'observed'
                  ? `Медиана ${data.eta.medianHours ?? '—'} ч по ${data.eta.sample} выдачам · p90 ${data.eta.p90Hours ?? '—'} ч · медленнее правила ${data.eta.breaches} (${data.eta.breachRate}%)`
                  : `Правило ${data.eta.configuredHours} ч · завершённых выдач ${data.eta.sample} · для перехода на факт нужно 10`}
              </p>
            </div>
          )}
          <div className="withdrawFunnelCards">
            <div>
              <span>застряло ниже минимума</span>
              <b>{money(data.stuckGross)}</b>
              <em>продажа даст +{money(data.stuckSaleValue)} капель</em>
            </div>
            <div>
              <span>игроки с дешёвыми дропами</span>
              <b>{data.belowUsers}</b>
              <em>
                {data.belowItems} из {data.belowItems + data.eligibleItems} предметов
              </em>
            </div>
            <div>
              <span>дошли до заявки</span>
              <b>{data.conversion}%</b>
              <em>
                {data.withdrawUsers} из {data.usersWithInventory} с инвентарём
              </em>
            </div>
            <div>
              <span>продажи за 30 дней</span>
              <b>{money(data.last30.saleValue)}</b>
              <em>
                {data.last30.saleCount} шт. · заявок {data.last30.requests}
              </em>
            </div>
            <div>
              <span>наборы на вывод</span>
              <b>{data.bundleRequests}</b>
              <em>
                {data.bundleItems} предметов · {money(data.bundleValue)} · за 30 дней {data.last30.bundleRequests}
              </em>
            </div>
          </div>
          <div className="withdrawFunnelBuckets">
            {data.buckets.map((bucket) => (
              <div className="withdrawFunnelBucket" key={bucket.label}>
                <span>{bucket.label}</span>
                <div className="withdrawFunnelBar">
                  <i style={{ width: `${Math.max(2, Math.round((bucket.items / maxBucket) * 100))}%` }} />
                </div>
                <b>{bucket.items}</b>
                <em>{money(bucket.gross)}</em>
              </div>
            ))}
          </div>
          <p className="adminHint">
            Заявок всего {data.requestTotal}: ждут {data.requests.pending ?? 0} · на проверке {data.requests.hold ?? 0} ·
            отправлено {data.requests.sent ?? 0} · выдано {data.requests.done ?? 0} · отказов {data.requests.failed ?? 0}.
            Наборы снимают порог без бонусов: игрок складывает дешёвые дропы в одну заявку, оценка предметов не меняется.
            Если доля «ниже минимума» растёт, а продажи и наборы не растут — чинить текст, а не снижать минимум.
            Срок в карточке игрока берётся из медианы только после 10 выдач: на трёх заявках это случайность.
          </p>
        </>
      )}
    </div>
  );
}
