import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert, Sparkles, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useApp } from '../state.tsx';

interface CaseHealthRow {
  id: string;
  name: string;
  price: number;
  ev: number;
  basePrice: number;
  override: number | null;
  rtp: number;
  rtpPercent: number;
  marginPercent: number;
  deltaPp: number;
  status: 'ok' | 'low' | 'high' | 'invalid';
  label: string;
  items: number;
  topPrice: number;
  source: 'manual' | 'target' | 'catalog';
}

interface CaseHealthPayload {
  targetRtp: number;
  tolerancePp: number;
  mode: 'catalog' | 'target-rtp';
  priceSource: { kind: string; updatedAt: string | null; source: string };
  overrides: number;
  summary: {
    total: number;
    ok: number;
    high: number;
    low: number;
    invalid: number;
    averageRtp: number;
    averageMargin: number;
    targetRtp: number;
  };
  cases: CaseHealthRow[];
}

const STATUS_LABEL: Record<CaseHealthRow['status'], string> = {
  ok: 'в норме',
  low: 'ниже цели',
  high: 'выше цели',
  invalid: 'нет данных',
};

const SOURCE_LABEL: Record<CaseHealthRow['source'], string> = {
  manual: 'ручная',
  target: 'от RTP',
  catalog: 'каталог',
};

export function AdminCases({ token }: { token: string }) {
  const { toast } = useApp();
  const [data, setData] = useState<CaseHealthPayload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const payload = await api.get<CaseHealthPayload>('/api/admin/cases/health', {
        'x-admin-token': token,
      });
      setData(payload);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'RTP-контроль не загрузился', 'error');
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const fit = async (row: CaseHealthRow) => {
    setBusy(row.id);
    try {
      await api.post(`/api/admin/cases/${encodeURIComponent(row.id)}/fit-price`, {}, { 'x-admin-token': token });
      await load();
      toast(`${row.name}: цена приведена к цели`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Цена не изменилась', 'error');
    } finally {
      setBusy(null);
    }
  };

  const reset = async () => {
    if (!window.confirm('Снять все ручные цены кейсов? В режиме «каталог» цены вернутся к базовым и RTP может уйти от цели.')) {
      return;
    }
    setBusy('reset');
    try {
      await api.post<{ removed: number }>('/api/admin/cases/reset-prices', {}, { 'x-admin-token': token });
      await load();
      toast('Ручные цены сняты, RTP пересчитан', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось снять цены', 'error');
    } finally {
      setBusy(null);
    }
  };

  const rows = data ? (showAll ? data.cases : data.cases.filter((row) => row.status !== 'ok' || row.override)) : [];
  const attention = data ? data.summary.high + data.summary.low + data.summary.invalid : 0;

  return (
    <section className="panel adminCases" id="admin-cases" aria-label="RTP-контроль кейсов">
      <div className="historyHead">
        <div>
          <h2>Кейсы и RTP</h2>
          <span className="historyHint">
            фактический возврат при текущей цене · цель {data?.targetRtp ?? '…'}% · допуск ±
            {data?.tolerancePp ?? 2} п.п.
          </span>
        </div>
        <div className="adminHeadActions">
          <button className="btn btnSm" onClick={() => void load()} disabled={busy !== null}>
            <RefreshCw size={14} /> Пересчитать
          </button>
          <button
            className="btn btnSm"
            onClick={() => void reset()}
            disabled={busy !== null || !data?.overrides}
            title={data?.overrides ? 'Снять все ручные цены' : 'Ручных цен нет'}
          >
            Снять ручные
          </button>
        </div>
      </div>

      {!data ? (
        <p className="adminHint">Считаем RTP по каталогу…</p>
      ) : (
        <>
          <div className="statTiles">
            <div className="statTile">
              <span>Всего кейсов</span>
              <b>{data.summary.total}</b>
            </div>
            <div className="statTile">
              <span>В норме</span>
              <b className={data.summary.ok === data.summary.total ? 'moneyPlus' : undefined}>{data.summary.ok}</b>
            </div>
            <div className="statTile">
              <span>Требуют внимания</span>
              <b className={attention > 0 ? 'moneyMinus' : undefined}>{attention}</b>
            </div>
            <div className="statTile">
              <span>Средний RTP</span>
              <b>{data.summary.averageRtp}%</b>
            </div>
            <div className="statTile">
              <span>Средняя маржа</span>
              <b>{data.summary.averageMargin}%</b>
            </div>
            <div className="statTile">
              <span>Ручных цен</span>
              <b>{data.overrides}</b>
            </div>
          </div>

          <div className={`adminCaseMode ${data.mode === 'target-rtp' ? 'isAuto' : 'isManual'}`}>
            {data.mode === 'target-rtp' ? <CheckCircle2 size={15} /> : <ShieldAlert size={15} />}
            <span>
              {data.mode === 'target-rtp'
                ? 'Режим «целевой RTP»: цена пересчитывается от EV на каждый запрос. Ручная цена имеет приоритет.'
                : 'Режим «каталог»: цены фиксированные, RTP может уйти от цели. Подгоняйте кейсы вручную.'}
            </span>
          </div>

          {data.priceSource.kind !== 'steam' && (
            <p className="adminHint adminCaseWarn">
              <TriangleAlert size={14} aria-hidden="true" /> Цены оценочные: снимка Steam Market нет. RTP считается
              по формуле редкости — после `sync-prices` пересчитайте ещё раз.
            </p>
          )}

          {rows.length === 0 ? (
            <div className="adminCaseEmpty">
              <CheckCircle2 size={20} />
              <div>
                <b>Все кейсы в допуске</b>
                <span>Ручных цен и отклонений нет. Полный список — по кнопке ниже.</span>
              </div>
            </div>
          ) : (
            <div className="adminCaseTable" role="table" aria-label="RTP кейсов">
              <div className="adminCaseRow adminCaseHead" role="row">
                <span>кейс</span>
                <span>EV</span>
                <span>цена</span>
                <span>RTP</span>
                <span>маржа</span>
                <span>источник</span>
                <span />
              </div>
              {rows.map((row) => (
                <div className={`adminCaseRow caseHealth-${row.status}`} role="row" key={row.id}>
                  <span className="adminCaseName">
                    <b>{row.name}</b>
                    <small>
                      {row.items} предметов · топ {money(row.topPrice)}
                      {row.override ? ` · ручная ${money(row.override)}` : ''}
                    </small>
                  </span>
                  <span>{money(row.ev)}</span>
                  <span>{money(row.price)}</span>
                  <span className={`caseRtpPill caseHealth-${row.status}`}>
                    {row.rtpPercent}%
                    <small>{STATUS_LABEL[row.status]}</small>
                  </span>
                  <span>{row.marginPercent}%</span>
                  <span className="adminCaseSource">{SOURCE_LABEL[row.source]}</span>
                  <span>
                    <button
                      className="btn btnSm"
                      onClick={() => void fit(row)}
                      disabled={busy !== null || row.status === 'invalid'}
                    >
                      <Sparkles size={13} /> К цели
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <button className="adminCaseToggle" onClick={() => setShowAll((value) => !value)}>
            {showAll ? 'Скрыть кейсы в норме' : `Показать все ${data.summary.total} кейсов`}
          </button>
        </>
      )}
    </section>
  );
}
