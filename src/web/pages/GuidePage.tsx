import { Link, navigate, usePath } from '../lib/router.tsx';
import { guideBySlug } from '../../shared/guides.ts';

export function GuidePage() {
  const path = usePath();
  const slug = decodeURIComponent(path.replace(/^\/guides\//, '').replace(/\/+$/, ''));
  const guide = guideBySlug(slug);

  if (!guide) {
    return (
      <div className="container page">
        <div className="empty">
          <h2>Гайд не нашёлся</h2>
          <p>Возможно, ссылка устарела. В разделе «Гайды» есть все актуальные материалы.</p>
          <button className="btn btnPrimary" onClick={() => navigate('/guides')}>
            Все гайды
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="container page">
      <nav className="guideCrumbs" aria-label="Хлебные крошки">
        <Link to="/guides">Гайды</Link>
        <span aria-hidden="true">/</span>
        <span>{guide.title}</span>
      </nav>

      <div className="guideLayout">
        <article className="guideArticle">
          <header>
            <span className="eyebrow">{guide.minutes} мин чтения</span>
            <h1>{guide.title}</h1>
            <p className="guideLead">{guide.lead}</p>
          </header>

          {guide.sections.map((section) => (
            <section key={section.heading}>
              <h2>{section.heading}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {section.bullets && (
                <ul>
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <footer className="guideFooter">
            <span>Обновлено {new Date(guide.updated).toLocaleDateString('ru-RU')}</span>
            <Link className="btn btnSm" to="/guides">
              Все гайды
            </Link>
          </footer>
        </article>

        <aside className="guideAside">
          <section className="panel">
            <span className="eyebrow">Дальше</span>
            <h2>Проверьте на практике</h2>
            <p>Хеш сида, nonce и пересчёт ролла — без установки программ.</p>
            <Link className="btn btnGreen btnBlock" to="/fair">
              Открыть проверку
            </Link>
          </section>
          <section className="panel">
            <span className="eyebrow">Другие гайды</span>
            <ul className="guideRelated">
              {guide.slug !== 'kak-proverit-chestnost' && (
                <li>
                  <Link to="/guides/kak-proverit-chestnost">Как проверить честность дропа</Link>
                </li>
              )}
              {guide.slug !== 'float-iznos-i-cena' && (
                <li>
                  <Link to="/guides/float-iznos-i-cena">Float, износ и цена</Link>
                </li>
              )}
              {guide.slug !== 'rtp-mnozhiteli-i-marzha' && (
                <li>
                  <Link to="/guides/rtp-mnozhiteli-i-marzha">RTP и множители</Link>
                </li>
              )}
              {guide.slug !== 'prodazha-i-vyvod' && (
                <li>
                  <Link to="/guides/prodazha-i-vyvod">Продажа и вывод</Link>
                </li>
              )}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
