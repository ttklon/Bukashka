import { useCallback, useEffect, useState } from 'react';
import { FlaskConical, RefreshCw, ShieldCheck, ShieldX, Signal } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useApp } from '../state.tsx';

interface Group {
  variant: string;
  name: string;
  exposed: number;
  converted: number;
  conversion: number;
  averageFirstDeposit: number;
  bonusCost: number;
  tickets: number;
  ticketRate: number;
  blocked: number;
  blockedRate: number;
}

interface Report {
  experiment: { id: string; name: string; hypothesis: string; metric: string; guardrails: string };
  groups: Group[];
  totalExposed: number;
  converted: number;
  upliftPp: number;
  decision: 'insufficient' | 'ship' | 'iterate' | 'stop';
  decisionLabel: string;
  reason: string;
  exposureWindowDays: number;
  minPerGroup: number;
  sampleReady: boolean;
  remaining: number;
  assignmentsStable: boolean;
  history?: DecisionRecord[];
  latestDecision?: DecisionRecord | null;
}

interface DecisionRecord {
  id: string;
  at: string;
  actor: string;
  decision: 'insufficient' | 'ship' | 'iterate' | 'stop';
  label: string;
  note: string;
  totalExposed: number;
  perGroup: number[];
}

const DECISION_ICON = {
  insufficient: Signal,
  ship: ShieldCheck,
  iterate: Signal,
  stop: ShieldX,
};

export function AdminExperiments({ token }: { token: string }) {
  const { toast } = useApp();
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setReport(await api.get<Report>('/api/admin/experiments/ftd', { 'x-admin-token': token }));
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Отчёт эксперимента недоступен', 'error');
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    setBusy(true);
    await load();
    setBusy(false);
  };

  const recordDecision = async () => {
    if (!report) return;
    const note = window.prompt(
      `Зафиксировать решение «${report.decisionLabel}» в аудите? Комментарий (необязательно):`,
      report.reason,
    );
    if (note === null) return;
    setDeciding(true);
    try {
      await api.post(
        '/api/admin/experiments/ftd/decision',
        { decision: report.decision, note },
        { 'x-admin-token': token },
      );
      await load();
      toast(`Решение «${report.decisionLabel}» записано в аудит`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Решение не записалось', 'error');
    } finally {
      setDeciding(false);
    }
  };

  const Icon = report ? DECISION_ICON[report.decision] : FlaskConical;

  return (
    <section className="panel adminExperiments" aria-label="A/B первого пополнения">
      <div className="historyHead">
        <div>
          <h2>A/B первого пополнения</h2>
          <span className="historyHint">
            вариант закрепляется по id · экспозиция — только открытие экрана пополнения · окно{' '}
            {report?.exposureWindowDays ?? 30} дней
          </span>
        </div>
        <div className="experimentHeadActions">
          {report && (
            <button className="btn btnSm" onClick={() => void recordDecision()} disabled={busy || deciding}>
              Зафиксировать решение
            </button>
          )}
          <button className="btn btnSm" onClick={() => void refresh()} disabled={busy}>
            <RefreshCw size={14} /> Обновить
          </button>
        </div>
      </div>

      {!report ? (
        <p className="adminHint">Считаем экспозиции и депозиты…</p>
      ) : (
        <>
          <div className={`experimentVerdict is-${report.decision}`}>
            <Icon size={18} />
            <div>
              <b>{report.decisionLabel}</b>
              <span>{report.reason}</span>
              {!report.sampleReady && (
                <span className="experimentProgress">
                  до решения: {report.remaining} показов · по {report.minPerGroup} на группу
                </span>
              )}
            </div>
            <em>Δ {report.upliftPp > 0 ? '+' : ''}{report.upliftPp} п.п.</em>
          </div>

          <div className="experimentGroups">
            {report.groups.map((group) => (
              <div className={`experimentCard ${group.variant === 'control' ? 'isControl' : 'isVariant'}`} key={group.variant}>
                <div className="experimentCardHead">
                  <b>{group.name}</b>
                  <span>{group.variant}</span>
                </div>
                <div className="experimentMetrics">
                  <div>
                    <span>показано</span>
                    <b>{group.exposed}</b>
                  </div>
                  <div>
                    <span>первый депозит</span>
                    <b>{group.converted}</b>
                  </div>
                  <div className="isKey">
                    <span>конверсия</span>
                    <b>{group.conversion}%</b>
                  </div>
                  <div>
                    <span>средний чек</span>
                    <b>{money(group.averageFirstDeposit)}</b>
                  </div>
                </div>
                <div className="experimentGuardrails">
                  <span>бонусы {money(group.bonusCost)}</span>
                  <span>тикеты {group.ticketRate}%</span>
                  <span>блокировки {group.blockedRate}%</span>
                </div>
              </div>
            ))}
          </div>

          <div className="experimentFoot">
            <p className="adminHint">
              {report.experiment.hypothesis} Метрика: {report.experiment.metric}. Гардрейлы:{' '}
              {report.experiment.guardrails}. Решение не принимается, пока в каждой группе меньше 100 показов;
              «раскатить» требует +1 п.п. и отсутствия роста тикетов/блокировок.
            </p>
            <span className={`experimentStable ${report.assignmentsStable ? 'isOk' : 'isBad'}`}>
              {report.assignmentsStable ? 'назначения стабильны' : 'назначения разошлись — проверить'}
            </span>
          </div>

          {(report.history?.length ?? 0) > 0 && (
            <div className="experimentHistory">
              <h3>История решений</h3>
              {report.history?.map((entry) => (
                <div className="experimentHistoryRow" key={entry.id}>
                  <b>{new Date(entry.at).toLocaleString('ru-RU')}</b>
                  <span>
                    {entry.label} · {entry.perGroup.join(' / ')} показов · {entry.actor}
                    {entry.note ? ` · ${entry.note}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
