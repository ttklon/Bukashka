import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck, Power } from 'lucide-react';
import type { PublicStatus, ServiceState } from '../../shared/status.ts';
import { api } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';

const STATE_LABEL: Record<ServiceState, string> = {
  ok: 'работает',
  degraded: 'сбой',
  off: 'не настроено',
};

function uptime(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const minutes = Math.floor((safe % 3_600) / 60);
  if (days > 0) return `${days} дн. ${hours} ч`;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  return `${minutes} мин`;
}

function clock(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function Status() {
  const [data, setData] = useState<PublicStatus | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      setData(await api.get<PublicStatus>('/api/status'));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const state = error ? 'degraded' : data?.ok === false ? 'degraded' : data ? 'ok' : 'loading';
  return (
    <div className="container page statusPage">
      <section className={`statusHero status-${state}`} aria-labelledby="status-title">
        <div>
          <span className="eyebrow">Доступность</span>
          <h1 id="status-title">
            {state === 'ok'
              ? 'Всё работает'
              : state === 'degraded'
                ? 'Есть ограничения'
                : 'Проверяем сервис'}
          </h1>
          <p>
            {state === 'ok'
              ? 'Сайт, профили и живая лента отвечают. Данные — на ' +
                (data ? clock(data.checkedAt) : '…') +
                '.'
              : state === 'degraded'
                ? 'Часть функций может быть недоступна. Мы уже видим проблему; если она мешает играть — напишите в поддержку.'
                : 'Запрашиваем статус компонентов.'}
          </p>
        </div>
        <div className="statusBadge" aria-label={`Состояние: ${state}`}>
          {state === 'ok' ? <CheckCircle2 size={22} /> : state === 'degraded' ? <AlertTriangle size={22} /> : <Activity size={22} />}
          <b>{state === 'ok' ? 'OK' : state === 'degraded' ? 'DEGRADED' : '…'}</b>
        </div>
      </section>

      {data && (
        <>
          <div className="statusMeta">
            <span>
              <Activity size={13} aria-hidden="true" /> аптайм {uptime(data.uptimeSeconds)}
            </span>
            <span>
              <ShieldCheck size={13} aria-hidden="true" /> версия {data.version}
            </span>
            <span>
              <RefreshCw size={13} aria-hidden="true" /> обновлено {clock(data.checkedAt)}
            </span>
            <button type="button" className="chip" onClick={() => void load()} disabled={busy}>
              {busy ? 'Проверяем…' : 'Обновить'}
            </button>
          </div>

          <section className="statusPanel" aria-label="Компоненты">
            {data.components.map((component) => (
              <div className={`statusRow status-${component.state}`} key={component.id}>
                <span className="statusIcon" aria-hidden="true">
                  {component.state === 'ok' ? (
                    <CheckCircle2 size={16} />
                  ) : component.state === 'degraded' ? (
                    <AlertTriangle size={16} />
                  ) : (
                    <Power size={16} />
                  )}
                </span>
                <div>
                  <b>{component.label}</b>
                  <span>{component.detail}</span>
                </div>
                <em>{STATE_LABEL[component.state]}</em>
              </div>
            ))}
          </section>

          <p className="statusNote">{data.note}</p>
        </>
      )}

      {error && (
        <div className="publicPanel statusPanel">
          <p className="publicHint">
            Сам статус-эндпоинт не ответил — это уже сигнал. Обновите страницу через минуту или напишите в поддержку.
          </p>
          <button className="btn btnSm" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={13} /> Проверить снова
          </button>
        </div>
      )}

      <p className="statusFoot">
        Статус показывает доступность, а не баланс и очереди. Правила, лимиты и ответственная игра — в{' '}
        <Link to="/legal">правовой информации</Link>.
      </p>
    </div>
  );
}
