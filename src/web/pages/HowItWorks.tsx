import { Link } from '../lib/router.tsx';

const facts = [
  {
    title: 'Кейс — это набор реальных предметов',
    text: 'Пул и редкости берутся из игры: ни один предмет не добавляется «от себя». Шанс редкости — официальный: 79,92 / 15,98 / 3,20 / 0,64 / 0,26%.',
  },
  {
    title: 'Цена кейса фиксированная',
    text: 'Стоимость открытия не зависит от баланса и от предыдущих дропов. Её видно на странице кейса вместе с ожидаемой стоимостью содержимого и маржой площадки.',
  },
  {
    title: 'Результат считает сервер',
    text: 'Браузер не участвует в выборе предмета. Он получает уже готовую последовательность для рулетки и анимацию, которая к ней подводит.',
  },
  {
    title: 'Апгрейд — не рулетка на удачу',
    text: 'Шанс апгрейда считается из цен: стоимость набора делится на цену цели. Хотите шанс выше — берите цель скромнее. Потолок 90%, минимум 1%, ролл тот же HMAC с отдельным контекстом.',
  },
  {
    title: 'Деньги — отдельно от игры',
    text: 'Баланс, бонусы и история операций ведутся в отдельном кошельке. Платёжный провайдер подключается вебхуком с проверкой подписи и идемпотентностью.',
  },
  {
    title: 'Steam — только для входа и вывода',
    text: 'OpenID подтверждает личность, трейд-бот отдаёт предметы. Пароль Steam не запрашивается: OpenID не даёт доступа к аккаунту.',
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
        Короткая версия без маркетинга: что происходит с кейсом, откуда берутся шансы и как устроены деньги.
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
          <h2>Что уже работает в этой сборке</h2>
          <ul className="noteList">
            <li>
              <span aria-hidden="true">·</span>
              Каталог 42 кейсов и 2 508 предметов с картинками Steam.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              Открытие кейса с рулеткой, серверным роллом и записью в инвентарь.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              Продажа предмета на баланс, пополнение через ЮKassa или Crypto Pay, live-лента дропов по SSE.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              Апгрейд: до четырёх предметов, шанс из цен, анимация и честный результат.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              Бонусы: капля дня с таймером, промокоды, история операций в профиле.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              Проверяемая честность: хеш сида, клиентский сид, nonce, ротация.
            </li>
          </ul>
          <h2 style={{ marginBlockStart: '1.2rem' }}>Что подключается на VPS</h2>
          <ul className="noteList">
            <li>
              <span aria-hidden="true">·</span>
              Steam OpenID: домен и <code>STEAM_REALM</code>, затем реальные аватары и профили.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              Платёжный провайдер, вывод в Steam через трейд-бота, лимиты и KYC.
            </li>
            <li>
              <span aria-hidden="true">·</span>
              Postgres + Redis вместо файлового хранилища, бэкапы и мониторинг.
            </li>
          </ul>
          <div style={{ display: 'flex', gap: '0.5rem', marginBlockStart: '1rem', flexWrap: 'wrap' }}>
            <Link className="btn btnPrimary btnSm" to="/">
              Открыть первый кейс
            </Link>
            <Link className="btn btnSm" to="/fair">
              Проверить честность
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
