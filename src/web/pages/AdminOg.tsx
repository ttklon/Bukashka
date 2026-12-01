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

  useEffect(() => {
    void run('/');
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
