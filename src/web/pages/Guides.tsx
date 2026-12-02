import { Link } from '../lib/router.tsx';
import { GUIDES } from '../../shared/guides.ts';

export function Guides() {
  return (
    <div className="container page">
      <header className="pageHead">
        <div>
          <span className="eyebrow">База знаний CS2</span>
          <h1>Скины, коллекции, паттерны и механика режимов</h1>
          <p>
            Практический разбор проверяемых билетов Provably Fair, износа Float, коллекционных сидов и работы всех
            игровых дисциплин платформы.
          </p>
        </div>
      </header>

      <div className="guideGrid">
        {GUIDES.map((guide) => (
          <Link className="guideCard" key={guide.slug} to={`/guides/${guide.slug}`}>
            <span className="guideMeta">{guide.minutes} мин чтения</span>
            <h2>{guide.title}</h2>
            <p>{guide.description}</p>
            <span className="guideCta">Читать →</span>
          </Link>
        ))}
      </div>

      <section className="panel guideCtaPanel">
        <div>
          <span className="eyebrow">Проверить самому</span>
          <h2>Сид, ролл и nonce</h2>
          <p>Откройте страницу честности: там хеш текущего сида и проверялка для любого прошлого открытия.</p>
        </div>
        <Link className="btn btnGreen" to="/fair">
          Проверить честность
        </Link>
      </section>
    </div>
  );
}
