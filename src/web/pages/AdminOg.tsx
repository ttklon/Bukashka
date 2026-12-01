import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Image as ImageIcon, Search, TriangleAlert, XCircle } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { useApp } from '../state.tsx';

interface Check {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
  weight: number;
}

interface OgBatchRow {
  path: string;
  kind: string;
  matched: boolean;
  score: number;
  failed: string[];
  title: string;
  image: string | null;
}

interface OgBatch {
  scope: 'cases' | 'guides' | 'core';
  origin: string;
  checked: number;
  average: number;
  below90: number;
  failed: number;
  worst: OgBatchRow | null;
  rows: OgBatchRow[];
}

interface OgCompare {
  path: string;
  origin: string;
  identical: boolean;
  local: { score: number; failed: string[]; tags: Record<string, string | null> };
  public: { score: number; failed: string[]; tags: Record<string, string | null> };
  differences: { key: string; local: string | null; public: string | null }[];
  fetchedFrom: string | null;
}

interface OgHistoryRun {
  id: string;
  at: string;
  scope: string;
  checked: number;
  average: number;
  below90: number;
  failed: number;
  worstPath: string | null;
  durationMs: number;
  source: 'manual' | 'auto';
}

interface OgHistoryPayload {
  history: OgHistoryRun[];
  summary: {
    runs: number;
    average: number;
    delta: number;
    failedRuns: number;
    staleHours: number | null;
    alert: { level: 'ok' | 'info' | 'amber'; text: string };
  };
  job: { lastRunAt: string | null; lastOk: boolean | null; lastDetail: string; nextRunAt: string | null } | null;
}

interface OgResult {
  path: string;
  origin: string;
  matched: boolean;
  kind: string;
  score: number;
  checks: Check[];
  preview: {
    title: string | null;
    description: string | null;
    image: string | null;
    url: string | null;
    type: string | null;
  };
  tags: Record<string, string | number | null>;
  htmlBytes: number;
}

const QUICK = [
  { path: '/', label: 'Главная' },
  { path: '/games', label: 'Игры' },
  { path: '/fair', label: 'Честность' },
  { path: '/guides/kak-proverit-chestnost', label: 'Гайд' },
];

function scoreClass(score: number) {
  return score >= 90 ? 'isOk' : score >= 70 ? 'isWarn' : 'isBad';
}

