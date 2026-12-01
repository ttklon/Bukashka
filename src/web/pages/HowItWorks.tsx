import { Link } from '../lib/router.tsx';

const facts = [
  {
    title: 'Кейс — это набор реальных скинов',
    text: 'В пуле только предметы Counter-Strike 2 из каталога. Состав, цена и вероятности по каждому предмету открыты до покупки — на странице кейса и в правилах.',
  },
  {
    title: 'Цена кейса фиксированная',
    text: 'Стоимость открытия не зависит от баланса и прошлых дропов. Ставок нет: вы платите ровно цену кейса, доплат на финальном шаге тоже нет.',
  },
  {
    title: 'Результат считает сервер',
    text: 'Браузер не выбирает предмет. Он получает готовый результат и показывает анимацию, которая к нему подводит.',
  },
  {
    title: 'Апгрейд — не рулетка на удачу',
    text: 'Шанс виден до запуска и считается из цен: чем дороже цель, тем он ниже. Хотите шанс выше — берите цель скромнее. Потолок 90%, минимум 1%.',
  },
  {
    title: 'Деньги — отдельно от игры',
    text: 'Пополнение проходит через платёжный сервис, каждая операция видна в истории профиля. Обратного обмена капель на деньги нет — наружу уходят только скины.',
  },
  {
    title: 'Steam — только для входа и вывода',
    text: 'Steam подтверждает личность при входе, предметы уходят по трейд-ссылке. Пароль Steam не запрашивается и доступа к аккаунту не даёт.',
  },
  {
    title: 'Ответственная игра',
    text: 'Лимиты на день, напоминания о времени в сессии, самоисключение и пауза аккаунта. 18+ и только там, где это разрешено законом.',
  },
];

export function HowItWorks() {
  return (
    <div className="container page">
      <span className="eyebrow">Справка</span>
      <h1 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.8rem)', marginBlock: '0.4rem 0.7rem' }}>
        Как устроен BUBS DROP
      </h1>
      <p style={{ color: 'var(--muted)', maxWidth: '66ch' }}>
        Короткая версия: что происходит с кейсом, как считается дроп и как устроены деньги.
      </p>

      <div className="steps" style={{ marginBlockStart: '2rem' }}>
        {facts.map((fact, index) => (
          <article className="step" key={fact.title} style={{ paddingBlock: '1.25rem' }}>
            <span className="stepNum">{String(index + 1).padStart(2, '0')}</span>
            <h3>{fact.title}</h3>
            <p>{fact.text}</p>
          </article>
        ))}
      </div>

      <section className="section">
        <div className="panel">
          <h2>Правила и проверка</h2>
          <ul className="noteList">
            <li>
              <span aria-hidden="true">·</span>
              <Link to="/fair">Вероятности по каждому кейсу и проверка дропа</Link> — до покупки и после открытия.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              <Link to="/legal">Соглашение, 18+ и ответственная игра</Link> — лимиты, пауза и самоисключение в профиле.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              <Link to="/refunds">Оплата и возвраты</Link> — что происходит при ошибке платежа и как написать в поддержку.
            </li>
          </ul>
          <div style={{ display: 'flex', gap: '0.5rem', marginBlockStart: '1rem', flexWrap: 'wrap' }}>
            <Link className="btn btnPrimary btnSm" to="/">
              Выбрать кейс
            </Link>
            <Link className="btn btnSm" to="/fair">
              Правила и вероятности
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
