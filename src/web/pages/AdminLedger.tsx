import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, ShieldAlert, TriangleAlert, Wrench } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { useApp } from '../state.tsx';

interface LedgerRun {
  at: string;
  ok: boolean;
  users: number;
  ledgerUsers: number;
  uncovered: number;
  mismatchCount: number;
  source: 'auto' | 'manual' | 'startup';
  durationMs: number;
}

interface TrendBucket {
  hour: string;
  runs: number;
  okRuns: number;
  badRuns: number;
  mismatches: number;
}

interface Trend {
  hours: number;
  buckets: TrendBucket[];
  runs: number;
  badRuns: number;
  matchRate: number;
  consecutiveBad: number;
  alert: { level: 'ok' | 'warn' | 'critical'; text: string } | null;
}

interface HistoryPayload {
  runs: LedgerRun[];
  trend?: Trend;
  summary: {
    total: number;
    stableSince: number;
    dirtyHours: number;
    openMismatches: number;
    newMismatches: number;
    averageMs: number;
    status: 'empty' | 'ok' | 'degraded' | 'critical';
    label: string;
    last: LedgerRun | null;
  };
}

interface ReconcilePayload extends Omit<HistoryPayload, 'runs'> {
  runs: LedgerRun[];
  mismatches: { name: string; userId: string; balance: number; ledger: number; diff: number }[];
}

const SOURCE_LABEL: Record<LedgerRun['source'], string> = {
  auto: 'авто',
  manual: 'руками',
  startup: 'старт',
};

