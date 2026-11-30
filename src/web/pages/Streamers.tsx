import { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, ExternalLink, Link2, MonitorPlay, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';

const STEPS = [
  {
    title: 'Скопируйте URL',
    body: 'Выберите минимальную цену дропа и количество строк. Подпись можно заменить на название канала.',
  },
  {
    title: 'Добавьте Browser Source',
    body: 'OBS → Источники → «+» → «Браузер». Ширина 1920, высота 1080, фон прозрачный. Для нижней плашки хватит 700×360.',
  },
  {
    title: 'Проверьте до эфира',
    body: 'Запишите 30 секунд: текст должен читаться на 1080p и 720p, а плашка — не закрывать интерфейс игры.',
  },
];

export function Streamers() {
  const { toast } = useApp();
  const [min, setMin] = useState(0);
  const [limit, setLimit] = useState(3);
  const [label, setLabel] = useState('LIVE DROPS');
  const [copied, setCopied] = useState(false);

  const overlayPath = useMemo(() => {
    const params = new URLSearchParams();
    if (min > 0) params.set('min', String(min));
    params.set('limit', String(limit));
    params.set('label', label.trim() || 'LIVE DROPS');
    return `/overlay?${params.toString()}`;
  }, [min, limit, label]);

  const absoluteUrl = typeof window === 'undefined' ? overlayPath : `${window.location.origin}${overlayPath}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      toast('URL оверлея скопирован', 'ok');
      window.setTimeout(() => setCopied(false), 2000);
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
          </div>
          <span className="streamHeroNote">
            <ShieldCheck size={13} /> 18+ · показываем только настоящие открытия · оверлей не управляет аккаунтом
          </span>
        </div>

        <div className="streamPreview" aria-label="Предпросмотр оверлея">
          <div className="streamPreviewFrame">
            <iframe src={overlayPath} title="Предпросмотр OBS-оверлея" loading="lazy" />
          </div>
          <span className="streamPreviewNote">
            <MonitorPlay size={13} /> предпросмотр в реальном времени
          </span>
        </div>
      </section>

      <section className="streamBuilder" id="stream-builder" aria-labelledby="stream-builder-title">
        <div className="streamBuilderHead">
          <div>
            <span className="eyebrow">Конструктор</span>
            <h2 id="stream-builder-title">Три параметра — и в эфир</h2>
          </div>
          <span className="streamBuilderHint">изменения применяются сразу в предпросмотре</span>
        </div>

        <div className="streamBuilderGrid">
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
            <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <small>Больше трёх строк — только если плашка стоит отдельно от игры.</small>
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
        </div>

        <div className="streamUrlRow">
          <code>{absoluteUrl}</code>
          <button className="btn btnGreen" type="button" onClick={() => void copy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Скопировано' : 'Скопировать'}
          </button>
          <a className="btn" href={overlayPath} target="_blank" rel="noreferrer">
            <ExternalLink size={14} /> Открыть
          </a>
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
