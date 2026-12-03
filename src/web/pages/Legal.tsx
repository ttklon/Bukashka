import { Link } from '../lib/router.tsx';
import { FileCheck2, Lock, ShieldCheck, Sparkles } from 'lucide-react';

export function Legal() {
  return (
    <div className="container page narrowPage">
      <section className="pageHeader">
        <div>
          <span className="eyebrow">Официальные регламенты BUBS DROP</span>
          <h1>Правила платформы и безопасность сделок</h1>
          <p>
            Единый регламент работы с каталогом скинов CS2, криптографической проверкой тиражей Provably Fair
            и отправкой предметов через трейд-ботов Steam.
          </p>
        </div>
      </section>

      <div className="docIndex" aria-label="Документы">
        <Link to="/terms" className="docCard">
          <span>Регламент</span>
          <b>Пользовательское соглашение</b>
          <small>Аккаунт Steam, списание баланса, склад и режимы открытия</small>
        </Link>
        <Link to="/privacy" className="docCard">
          <span>Данные</span>
          <b>Политика конфиденциальности</b>
          <small>Steam OpenID, трейд-ссылки, сессии и сроки хранения</small>
        </Link>
        <Link to="/refunds" className="docCard">
          <span>Касса и трейд</span>
          <b>Регламент платежей и выводов</b>
          <small>Зачисление пополнений, P2P-выдача скинов и спорные транзакции</small>
        </Link>
      </div>

      <section className="panel legalGrid">
        <article>
          <ShieldCheck size={18} />
          <h2>Криптография Provably Fair</h2>
          <p>
            До первого открытия публикуется SHA-256 хеш серверного сида. Каждый тираж вычисляется формулой{' '}
            <code>HMAC_SHA256(serverSeed, clientSeed:nonce:context)</code>. После ротации сида любой билет проверяется в{' '}
            <Link to="/fair">калькуляторе честности</Link> прямо в браузере.
          </p>
        </article>
        <article>
          <FileCheck2 size={18} />
          <h2>Работа со скинами CS2</h2>
          <p>
            Выигранные предметы мгновенно поступают на личный склад аккаунта. Доступны вывод в инвентарь Steam по
            Trade URL, обмен через апгрейдер и обменник скинов, а также продажа обратно на внутренний баланс.
          </p>
        </article>
        <article>
          <Lock size={18} />
          <h2>Защита аккаунта и Steam OpenID</h2>
          <p>
            Авторизация проходит через официальный протокол Steam OpenID 2.0 — площадка никогда не запрашивает логин,
            пароль или коды Steam Guard. Сессии защищены подписанными cookie <code>HttpOnly</code>.
          </p>
        </article>
        <article>
          <Sparkles size={18} />
          <h2>Возрастной ценз 18+ и верификация</h2>
          <p>
            Регистрация, пополнение счёта и вывод предметов доступны пользователям старше 18 лет. Для крупных заявок
            служба безопасности вправе запросить стандартное подтверждение личности в профиле.
          </p>
        </article>
      </section>
    </div>
  );
}