function when(iso: string) {
  const date = new Date(iso);
  return date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function AdminLedger({ token }: { token: string }) {
  const { toast } = useApp();
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [mismatches, setMismatches] = useState<ReconcilePayload['mismatches']>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setData(await api.get<HistoryPayload>('/api/admin/ledger/history', { 'x-admin-token': token }));
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'История сверок недоступна', 'error');
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async () => {
    setBusy(true);
    try {
      const result = await api.get<ReconcilePayload>('/api/admin/ledger/reconcile', { 'x-admin-token': token });
      setData({ runs: result.runs, summary: result.summary, trend: result.trend });
      setMismatches(result.mismatches ?? []);
      toast(
        result.summary.status === 'ok'
          ? `Сходится: ${result.summary.last?.ledgerUsers ?? 0} профилей с леджером`
          : `Расхождений ${result.summary.openMismatches} — смотрите список`,
        result.summary.status === 'ok' ? 'ok' : 'error',
      );
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Сверка не запустилась', 'error');
    } finally {
      setBusy(false);
    }
  };

  const previewBackfill = async () => {
    setBusy(true);
    try {
      const result = await api.post<{ report?: string; created?: number; scanned?: number; zeroBalance?: number }>(
        '/api/admin/ledger/backfill?dryRun=1',
        {},
        { 'x-admin-token': token },
      );
      toast(`Предпросмотр: ${result.report ?? `создастся ${result.created ?? 0}`}`, 'info');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Предпросмотр не прошёл', 'error');
    } finally {
      setBusy(false);
    }
  };

  const backfill = async () => {
    if (!window.confirm('Записать вступительные остатки профилям без строк леджера? Повторный запуск безопасен.')) return;
    setBusy(true);
    try {
      const result = await api.post<{ created: number }>('/api/admin/ledger/backfill', {}, { 'x-admin-token': token });
      await load();
      toast(result.created > 0 ? `Добавлено остатков: ${result.created}` : 'Добавлять нечего', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Backfill не прошёл', 'error');
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    try {
      const response = await fetch('/api/admin/ledger/history.csv', { headers: { 'x-admin-token': token } });
      if (!response.ok) throw new Error('CSV недоступен');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'bubs-ledger-runs.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'CSV не скачался', 'error');
    }
  };

  const summary = data?.summary;
  const uncovered = summary?.last?.uncovered ?? 0;

  return (
    <section className="panel adminLedger" aria-label="Сверка леджера">
      <div className="historyHead">
        <div>
          <h2>Сверка леджера</h2>
          <span className="historyHint">
            append-only операции против баланса · авто каждые 15 минут · история {summary?.total ?? 0} запусков
          </span>
        </div>
        <div className="adminHeadActions">
          <button className="btn btnSm" onClick={() => void run()} disabled={busy}>
            <RefreshCw size={14} /> Сверить сейчас
          </button>
          {uncovered > 0 && (
            <>
              <button className="btn btnSm" onClick={() => void previewBackfill()} disabled={busy}>
                Предпросмотр
              </button>
              <button className="btn btnSm" onClick={() => void backfill()} disabled={busy}>
                <Wrench size={14} /> Вступительные остатки
              </button>
            </>
          )}
          <button className="btn btnSm" onClick={() => void download()} disabled={!summary?.total}>
            <Download size={14} /> CSV
          </button>
        </div>
      </div>

      {!summary ? (
        <p className="adminHint">Читаем историю…</p>
      ) : summary.status === 'empty' ? (
        <p className="adminHint">Автосверка запустится через минуту после старта сервера. Можно запустить вручную.</p>
      ) : (
        <>
          <div className={`ledgerVerdict is-${summary.status}`}>
            {summary.status === 'ok' ? <CheckCircle2 size={18} /> : <ShieldAlert size={18} />}
            <div>
              <b>{summary.label}</b>
              <span>
                {summary.last ? when(summary.last.at) : '—'} · профилей {summary.last?.users ?? 0} · с леджером{' '}
                {summary.last?.ledgerUsers ?? 0} · без строк {uncovered} · среднее {summary.averageMs} мс
              </span>
            </div>
            {summary.status !== 'ok' && summary.dirtyHours > 0 && (
              <em>расхождения уже {summary.dirtyHours} ч</em>
            )}
          </div>

          {data?.trend && (
            <div className="ledgerTrend">
              <div className={`ledgerTrendAlert is-${data.trend.alert?.level ?? 'ok'}`}>
                <span>{data.trend.alert?.text ?? 'тренд появится после сверок'}</span>
                <b>совпадение {data.trend.matchRate}%</b>
              </div>
              <div className="ledgerTrendBars" aria-label={`Расхождения за ${data.trend.hours} часов`}>
                {data.trend.buckets.map((bucket) => (
                  <span
                    className={bucket.badRuns ? 'isBad' : bucket.runs ? 'isOk' : ''}
                    key={bucket.hour}
                    title={`${new Date(bucket.hour).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit' })}: прогонов ${bucket.runs} · расхождений ${bucket.mismatches}`}
                  >
                    <i style={{ height: `${Math.max(8, Math.min(100, bucket.mismatches * 25 + bucket.runs * 8))}%` }} />
                  </span>
                ))}
              </div>
              <div className="ledgerTrendLegend">
                <span>24 часа назад</span>
                <span>сейчас</span>
              </div>
            </div>
          )}

          {mismatches.length > 0 && (
            <div className="ledgerMismatch">
              <div className="caseBuilderSubhead">
                <span>Кто не сходится</span>
                <b>{mismatches.length}</b>
              </div>
              {mismatches.map((row) => (
                <div className="ledgerMismatchRow" key={row.userId}>
                  <b>{row.name}</b>
                  <span>баланс {row.balance}</span>
                  <span>леджер {row.ledger}</span>
                  <em className={row.diff > 0 ? 'moneyPlus' : 'moneyMinus'}>
                    {row.diff > 0 ? '+' : ''}
                    {row.diff}
                  </em>
                </div>
              ))}
              <p className="adminHint">
                Положительная разница — баланс выше леджера. Не правьте баланс руками: сначала проверьте
                ledger_backfill и последние операции в карточке игрока.
              </p>
            </div>
          )}

          <div className="ledgerRuns" role="table" aria-label="История сверок">
            <div className="ledgerRunRow ledgerRunHead" role="row">
              <span>когда</span>
              <span>итог</span>
              <span>профили</span>
              <span>расхождения</span>
              <span>источник</span>
              <span>мс</span>
            </div>
            {(data?.runs ?? []).map((entry) => (
              <div className={`ledgerRunRow ${entry.ok ? 'isOk' : 'isBad'}`} role="row" key={`${entry.at}-${entry.source}`}>
                <span>{when(entry.at)}</span>
                <span>{entry.ok ? 'сходится' : entry.mismatchCount === 1 ? '1 расхождение' : `${entry.mismatchCount} расхождений`}</span>
                <span>
                  {entry.ledgerUsers}/{entry.users}
                </span>
                <span>{entry.uncovered > 0 ? `+${entry.uncovered} без строк` : '—'}</span>
                <span>{SOURCE_LABEL[entry.source]}</span>
                <span>{entry.durationMs}</span>
              </div>
            ))}
          </div>
          {summary.newMismatches > 0 && (
            <p className="adminHint adminCaseWarn">
              <TriangleAlert size={14} aria-hidden="true" /> С прошлой сверки расхождений стало больше на{' '}
              {summary.newMismatches}. Проверьте выплаты и ручные корректировки за этот интервал.
            </p>
          )}
        </>
      )}
    </section>
  );
}
