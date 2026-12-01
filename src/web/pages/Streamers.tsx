import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Link2,
  MonitorPlay,
  Radio,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import {
  OVERLAY_FORMATS,
  OVERLAY_SAFE_ZONES,
  type OverlayLayout,
  type OverlayMode,
} from '../../shared/overlay.ts';
import { referralLink } from '../../shared/partner.ts';

const STEPS = [
  {
    title: 'Скопируйте URL',
    body: 'Выберите формат кадра, минимальную цену дропа и количество строк. Подпись можно заменить на название канала.',
  },
  {
    title: 'Добавьте Browser Source',
    body: 'OBS → Источники → «+» → «Браузер». Для 16:9 — 1920×1080, для 9:16 — 1080×1920. Страница сама отдаёт прозрачный фон.',
  },
  {
    title: 'Проверьте до эфира',
    body: 'Запишите 30 секунд: текст должен читаться на 1080p и 720p, а плашка — не закрывать интерфейс игры или субтитры.',
  },
];

const CHAT_SOURCES = [
  { id: 'twitch', label: 'Twitch' },
  { id: 'kick', label: 'Kick' },
  { id: 'youtube', label: 'YouTube' },
];

export function Streamers() {
  const { toast, user, setAuthOpen } = useApp();
  const [layout, setLayout] = useState<OverlayLayout>('wide');
  const [mode, setMode] = useState<OverlayMode>('list');
  const [showGuides, setShowGuides] = useState(true);
  const [min, setMin] = useState(0);
  const [limit, setLimit] = useState(3);
  const [label, setLabel] = useState('LIVE DROPS');
  const [sound, setSound] = useState(false);
  const [copiedOverlay, setCopiedOverlay] = useState(false);
  const [copiedChat, setCopiedChat] = useState(false);
  const [chatSource, setChatSource] = useState('twitch');
  const [partnerCode, setPartnerCode] = useState<string | null>(null);
  const [partnerLoading, setPartnerLoading] = useState(Boolean(user));

  useEffect(() => {
    if (!user) {
      setPartnerCode(null);
      setPartnerLoading(false);
      return;
    }
    let alive = true;
    setPartnerLoading(true);
    void api
      .get<{ code: string }>('/api/me/partner')
      .then((payload) => {
        if (alive) setPartnerCode(payload.code);
      })
      .catch(() => {
        if (alive) setPartnerCode(null);
      })
      .finally(() => {
        if (alive) setPartnerLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user]);

  const overlayPath = useMemo(() => {
    const params = new URLSearchParams();
    params.set('layout', layout);
    params.set('mode', mode);
    if (min > 0) params.set('min', String(min));
    params.set('limit', mode === 'last' ? '1' : String(limit));
    params.set('label', label.trim() || 'LIVE DROPS');
    if (sound) params.set('sound', '1');
    return `/overlay?${params.toString()}`;
  }, [layout, mode, min, limit, label, sound]);

  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const absoluteUrl = `${origin}${overlayPath}`;
  const referralUrl = partnerCode ? referralLink(origin, partnerCode, chatSource) : '';
  const format = OVERLAY_FORMATS[layout];
  const zones = OVERLAY_SAFE_ZONES.vertical;

  const copy = async (value: string, message: string, kind: 'overlay' | 'chat') => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === 'overlay') {
        setCopiedOverlay(true);
        window.setTimeout(() => setCopiedOverlay(false), 2000);
      } else {
        setCopiedChat(true);
        window.setTimeout(() => setCopiedChat(false), 2000);
      }
      toast(message, 'ok');
    } catch {
      toast('Браузер не дал доступ к буферу — скопируйте ссылку вручную', 'error');
    }
  };

  return (
    <div className="container page streamPage">
      <section className="streamHero">
        <div className="streamHeroCopy">
          <span className="eyebrow">
            <Radio size={13} aria-hidden="true" /> для стримеров и OBS
          </span>
          <h1>
            Живые дропы
            <br />
            <em>в вашем эфире.</em>
          </h1>
          <p>
            Прозрачная плашка показывает реальные открытия с площадки: предмет, цена, кейс и ник. Без плагина,
            установки в игру и чтения памяти — это обычная страница в Browser Source.
          </p>
          <div className="streamHeroActions">
            <a className="btn btnGreen" href="#stream-builder">
              Собрать оверлей <ArrowRight size={14} />
            </a>
            <Link className="btn" to="/partners">
              <Link2 size={14} /> Партнёрская ссылка
            </Link>
            <Link className="btn" to="/guides/obs-overlay-dlya-cs2">
              <BookOpen size={14} /> Гайд по OBS
            </Link>
          </div>
          <span className="streamHeroNote">
            <ShieldCheck size={13} /> 18+ · только настоящие открытия · звук выключен по умолчанию
          </span>
        </div>

        <div className="streamPreview" aria-label="Предпросмотр оверлея">
          <div className={`streamPreviewFrame${layout === 'vertical' ? ' isVertical' : ''}`}>
            <iframe src={overlayPath} title="Предпросмотр OBS-оверлея" loading="lazy" />
            {layout === 'vertical' && showGuides && (
              <div className="streamSafeZones" aria-hidden="true">
                <span className="streamSafeTop" style={{ height: `${zones.top * 100}%` }}>
                  <em>верх UI {Math.round(zones.top * 100)}%</em>
                </span>
                <span className="streamSafeBottom" style={{ height: `${zones.bottom * 100}%` }}>
                  <em>низ UI {Math.round(zones.bottom * 100)}%</em>
                </span>
                <span className="streamSafeSide isLeft" style={{ width: `${zones.left * 100}%` }} />
                <span className="streamSafeSide isRight" style={{ width: `${zones.right * 100}%` }} />
                <span
                  className="streamSafeRail"
                  style={{ top: `${zones.railStart * 100}%`, width: `${zones.railWidth * 100}%` }}
                />
              </div>
            )}
          </div>
          <span className="streamPreviewNote">
            <span>
              <MonitorPlay size={13} /> {format.width}×{format.height} · {format.hint}
            </span>
            {layout === 'vertical' && (
              <button className="streamSafeToggle" type="button" onClick={() => setShowGuides((value) => !value)}>
                {showGuides ? 'Скрыть зоны' : 'Показать зоны'}
              </button>
            )}
          </span>
        </div>
      </section>

      <section className="streamBuilder" id="stream-builder" aria-labelledby="stream-builder-title">
        <div className="streamBuilderHead">
          <div>
            <span className="eyebrow">Конструктор</span>
            <h2 id="stream-builder-title">Пульт под ваш кадр</h2>
          </div>
          <span className="streamBuilderHint">изменения применяются сразу в предпросмотре</span>
        </div>

        <div className="streamBuilderGrid">
          <div className="streamField">
            <span>Формат кадра</span>
            <div className="streamChips" role="group" aria-label="Формат кадра">
              {(Object.keys(OVERLAY_FORMATS) as OverlayLayout[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`streamChip streamFormatChip${layout === id ? ' isActive' : ''}`}
                  aria-pressed={layout === id}
                  onClick={() => setLayout(id)}
                >
                  <b>{OVERLAY_FORMATS[id].label}</b>
                  <small>
                    {OVERLAY_FORMATS[id].width}×{OVERLAY_FORMATS[id].height}
                  </small>
                </button>
              ))}
            </div>
            <small>{layout === 'wide' ? 'Нижняя плашка не мешает игре.' : 'Вертикаль для Shorts, Reels и мобильного эфира.'}</small>
          </div>

          <div className="streamField">
            <span>Вид плашки</span>
            <div className="streamChips" role="group" aria-label="Вид плашки">
              {([
                { id: 'list', label: 'Лента' },
                { id: 'last', label: 'Последний дроп' },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`streamChip${mode === item.id ? ' isActive' : ''}`}
                  aria-pressed={mode === item.id}
                  onClick={() => setMode(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <small>
              {mode === 'last'
                ? 'Одна крупная карточка: хорошо для вертикали и нижней плашки.'
                : 'История из нескольких дропов: видно, что площадка живая.'}
            </small>
          </div>

          <div className="streamField">
            <span>Минимальная цена, капель</span>
            <div className="streamChips" role="group" aria-label="Минимальная цена дропа">
              {[0, 100, 500, 1000].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`streamChip${min === value ? ' isActive' : ''}`}
                  onClick={() => setMin(value)}
                >
                  {value === 0 ? 'все' : `от ${value}`}
                </button>
              ))}
            </div>
            <small>Цена считается по тому же снимку, что и в каталоге.</small>
          </div>

          <label className="streamField">
            <span>Строк на экране</span>
            <select
              value={mode === 'last' ? 1 : limit}
              disabled={mode === 'last'}
              onChange={(event) => setLimit(Number(event.target.value))}
            >
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <small>
              {mode === 'last' ? 'В режиме последнего дропа всегда одна строка.' : 'Больше трёх строк — только если плашка стоит отдельно от игры.'}
            </small>
          </label>

          <label className="streamField">
            <span>Подпись</span>
            <input
              value={label}
              maxLength={28}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="LIVE DROPS"
            />
            <small>Название канала или акции. До 28 символов.</small>
          </label>

          <div className="streamField streamSoundField">
            <span>Звук</span>
            <label className="streamSoundToggle">
              <input type="checkbox" checked={sound} onChange={(event) => setSound(event.target.checked)} />
              <Volume2 size={15} aria-hidden="true" />
              <b>Сигнал на новый дроп</b>
            </label>
            <small>
              Короткий сигнал без файлов и внешних сервисов. В OBS включите звук у Browser Source, иначе его не будет
              слышно.
            </small>
          </div>
        </div>

        <div className="streamUrlRow">
          <code>{absoluteUrl}</code>
          <button className="btn btnGreen" type="button" onClick={() => void copy(absoluteUrl, 'URL оверлея скопирован', 'overlay')}>
            {copiedOverlay ? <Check size={14} /> : <Copy size={14} />} {copiedOverlay ? 'Скопировано' : 'Скопировать'}
          </button>
          <a className="btn" href={overlayPath} target="_blank" rel="noreferrer">
            <ExternalLink size={14} /> Открыть
          </a>
        </div>

        <div className="streamRef">
          <div className="streamRefCopy">
            <span className="eyebrow">Для описания и чата</span>
            <h3>Ссылка с вашим кодом</h3>
            <p>
              Ведите зрителя на главную с вашим кодом и <code>utm_source</code>. В партнёрском кабинете будет видно,
              какой канал дал клик и депозит, а не просто «пришло 100 человек».
            </p>
          </div>

          {!user && (
            <div className="streamRefAction">
              <button className="btn btnGreen" type="button" onClick={() => setAuthOpen(true)}>
                Войти и получить ссылку <ArrowRight size={14} />
              </button>
              <small>Код выдаётся после входа через Steam. Начисление — только за подтверждённый депозит от 500 капель.</small>
            </div>
          )}

          {user && (partnerLoading || partnerCode) && (
            <div className="streamRefAction">
              <div className="streamChips" role="group" aria-label="Источник ссылки">
                {CHAT_SOURCES.map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    className={`streamChip${chatSource === source.id ? ' isActive' : ''}`}
                    onClick={() => setChatSource(source.id)}
                  >
                    {source.label}
                  </button>
                ))}
              </div>
              {partnerCode ? (
                <div className="streamUrlRow streamUrlRowCompact">
                  <code>{referralUrl}</code>
                  <button className="btn" type="button" onClick={() => void copy(referralUrl, 'Партнёрская ссылка скопирована', 'chat')}>
                    {copiedChat ? <Check size={14} /> : <Copy size={14} />} {copiedChat ? 'Скопировано' : 'Копировать'}
                  </button>
                </div>
              ) : (
                <small>Загружаем ваш код…</small>
              )}
            </div>
          )}

          {user && !partnerLoading && !partnerCode && (
            <div className="streamRefAction">
              <Link className="btn" to="/partners">
                Открыть кабинет партнёра <ArrowRight size={14} />
              </Link>
              <small>Ссылка и статистика каналов — в партнёрском дашборде.</small>
            </div>
          )}
        </div>
      </section>

      <section className="streamSteps" aria-label="Как поставить оверлей в OBS">
        {STEPS.map((step, index) => (
          <article className="streamStep" key={step.title}>
            <span className="streamStepNumber">0{index + 1}</span>
            <h2>{step.title}</h2>
            <p>{step.body}</p>
          </article>
        ))}
      </section>

      <section className="streamRules">
        <div className="streamRulesMark" aria-hidden="true">
          <Sparkles size={18} />
          <span>правила</span>
        </div>
        <div>
          <h2>Что оверлей не делает</h2>
          <ul>
            <li>Не показывает ботов и «демо-дропы»: если на площадке тихо, плашка честно ждёт.</li>
            <li>Не читает игру, не ставит плагины и не просит доступ к Steam — это обычный iframe в OBS.</li>
            <li>Не обещает доход зрителям. Ставки — 18+, реклама партнёрской ссылки должна быть помечена.</li>
            <li>Не раскрывает баланс игрока: в ленте только ник, предмет и кейс из публичного дропа.</li>
          </ul>
          <p className="streamRulesFoot">
            Хотите зарабатывать на трафике, а не только показывать дропы? Партнёрская программа платит процент с
            первого депозита приглашённого — без оплаты за клик и пустые регистрации.
          </p>
          <Link className="btn btnSm" to="/partners">
            Открыть партнёрский дашборд <ArrowRight size={13} />
          </Link>
        </div>
      </section>
    </div>
  );
}
