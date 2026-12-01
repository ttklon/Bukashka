import { useCallback, useEffect, useState } from 'react';
import { Download, Flame, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useApp } from '../state.tsx';

interface StreakReport {
  users: number;
  claimedUsers: number;
  claims: number;
  totalCost: number;
  last30Claims: number;
  last30Cost: number;
  shareOfGgr30: number;
  readyNow: number;
  inProgress: number;
  cohorts: { week: string; users: number; claims: number; cost: number }[];
  reward: number;
  days: number;
  ggr30: number;
  alert: { level: 'amber' | 'red'; title: string; detail: string } | null;
}

export function AdminStreakReport({ token }: { token: string }) {
  const { toast } = useApp();
  const [data, setData] = useState<StreakReport | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    try {
      setData(await api.get<StreakReport>('/api/admin/streak/report', { 'x-admin-token': token }));
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Отчёт серии недоступен', 'error');
    } finally {
      setBusy(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxCost = data ? Math.max(1, ...data.cohorts.map((cohort) => cohort.cost)) : 1;

  const download = async () => {
    try {
      const response = await fetch('/api/admin/streak/report.csv', { headers: { 'x-admin-token': token } });
      if (!response.ok) throw new Error('CSV недоступен');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `bubs-streak-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'CSV не скачался', 'error');
    }
  };

  return (
    <section className="panel adminStreak" aria-label="Экономика серии">
      <div className="historyHead">
        <div>
          <h2>
            <Flame size={15} /> Экономика серии
          </h2>
          <span className="historyHint">
            {data?.days ?? 7} дней · {data?.reward ?? 50} капель за окно · только агрегаты, без имён
          </span>
        </div>
        <div className="adminHeadActions">
          <button className="btn btnSm" onClick={() => void download()} disabled={!data}>
            <Download size={13} /> CSV
          </button>
          <button className="btn btnSm" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={13} /> Обновить
          </button>
        </div>
      </div>
      {data?.alert && (
        <div className={`streakAlert is-${data.alert.level}`}>
          <b>{data.alert.title}</b>
          <span>{data.alert.detail}</span>
        </div>
      )}
      {!data ? (
        <p className="adminHint">Считаем награды по леджеру…</p>
      ) : (
        <>
          <div className="streakCards">
            <div>
              <span>готовы забрать</span>
              <b>{data.readyNow}</b>
              <em>в процессе {data.inProgress}</em>
            </div>
            <div>
              <span>наград за 30 дней</span>
              <b>{data.last30Claims}</b>
              <em>{money(data.last30Cost)} капель</em>
            </div>
            <div>
              <span>доля GGR 30 дней</span>
              <b>{data.shareOfGgr30}%</b>
              <em>цель ≤1,5 %</em>
            </div>
            <div>
              <span>всего наград</span>
              <b>{data.claims}</b>
              <em>{data.claimedUsers} игроков · {money(data.totalCost)}</em>
            </div>
          </div>
          <div className="streakCohorts">
            <div className="caseBuilderSubhead">
              <span>Когорты по неделе регистрации</span>
              <b>{data.cohorts.length}</b>
            </div>
            {data.cohorts.map((cohort) => (
              <div className="streakCohort" key={cohort.week}>
                <span>{new Date(cohort.week).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })}</span>
                <div className="streakBar">
                  <i style={{ width: `${Math.max(2, Math.round((cohort.cost / maxCost) * 100))}%` }} />
                </div>
                <b>{cohort.claims}</b>
                <em>{money(cohort.cost)}</em>
                <small>{cohort.users} игроков</small>
              </div>
            ))}
          </div>
          <p className="adminHint">
            Если доля GGR выше 1,5 % — снижайте `STREAK_REWARD` или удлиняйте окно. Серия не даёт множитель и не
            требует ставки; RG-пауза блокирует награду.
          </p>
        </>
      )}
    </section>
  );
}
