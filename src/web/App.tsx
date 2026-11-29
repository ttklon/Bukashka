import { useEffect, useState, type ReactNode } from 'react';
import { Backpack, Boxes, Info, LogIn, Plus, ShieldCheck, Volume2, VolumeX, X } from 'lucide-react';
import type { DropEvent } from '../shared/types.ts';
import { Link, navigate, usePath } from './lib/router.tsx';
import { money, shortName, RARITY_TINT } from './lib/format.ts';
import { api } from './lib/api.ts';
import { useApp } from './state.tsx';
import { Home } from './pages/Home.tsx';
import { CasePage } from './pages/CasePage.tsx';
import { Inventory } from './pages/Inventory.tsx';
import { Fair } from './pages/Fair.tsx';
import { HowItWorks } from './pages/HowItWorks.tsx';

/* ─────────────────────────── шапка ─────────────────────────── */

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();
}

function Header() {
  const { user, muted, toggleMuted, setAuthOpen, setDepositOpen } = useApp();
  const path = usePath();
  const isActive = (to: string) => (to === '/' ? path === '/' || path.startsWith('/case/') : path === to);

  return (
    <header className="siteHeader">
      <div className="container headerRow">
        <Link className="wordmark" to="/" aria-label="BUBS DROP — на главную">
          <span className="bolt" aria-hidden="true">
            <svg width="16" height="18" viewBox="0 0 16 20" fill="none" aria-hidden="true">
              <path d="M9.4 1 2 11.6h4.6L6 19l7.5-10.7H8.9L9.4 1Z" fill="currentColor" />
            </svg>
          </span>
          <span>
            BUBS<em>DROP</em>
          </span>
          <small>CS2</small>
        </Link>

        <nav className="nav" aria-label="Основная навигация">
          <Link className="navLink" to="/" aria-current={isActive('/') ? 'page' : undefined}>
            Кейсы
          </Link>
          <Link className="navLink" to="/inventory" aria-current={isActive('/inventory') ? 'page' : undefined}>
            Инвентарь
          </Link>
          <Link className="navLink" to="/fair" aria-current={isActive('/fair') ? 'page' : undefined}>
            Честность
          </Link>
          <Link className="navLink" to="/how" aria-current={isActive('/how') ? 'page' : undefined}>
            Как это работает
          </Link>
        </nav>

        <div className="headerActions">
          <button
            className="iconBtn"
            onClick={toggleMuted}
            aria-pressed={!muted}
            aria-label={muted ? 'Включить звук' : 'Выключить звук'}
            title={muted ? 'Включить звук' : 'Выключить звук'}
          >
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>

          {user ? (
            <>
              <div className="balance" aria-label={`Баланс ${money(user.balance)} рублей`}>
                <small>БАЛАНС</small>
                {money(user.balance)} ₽
              </div>
              <button
                className="iconBtn"
                onClick={() => setDepositOpen(true)}
                aria-label="Пополнить баланс"
                title="Пополнить баланс"
              >
                <Plus size={18} />
              </button>
              <Link to="/inventory" className="iconBtn" aria-label={`Профиль ${user.name}`} title={user.name}>
                <span className="avatarDot" aria-hidden="true">
                  {initials(user.name) || 'B'}
                </span>
              </Link>
            </>
          ) : (
            <button className="btn btnSm" onClick={() => setAuthOpen(true)}>
              <LogIn size={15} />
              Войти
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

/* ─────────────────────────── лента дропов ─────────────────────────── */

function Ticker() {
  const [drops, setDrops] = useState<DropEvent[]>([]);

  useEffect(() => {
    let alive = true;
    void api
      .get<{ drops: DropEvent[] }>('/api/feed')
      .then((data) => alive && setDrops(data.drops))
      .catch(() => undefined);

    const source = new EventSource('/api/feed/stream');
    source.onmessage = (event) => {
      let payload: { type: string; drop?: DropEvent; drops?: DropEvent[] };
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (payload.type === 'snapshot' && payload.drops) setDrops(payload.drops);
      if (payload.type === 'drop' && payload.drop) {
        setDrops((list) => [payload.drop as DropEvent, ...list].slice(0, 20));
      }
    };
    return () => {
      alive = false;
      source.close();
    };
  }, []);

  if (drops.length === 0) return null;
  const doubled = [...drops, ...drops];

  return (
    <section className="ticker" aria-label="Последние дропы">
      <div className="tickerLabel">
        <span className="dot" aria-hidden="true" />
        Лента дропов
        <span className="visually-hidden">обновляется в реальном времени</span>
      </div>
      <div className="tickerViewport">
        <div className="tickerTrack">
          {doubled.map((drop, index) => (
            <div
              className="tickerItem"
              key={`${drop.id}-${index}`}
              style={{ ['--rarity' as string]: RARITY_TINT[drop.item.rarity] }}
              title={`${drop.userName}: ${drop.item.name}`}
            >
              <img src={drop.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <span className="who">{drop.userName}</span>
              <span className="what">{shortName(drop.item.name)}</span>
              <span className="sum">{money(drop.item.price)} ₽</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────── мобильные табы ─────────────────────────── */

function TabBar() {
  const path = usePath();
  const items = [
    { to: '/', label: 'Кейсы', icon: <Boxes size={19} /> },
    { to: '/inventory', label: 'Инвентарь', icon: <Backpack size={19} /> },
    { to: '/fair', label: 'Честность', icon: <ShieldCheck size={19} /> },
    { to: '/how', label: 'Как', icon: <Info size={19} /> },
  ];
  return (
    <nav className="tabbar" aria-label="Навигация по разделам">
      {items.map((item) => (
        <Link
          key={item.to}
          className="tab"
          to={item.to}
          aria-current={path === item.to ? 'page' : undefined}
        >
          {item.icon}
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/* ─────────────────────────── подвал ─────────────────────────── */

function Footer() {
  return (
    <footer className="siteFooter">
      <div className="container">
        <div className="footerTop">
          <div className="footerBrand">
            <Link className="wordmark" to="/">
              <span className="bolt" aria-hidden="true">
                <svg width="16" height="18" viewBox="0 0 16 20" fill="none" aria-hidden="true">
                  <path d="M9.4 1 2 11.6h4.6L6 19l7.5-10.7H8.9L9.4 1Z" fill="currentColor" />
                </svg>
              </span>
              <span>
                BUBS<em>DROP</em>
              </span>
            </Link>
            <p>
              Кейсы Counter-Strike 2 с официальными шансами Valve. Открытие, инвентарь и история дропов — в одном
              месте.
            </p>
          </div>
          <div className="footerCols">
            <nav aria-label="Каталог">
              <span>Каталог</span>
              <Link to="/">Все кейсы</Link>
              <Link to="/how">Как открыть</Link>
              <Link to="/fair">Проверка честности</Link>
            </nav>
            <nav aria-label="Аккаунт">
              <span>Аккаунт</span>
              <Link to="/inventory">Инвентарь</Link>
              <Link to="/fair">Сиды и nonce</Link>
              <a href="mailto:support@bubsdrop.fan">Поддержка</a>
            </nav>
          </div>
        </div>
        <div className="legal">
          <span className="ageBadge" aria-label="Только для совершеннолетних">
            18+
          </span>
          <strong>Демонстрационная сборка.</strong> Сейчас баланс пополняется виртуальными кредитами, реальные платежи
          и вывод предметов отключены. Проект независимый и не связан с Valve Corporation; Counter-Strike и Steam —
          товарные знаки Valve. Скины в инвентаре — виртуальные предметы. Азартные игры доступны только
          совершеннолетним и только там, где это разрешено законом: если игра перестала приносить удовольствие,
          остановитесь. Каталог предметов: ByMykel/CSGO-API, изображения — Steam CDN.
        </div>
      </div>
    </footer>
  );
}

/* ─────────────────────────── модалки ─────────────────────────── */

function Overlay({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {children}
    </div>
  );
}

function AuthModal() {
  const { authOpen, setAuthOpen, demoLogin } = useApp();
  if (!authOpen) return null;
  return (
    <Overlay onClose={() => setAuthOpen(false)}>
      <div className="modalCard">
        <div className="modalHead">
          <div>
            <h2>Вход в BUBS DROP</h2>
            <p className="modalSub">Профиль хранит баланс, инвентарь и историю открытий.</p>
          </div>
          <button className="closeBtn" onClick={() => setAuthOpen(false)} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <button className="btn btnPrimary btnBlock" onClick={() => (window.location.href = '/auth/steam')}>
          <SteamGlyph />
          Войти через Steam
        </button>
        <p className="modalNote">
          Steam-вход заработает после публикации домена: Steam проверяет домен в поле <b>realm</b>. На VPS это одна
          переменная окружения — <code>STEAM_REALM</code>.
        </p>

        <div className="divider">или</div>

        <button className="btn btnBlock" onClick={() => void demoLogin()}>
          Продолжить в демо-режиме
        </button>
        <p className="modalNote">
          Демо-профиль сразу получает 5 000 ₽ виртуальных кредитов. Реальных платежей и выводов в демо нет — это нужно
          для проверки механики.
        </p>
      </div>
    </Overlay>
  );
}

function SteamGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11.98 1.5C6.5 1.5 2.03 5.8 1.53 11.23l5.34 2.21a3.27 3.27 0 0 1 1.86-.58h.17l2.38-3.45v-.05a4.36 4.36 0 1 1 4.36 4.36h-.1l-3.4 2.43v.14a3.28 3.28 0 0 1-6.5.62L1.9 15.6A10.5 10.5 0 1 0 11.98 1.5Zm-4.6 15.9-1.22-.5a2.46 2.46 0 0 0 4.53-1.96 2.46 2.46 0 0 0-3.23-1.33l1.26.52a1.81 1.81 0 1 1-1.34 3.27Zm11.02-7.03a2.9 2.9 0 1 0-5.8 0 2.9 2.9 0 0 0 5.8 0Zm-5.07 0a2.18 2.18 0 1 1 4.36 0 2.18 2.18 0 0 1-4.36 0Z" />
    </svg>
  );
}

function DepositModal() {
  const { depositOpen, setDepositOpen, user, setUser, toast } = useApp();
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);

  if (!depositOpen) return null;

  const submit = async () => {
    if (!user) {
      setDepositOpen(false);
      toast('Сначала войдите в профиль', 'error');
      return;
    }
    setBusy(true);
    try {
      const data = await api.post<{ balance: number }>('/api/wallet/demo-topup', { amount });
      setUser({ ...user, balance: data.balance });
      toast(`Начислено ${money(amount)} ₽ демо-кредитов`, 'ok');
      setDepositOpen(false);
    } catch {
      toast('Не удалось начислить кредиты', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Overlay onClose={() => setDepositOpen(false)}>
      <div className="modalCard">
        <div className="modalHead">
          <div>
            <h2>Пополнение</h2>
            <p className="modalSub">В демо-сборке начисляем виртуальные кредиты без оплаты.</p>
          </div>
          <button className="closeBtn" onClick={() => setDepositOpen(false)} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <div className="amountRow">
          {[500, 1000, 2500, 5000].map((value) => (
            <button key={value} aria-pressed={amount === value} onClick={() => setAmount(value)}>
              {money(value)} ₽
            </button>
          ))}
        </div>

        <label className="field">
          <span>Сумма, ₽</span>
          <input
            type="number"
            min={100}
            max={50000}
            step={100}
            value={amount}
            onChange={(event) => setAmount(Math.min(50000, Math.max(0, Number(event.target.value))))}
          />
        </label>

        <button className="btn btnPrimary btnBlock" onClick={() => void submit()} disabled={busy || amount < 100}>
          {busy ? 'Начисляем…' : `Начислить ${money(amount)} ₽`}
        </button>
        <p className="modalNote">
          Эквайринг, СБП и крипта подключаются на этапе 4: сервер уже отдаёт события в единый кошелёк, платёжному
          провайдеру останется прислать подписанный вебхук.
        </p>
      </div>
    </Overlay>
  );
}

function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div className="toast" key={toast.id} data-kind={toast.kind} onClick={() => dismissToast(toast.id)}>
          {toast.text}
        </div>
      ))}
    </div>
  );
}

/* ─────────────────────────── роутинг ─────────────────────────── */

function Routes() {
  const path = usePath();
  const caseMatch = path.match(/^\/case\/([^/]+)$/);

  if (caseMatch) return <CasePage id={decodeURIComponent(caseMatch[1])} />;
  if (path === '/inventory') return <Inventory />;
  if (path === '/fair') return <Fair />;
  if (path === '/how') return <HowItWorks />;
  if (path === '/') return <Home />;

  return (
    <div className="container page">
      <div className="empty">
        <h2>Страница не нашлась</h2>
        <p>Такого адреса нет. Вернитесь в каталог кейсов — там всё на месте.</p>
        <button className="btn btnPrimary" onClick={() => navigate('/')}>
          В каталог
        </button>
      </div>
    </div>
  );
}

export function App() {
  return (
    <>
      <Header />
      <Ticker />
      <main id="main">
        <Routes />
      </main>
      <Footer />
      <TabBar />
      <AuthModal />
      <DepositModal />
      <Toasts />
    </>
  );
}