export function AdminOg({ token }: { token: string }) {
  const { toast } = useApp();
  const [path, setPath] = useState('/');
  const [result, setResult] = useState<OgResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState<OgBatch | null>(null);
  const [batchBusy, setBatchBusy] = useState<string | null>(null);
  const [compareHtml, setCompareHtml] = useState('');
  const [compareUrl, setCompareUrl] = useState('');
  const [compare, setCompare] = useState<OgCompare | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const [historyData, setHistoryData] = useState<OgHistoryPayload | null>(null);

  const run = useCallback(
    async (next = path) => {
      if (!token) return;
      setBusy(true);
      try {
        setResult(
          await api.get<OgResult>(`/api/admin/og/debug?path=${encodeURIComponent(next)}`, {
            'x-admin-token': token,
          }),
        );
        setPath(next);
      } catch (error) {
        toast(error instanceof ApiError ? error.message : 'OG-отладчик не ответил', 'error');
      } finally {
        setBusy(false);
      }
    },
    [path, token, toast],
  );

  const runCompare = async () => {
    if (!token) return;
    setCompareBusy(true);
    try {
      setCompare(
        await api.post<OgCompare>(
          '/api/admin/og/compare',
          { path, html: compareHtml, url: compareUrl.trim() || undefined, origin: result?.origin },
          { 'x-admin-token': token },
        ),
      );
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Сравнение не прошло', 'error');
    } finally {
      setCompareBusy(false);
    }
  };

  const loadHistory = useCallback(async () => {
    if (!token) return;
    try {
      setHistoryData(await api.get<OgHistoryPayload>('/api/admin/og/history', { 'x-admin-token': token }));
    } catch {
      /* история не критична для отладчика */
    }
  }, [token]);

  const runBatch = async (scope: 'cases' | 'guides' | 'core') => {
    if (!token) return;
    setBatchBusy(scope);
    try {
      setBatch(await api.get<OgBatch>(`/api/admin/og/batch?scope=${scope}`, { 'x-admin-token': token }));
      void loadHistory();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Пакетная проверка не ответила', 'error');
    } finally {
      setBatchBusy(null);
    }
  };

  useEffect(() => {
    void run('/');
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const failed = result?.checks.filter((check) => !check.ok && check.weight > 0) ?? [];

  return (
    <section className="panel adminOg" aria-label="Отладчик OG-разметки">
      <div className="historyHead">
        <div>
          <h2>OG / превью ссылок</h2>
          <span className="historyHint">
            тот же HTML, что отдаётся Telegram и VK · проверка title, description, картинки и canonical
          </span>
        </div>
        {result && (
          <a className="btn btnSm" href={result.path} target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> Открыть страницу
          </a>
        )}
      </div>

      <div className="ogSearch">
        <Search size={14} aria-hidden="true" />
        <input
          value={path}
          onChange={(event) => setPath(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void run(path);
          }}
          placeholder="/case/crate-4880"
          aria-label="Путь страницы для проверки OG"
        />
        <button className="btn btnSm" onClick={() => void run(path)} disabled={busy}>
          Проверить
        </button>
      </div>
      <div className="ogQuick">
        {QUICK.map((entry) => (
          <button key={entry.path} onClick={() => void run(entry.path)} className={path === entry.path ? 'isOn' : ''}>
            {entry.label}
          </button>
        ))}
      </div>

      <div className="ogBatch">
        <div className="ogBatchHead">
          <div>
            <b>Пакетная проверка</b>
            <span>все опубликованные кейсы, гайды или статические страницы · локальный HTML, без внешних запросов</span>
          </div>
          <div className="ogBatchActions">
            {(
              [
                ['cases', 'Все кейсы'],
                ['guides', 'Гайды'],
                ['core', 'Основные'],
              ] as const
            ).map(([scope, label]) => (
              <button
                className="btn btnSm"
                key={scope}
                onClick={() => void runBatch(scope)}
                disabled={Boolean(batchBusy)}
              >
                {batchBusy === scope ? 'Проверяем…' : label}
              </button>
            ))}
          </div>
        </div>
        {batch && (
          <>
            <div className="ogBatchStats">
              <span>
                <b>{batch.checked}</b> страниц
              </span>
              <span>
                средний <b>{batch.average}</b>
              </span>
              <span className={batch.failed ? 'isBad' : 'isOk'}>
                <b>{batch.failed}</b> с замечаниями
              </span>
              <span className={batch.below90 ? 'isWarn' : 'isOk'}>
                <b>{batch.below90}</b> ниже 90
              </span>
            </div>
            <div className="ogBatchRows">
              {batch.rows.map((row) => (
                <button
                  className={`ogBatchRow ${row.score >= 90 ? 'isOk' : row.score >= 70 ? 'isWarn' : 'isBad'}`}
                  key={row.path}
                  onClick={() => void run(row.path)}
                  title={row.failed.length ? `Замечания: ${row.failed.join(', ')}` : 'Без замечаний'}
                >
                  <span className="ogBatchScore">{row.score}</span>
                  <span className="ogBatchPath">
                    <b>{row.path}</b>
                    <em>{row.title}</em>
                  </span>
                  {row.failed.length ? (
                    <span className="ogBatchFail">
                      <XCircle size={12} /> {row.failed.slice(0, 2).join(', ')}
                    </span>
                  ) : (
                    <span className="ogBatchPass">
                      <CheckCircle2 size={12} /> ок
                    </span>
                  )}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="ogHistory" aria-label="История проверок OG">
        <div className="ogHistoryHead">
          <div>
            <b>История проверок</b>
            <span>авто раз в 24 ч · ручной прогон попадает сюда же</span>
          </div>
          <button className="btn btnSm" onClick={() => void loadHistory()}>
            Обновить
          </button>
        </div>
        {historyData ? (
          <>
            <div className={`ogHistoryAlert is-${historyData.summary.alert.level}`}>
              <b>{historyData.summary.alert.level === 'ok' ? 'норма' : historyData.summary.alert.level === 'info' ? 'нет данных' : 'внимание'}</b>
              <span>{historyData.summary.alert.text}</span>
            </div>
            <div className="ogHistoryRows">
              {historyData.history.slice(0, 6).map((run) => (
                <div className="ogHistoryRow" key={run.id}>
                  <span>{new Date(run.at).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <b className={run.average >= 90 ? 'isOk' : 'isWarn'}>{run.average}</b>
                  <span>{run.checked} стр.</span>
                  <span className={run.failed ? 'isWarn' : 'isOk'}>{run.failed ? `${run.failed} зам.` : 'без замечаний'}</span>
                  <em>{run.source === 'auto' ? 'авто' : 'руками'}</em>
                </div>
              ))}
            </div>
            <p className="adminHint">
              {historyData.job?.lastRunAt
                ? `Задача: ${historyData.job.lastDetail} · следующая ${historyData.job.nextRunAt ? new Date(historyData.job.nextRunAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}`
                : 'Задача запустится через 10 минут после старта сервера, затем раз в сутки.'}
            </p>
          </>
        ) : (
          <p className="adminHint">История загружается…</p>
        )}
      </div>

      <details className="ogCompare">
        <summary>Сравнить с публичной страницей</summary>
        <p className="adminHint">
          Укажите URL своей публичной страницы — сервер загрузит только свой origin (allowlist, без редиректов,
          тело до 512 КБ). Или вставьте HTML из <code>curl -s https://ваш-домен{path} &gt; page.html</code>.
          Сравнение покажет расхождения title, OG, canonical и JSON-LD.
        </p>
        <label className="field">
          <span>URL страницы на своём домене</span>
          <input
            value={compareUrl}
            onChange={(event) => setCompareUrl(event.target.value)}
            placeholder={`https://ваш-домен${path}`}
            inputMode="url"
          />
        </label>
        <textarea
          value={compareHtml}
          onChange={(event) => setCompareHtml(event.target.value)}
          placeholder="<!doctype html>…"
          spellCheck={false}
          rows={6}
        />
        <div className="ogCompareFoot">
          <span>
            {compareUrl.trim() ? `загрузка с ${compareUrl.trim()}` : `${compareHtml.length.toLocaleString('ru-RU')} символов`}
          </span>
          <button
            className="btn btnSm"
            onClick={() => void runCompare()}
            disabled={compareBusy || (!compareUrl.trim() && compareHtml.length < 100)}
          >
            {compareBusy ? 'Сравниваем…' : 'Сравнить'}
          </button>
        </div>
        {compare && (
          <div className="ogCompareResult">
            <div className={`ogCompareVerdict ${compare.identical ? 'isOk' : 'isWarn'}`}>
              <b>
                {compare.identical
                  ? 'разметка совпадает'
                  : `${compare.differences.length} ${compare.differences.length === 1 ? 'расхождение' : 'расхождений'}`}
              </b>
              <span>
                локально {compare.local.score} · публично {compare.public.score}
                {compare.fetchedFrom ? ` · загружено ${compare.fetchedFrom}` : ''}
              </span>
            </div>
            {compare.differences.map((entry) => (
              <div className="ogCompareRow" key={entry.key}>
                <b>{entry.key}</b>
                <span>
                  <em>локально</em>
                  {entry.local || '—'}
                </span>
                <span>
                  <em>публично</em>
                  {entry.public || '—'}
                </span>
              </div>
            ))}
          </div>
        )}
      </details>

      {!result ? (
        <p className="adminHint">Введите путь и нажмите «Проверить».</p>
      ) : (
        <div className="ogLayout">
          <div className="ogCardWrap">
            <div className="ogCard">
              <div className="ogCardImage">
                {result.preview.image ? (
                  <img src={result.preview.image} alt="" loading="lazy" />
                ) : (
                  <ImageIcon size={24} />
                )}
              </div>
              <div className="ogCardBody">
                <span>{result.origin.replace(/^https?:\/\//, '')}</span>
                <b>{result.preview.title ?? 'Без заголовка'}</b>
                <p>{result.preview.description ?? 'Без описания'}</p>
              </div>
            </div>
            <div className="ogScore">
              <div className={`ogScoreRing ${scoreClass(result.score)}`}>
                <b>{result.score}</b>
                <span>/100</span>
              </div>
              <div>
                <b>{result.matched ? 'Страница найдена' : 'Общая оболочка'}</b>
                <span>
                  тип {result.kind} · {Math.round(result.htmlBytes / 1024)} КБ HTML · {failed.length} замечаний
                </span>
              </div>
            </div>
            <div className="ogTags">
              {[
                ['og:type', result.preview.type],
                ['og:url', result.preview.url],
                ['og:image', result.preview.image],
                ['robots', result.tags.robots as string | null],
                ['canonical', result.tags.canonical as string | null],
              ].map(([key, value]) => (
                <div key={key}>
                  <span>{key}</span>
                  <code>{value || '—'}</code>
                </div>
              ))}
            </div>
          </div>

          <div className="ogChecks">
            {result.checks.map((check) => (
              <div className={`ogCheck ${check.ok ? 'isOk' : check.weight ? 'isBad' : 'isInfo'}`} key={check.id}>
                {check.ok ? <CheckCircle2 size={14} /> : check.weight ? <XCircle size={14} /> : <TriangleAlert size={14} />}
                <div>
                  <b>{check.label}</b>
                  <span>{check.detail}</span>
                </div>
              </div>
            ))}
            <p className="adminHint">
              Проверка локальная: картинка с внешнего CDN не скачивается, но URL и наличие файла для своих
              ассетов проверяются. После деплоя прогоните тот же путь на публичном домене.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
