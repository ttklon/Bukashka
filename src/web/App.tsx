import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Backpack, Bell, Boxes, ChevronDown, Crown, Flame, Gamepad2, Layers, LogIn, Plus, Search, Settings, ShieldCheck, Swords, Trophy, Volume2, VolumeX, X } from 'lucide-react';
import { Link, navigate, usePath } from './lib/router.tsx';
import { money, shortName, RARITY_TINT } from './lib/format.ts';
import { api, ApiError } from './lib/api.ts';
import { useApp } from './state.tsx';
import { Coins, DropGlyph } from './components/Coins.tsx';
import type { CaseSummary, Item, NotificationItem } from '../shared/types.ts';
import { computeTieredDepositBonus } from '../shared/promos.ts';
import { useCountUp } from './lib/useCountUp.ts';
import { getVolume, setVolume } from './lib/sound.ts';
import { LiveTicker } from './components/LiveTicker.tsx';
import { WalletMenu } from './components/WalletMenu.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Home } from './pages/Home.tsx';

/**
 * Тяжёлые страницы грузим отдельными чанками: на первом экране нужен только
 * каталог, а админка, честность и баттлы подтянутся по клику.
 */
const Support = lazy(() => import('./pages/Support.tsx').then((module) => ({ default: module.Support })));
const CasePage = lazy(() => import('./pages/CasePage.tsx').then((module) => ({ default: module.CasePage })));
const Inventory = lazy(() => import('./pages/Inventory.tsx').then((module) => ({ default: module.Inventory })));
const Profile = lazy(() => import('./pages/Profile.tsx').then((module) => ({ default: module.Profile })));
const PublicProfile = lazy(() => import('./pages/PublicProfile.tsx').then((module) => ({ default: module.PublicProfile })));
const Status = lazy(() => import('./pages/Status.tsx').then((module) => ({ default: module.Status })));
const Fair = lazy(() => import('./pages/Fair.tsx').then((module) => ({ default: module.Fair })));
const HowItWorks = lazy(() => import('./pages/HowItWorks.tsx').then((module) => ({ default: module.HowItWorks })));
const Upgrade = lazy(() => import('./pages/Upgrade.tsx').then((module) => ({ default: module.Upgrade })));
const Bonus = lazy(() => import('./pages/Bonus.tsx').then((module) => ({ default: module.Bonus })));
const Rewards = lazy(() => import('./pages/Rewards.tsx').then((module) => ({ default: module.Rewards })));
const Vip = lazy(() => import('./pages/Vip.tsx').then((module) => ({ default: module.Vip })));
const Partners = lazy(() => import('./pages/Partners.tsx').then((module) => ({ default: module.Partners })));
const DailyCase = lazy(() => import('./pages/DailyCase.tsx').then((module) => ({ default: module.DailyCase })));
const Streamers = lazy(() => import('./pages/Streamers.tsx').then((module) => ({ default: module.Streamers })));
const StreamOverlayPage = lazy(() => import('./pages/Overlay.tsx').then((module) => ({ default: module.Overlay })));
const Admin = lazy(() => import('./pages/Admin.tsx').then((module) => ({ default: module.Admin })));
const Deposit = lazy(() => import('./pages/Deposit.tsx').then((module) => ({ default: module.Deposit })));
const Legal = lazy(() => import('./pages/Legal.tsx').then((module) => ({ default: module.Legal })));
const Policy = lazy(() => import('./pages/Policies.tsx').then((module) => ({ default: module.Policy })));
const Contract = lazy(() => import('./pages/Contract.tsx').then((module) => ({ default: module.Contract })));
const Battles = lazy(() => import('./pages/Battles.tsx').then((module) => ({ default: module.Battles })));
const Drop = lazy(() => import('./pages/Drop.tsx').then((module) => ({ default: module.Drop })));
const Battle = lazy(() => import('./pages/Battle.tsx').then((module) => ({ default: module.Battle })));
const Top = lazy(() => import('./pages/Top.tsx').then((module) => ({ default: module.Top })));
const Race = lazy(() => import('./pages/Race.tsx').then((module) => ({ default: module.Race })));
const Mines = lazy(() => import('./pages/Mines.tsx').then((module) => ({ default: module.Mines })));
const Plinko = lazy(() => import('./pages/Plinko.tsx').then((module) => ({ default: module.Plinko })));
const Dice = lazy(() => import('./pages/Dice.tsx').then((module) => ({ default: module.Dice })));
const Crash = lazy(() => import('./pages/Crash.tsx').then((module) => ({ default: module.Crash })));
const Wheel = lazy(() => import('./pages/Wheel.tsx').then((module) => ({ default: module.Wheel })));
const Games = lazy(() => import('./pages/Games.tsx').then((module) => ({ default: module.Games })));
const Changer = lazy(() => import('./pages/Changer.tsx').then((module) => ({ default: module.Changer })));
const EventPass = lazy(() => import('./pages/EventPass.tsx').then((module) => ({ default: module.EventPass })));
const Guides = lazy(() => import('./pages/Guides.tsx').then((module) => ({ default: module.Guides })));
const GuidePage = lazy(() => import('./pages/GuidePage.tsx').then((module) => ({ default: module.GuidePage })));

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();
}

/* ─────────────────────────── верхняя панель ─────────────────────────── */

function Header() {
  const { user, muted, toggleMuted, setAuthOpen, setDepositOpen, setSettingsOpen } = useApp();
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const balance = useCountUp(user?.balance ?? 0);
  const path = usePath();
  const isActive = (to: string) => (to === '/' ? path === '/' || path.startsWith('/case/') : path === to);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.closest('input, textarea, select, [contenteditable="true"]');
      if ((event.key === 'k' || event.key === 'K') && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setSearchOpen(true);
      } else if (event.key === '/' && !typing) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setMoreOpen(false);
    setWalletOpen(false);
  }, [path]);

  useEffect(() => {
    if (!moreOpen) return;
    const close = (event: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) setMoreOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [moreOpen]);

  const secondaryPaths = [
    { to: '/event', label: 'Операция АРЕНА', group: 'Играть' },
    { to: '/daily', label: 'Ежедневный сейф', group: 'Играть' },
    { to: '/race', label: 'Дроп-Спринт и гонка', group: 'Играть' },
    { to: '/games', label: 'Быстрые режимы', group: 'Играть' },
    { to: '/rewards', label: 'Награды и квесты', group: 'Играть' },
    { to: '/vip', label: 'VIP-клуб', group: 'Играть' },
    { to: '/partners', label: 'Партнёрам', group: 'Заработать' },
    { to: '/stream', label: 'Стримерам', group: 'Заработать' },
    { to: '/top', label: 'Топ дропов', group: 'Смотреть' },
    { to: '/inventory', label: 'Склад скинов', group: 'Смотреть' },
    { to: '/fair', label: 'Проверка Provably Fair', group: 'Смотреть' },
    { to: '/guides', label: 'База скинов CS2', group: 'Смотреть' },
    { to: '/support', label: 'Поддержка 24/7', group: 'Помощь' },
  ];

  return (
    <header className="siteHeader">
      <div className="container headerRow">
        <Link className="wordmark" to="/" aria-label="BUBS DROP — на главную">
          <span className="bolt" aria-hidden="true">
            <DropGlyph size={17} />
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
          <Link className="navLink" to="/battles" aria-current={isActive('/battles') ? 'page' : undefined}>
            Баттлы
          </Link>
          <Link className="navLink" to="/upgrade" aria-current={isActive('/upgrade') ? 'page' : undefined}>
            Апгрейд
          </Link>
          <Link className="navLink" to="/contract" aria-current={isActive('/contract') ? 'page' : undefined}>
            Контракты
          </Link>
          <Link className="navLink" to="/changer" aria-current={isActive('/changer') ? 'page' : undefined}>
            Обменник
          </Link>
          <Link className="navLink" to="/bonus" aria-current={isActive('/bonus') ? 'page' : undefined}>
            Бонусы
          </Link>
          <div className="navMore" ref={moreRef}>
            <button
              type="button"
              className="navLink navMoreButton"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              aria-current={secondaryPaths.some((item) => isActive(item.to)) ? 'page' : undefined}
              onClick={() => setMoreOpen((open) => !open)}
            >
              Ещё <ChevronDown size={14} aria-hidden="true" className={moreOpen ? 'isOpen' : ''} />
            </button>
            {moreOpen && (
              <div className="navMenu" role="menu" aria-label="Ещё разделы">
                {secondaryPaths.map((item, index) => (
                  <span key={item.to} className={item.group !== secondaryPaths[index - 1]?.group ? 'navMenuGroup' : undefined}>
                    {item.group !== secondaryPaths[index - 1]?.group && <small>{item.group}</small>}
                    <Link
                      role="menuitem"
                      className="navMenuItem"
                      to={item.to}
                      aria-current={isActive(item.to) ? 'page' : undefined}
                      onClick={() => setMoreOpen(false)}
                    >
                      {item.label}
                    </Link>
                  </span>
                ))}
              </div>
            )}
          </div>
        </nav>

        <div className="headerActions">
          {user ? (
            <>
              {user.steamId === 'dev-preview-owner' && (
                <Link
                  to="/admin"
                  className="vipHeaderChip"
                  title="Кабинет владельца: касса, P&L, пресеты RTP и пул выдачи"
                  style={{ ['--vip-accent' as string]: '#c8ff2e' }}
                >
                  <span>Касса P&L</span>
                </Link>
              )}
              {user.vip && user.vip.tier.id !== 'starter' && (
                <Link
                  to="/vip"
                  className="vipHeaderChip"
                  title={
                    user.vip.next
                      ? `VIP ${user.vip.tier.name}: до ${user.vip.next.name} — ${money(user.vip.toNext)}`
                      : `VIP ${user.vip.tier.name}: максимальный статус`
                  }
                  style={{ ['--vip-accent' as string]: user.vip.tier.color }}
                >
                  <Crown size={12} aria-hidden="true" />
                  <span>{user.vip.tier.name}</span>
                </Link>
              )}
              <div className="headerWallet" onMouseDown={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  className={`headerBalance${walletOpen ? ' isOpen' : ''}`}
                  title="Кошелёк: баланс, склад скинов и промокоды"
                  aria-haspopup="dialog"
                  aria-expanded={walletOpen}
                  onClick={() => setWalletOpen((value) => !value)}
                >
                  {money(balance)} ₽
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
                <WalletMenu open={walletOpen} onClose={() => setWalletOpen(false)} />
              </div>
              <button className="btn btnGreen btnSm headerDeposit" onClick={() => setDepositOpen(true)}>
                <Plus size={14} />
                Пополнить
              </button>
              <Link to="/inventory" className="iconBtn" aria-label="Склад скинов" title="Склад скинов">
                <Backpack size={17} />
              </Link>
              <button className="iconBtn searchBtn" onClick={() => setSearchOpen(true)} aria-label="Поиск (Ctrl+K)">
                <Search size={17} />
              </button>
              <NotificationBell />
              <button className="iconBtn" onClick={() => setSettingsOpen(true)} aria-label="Настройки и звук" title="Настройки и звук">
                <Settings size={16} />
              </button>
              <Link to="/profile" className="iconBtn" aria-label={`Профиль ${user.name}`} title={`Профиль ${user.name}`}>
                <span className={`avatarDot${user.avatar ? ' avatarDotImage' : ''}`} aria-hidden="true">
                  {user.avatar ? (
                    <img loading="lazy" decoding="async" src={user.avatar} alt="" referrerPolicy="no-referrer" />
                  ) : (
                    initials(user.name) || 'B'
                  )}
                </span>
              </Link>
            </>
          ) : (
            <>
              <button className="iconBtn searchBtn" onClick={() => setSearchOpen(true)} aria-label="Поиск (Ctrl+K)">
                <Search size={17} />
              </button>
              <button
                className="iconBtn"
                onClick={toggleMuted}
                aria-pressed={!muted}
                aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                title={muted ? 'Включить звук' : 'Выключить звук'}
              >
                {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              <button className="btn btnGreen btnSm" onClick={() => setAuthOpen(true)}>
                <LogIn size={15} />
                Войти
              </button>
            </>
          )}
        </div>
      </div>
      {searchOpen && <SearchOverlay onClose={() => setSearchOpen(false)} />}
    </header>
  );
}

function SearchOverlay({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const clean = query.trim();
    if (clean.length < 2) {
      setCases([]);
      setItems([]);
      return;
    }
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      Promise.all([
        api.get<{ cases: CaseSummary[] }>(`/api/cases?q=${encodeURIComponent(clean)}`),
        api.get<{ items: Item[] }>(`/api/items?q=${encodeURIComponent(clean)}&limit=6`),
      ])
        .then(([caseData, itemData]) => {
          if (!alive) return;
          setCases(caseData.cases.slice(0, 6));
          setItems(itemData.items.slice(0, 6));
        })
        .catch(() => undefined)
        .finally(() => alive && setLoading(false));
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <div
      className="searchOverlay"
      role="dialog"
      aria-modal="true"
      aria-label="Поиск"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="searchPanel">
        <div className="searchInputRow">
          <Search size={17} aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Кейс или скин: AK-47, Kilowatt, нож…"
            aria-label="Поисковый запрос"
          />
          <button className="closeBtn" onClick={onClose} aria-label="Закрыть поиск">
            <X size={16} />
          </button>
        </div>

        {query.trim().length < 2 ? (
          <p className="searchHint">Минимум два символа. Enter открывает первый результат, Esc закрывает.</p>
        ) : loading && cases.length === 0 && items.length === 0 ? (
          <p className="searchHint">Ищем…</p>
        ) : cases.length === 0 && items.length === 0 ? (
          <p className="searchHint">Ничего не нашлось. Попробуйте «AK», «нож» или название кейса.</p>
        ) : (
          <div className="searchResults">
            {cases.length > 0 && (
              <div className="searchGroup">
                <span className="searchGroupTitle">Кейсы</span>
                {cases.map((entry) => (
                  <button key={entry.id} className="searchRow" onClick={() => go(`/case/${entry.id}`)}>
                    <img src={entry.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span>{entry.name}</span>
                    <b>
                      <DropGlyph size={10} /> {money(entry.price)}
                    </b>
                  </button>
                ))}
              </div>
            )}
            {items.length > 0 && (
              <div className="searchGroup">
                <span className="searchGroupTitle">Скины для апгрейда</span>
                {items.map((entry) => (
                  <button
                    key={entry.id}
                    className="searchRow"
                    onClick={() => go(`/upgrade?target=${encodeURIComponent(entry.id)}`)}
                  >
                    <img
                      src={entry.image}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      style={{ ['--tier' as string]: RARITY_TINT[entry.rarity] }}
                    />
                    <span>{shortName(entry.name)}</span>
                    <b>
                      <DropGlyph size={10} /> {money(entry.price)}
                    </b>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function NotificationBell() {
  const { user } = useApp();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) {
      setItems([]);
      setUnread(0);
      return;
    }
    let alive = true;
    const load = () => {
      void api
        .get<{ notifications: NotificationItem[]; unread: number }>('/api/notifications')
        .then((data) => {
          if (!alive) return;
          setItems(data.notifications);
          setUnread(data.unread);
        })
        .catch(() => undefined);
    };
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [user]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest('.bellWrap')) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!user) return null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unread > 0) {
      void api.post('/api/notifications/read').then(() => {
        setUnread(0);
        setItems((list) => list.map((item) => ({ ...item, read: true })));
      });
    }
  };

  return (
    <div className="bellWrap">
      <button className="iconBtn bellBtn" onClick={toggle} aria-label={unread ? `Уведомления, ${unread} новых` : 'Уведомления'} aria-expanded={open}>
        <Bell size={17} />
        {unread > 0 && <i className="bellDot" aria-hidden="true" />}
      </button>
      {open && (
        <div className="bellPanel" role="dialog" aria-label="Уведомления">
          <div className="bellHead">
            <b>Уведомления</b>
            <span>{items.length === 0 ? 'пока пусто' : `всего ${items.length}`}</span>
          </div>
          {items.length === 0 ? (
            <p className="bellEmpty">Здесь появятся пополнения, выводы и ответы поддержки.</p>
          ) : (
            <ul className="bellList">
              {items.slice(0, 12).map((item) => (
                <li className={`bellRow${item.read ? '' : ' isNew'}`} key={item.id}>
                  <span className={`bellKind kind-${item.kind}`} aria-hidden="true" />
                  <div>
                    <b>{item.title}</b>
                    {item.body && <span>{item.body}</span>}
                    <em>
                      {new Date(item.at).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </em>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── мобильные табы ─────────────────────────── */

function TabBar() {
  const path = usePath();
  const items = [
    { to: '/', label: 'Кейсы', icon: <Boxes size={18} /> },
    { to: '/games', label: 'Игры', icon: <Gamepad2 size={18} /> },
    { to: '/battles', label: 'Баттлы', icon: <Swords size={18} /> },
    { to: '/inventory', label: 'Склад', icon: <Backpack size={18} /> },
    { to: '/profile', label: 'Профиль', icon: <Trophy size={18} /> },
  ];
  return (
    <nav className="tabbar" aria-label="Навигация по разделам">
      {items.map((item) => (
        <Link key={item.to} className="tab" to={item.to} aria-current={path === item.to ? 'page' : undefined}>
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
                <DropGlyph size={17} />
              </span>
              <span>
                BUBS<em>DROP</em>
              </span>
            </Link>
            <p>
              Платформа открытия редких коллекций Counter-Strike 2: синхронные баттлы, точный апгрейд скинов, обменник без
              рандома и прямой вывод предметов в инвентарь Steam.
            </p>
          </div>
          <div className="footerCols">
            <nav aria-label="Каталог">
              <span>Каталог</span>
              <Link to="/">Все кейсы</Link>
              <Link to="/battles">Баттлы с ботами</Link>
              <Link to="/upgrade">Апгрейд</Link>
              <Link to="/changer">Обменник скинов</Link>
              <Link to="/contract">Контракты</Link>
              <Link to="/mines">Мины</Link>
              <Link to="/plinko">Плинко</Link>
              <Link to="/dice">Кости</Link>
              <Link to="/crash">Краш</Link>
              <Link to="/top">Топ дропов</Link>
              <Link to="/bonus">Бонусы</Link>
              <Link to="/vip">VIP-клуб</Link>
              <Link to="/fair">Проверка честности</Link>
              <Link to="/guides">Гайды</Link>
            </nav>
            <nav aria-label="Аккаунт">
              <span>Аккаунт</span>
              <Link to="/profile">Профиль и достижения</Link>
              <Link to="/inventory">Инвентарь</Link>
              <Link to="/deposit">Пополнение</Link>
              <Link to="/daily">Кейс дня</Link>
              <Link to="/partners">Партнёрам</Link>
              <Link to="/stream">Стримерам</Link>
              <Link to="/fair">Проверка честности</Link>
              <Link to="/terms">Соглашение</Link>
              <Link to="/privacy">Конфиденциальность</Link>
              <Link to="/refunds">Платежи и выводы</Link>
              <Link to="/legal">Регламенты</Link>
              <Link to="/status">Статус узлов</Link>
              <Link to="/support">Поддержка 24/7</Link>
            </nav>
          </div>
        </div>
        <div className="legal">
          <span className="ageBadge" aria-label="Только для совершеннолетних">
            18+
          </span>
          <span>
            Независимая платформа открытия коллекций CS2, не аффилирована с Valve Corporation. Counter-Strike 2 и Steam —
            зарегистрированные товарные знаки Valve Corporation.
          </span>
          <Link to="/legal">Правила платформы</Link>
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
  const { authOpen, setAuthOpen, devLogin, devLoginAvailable } = useApp();
  const [ageConfirmed, setAgeConfirmed] = useState(true);
  const [steamLoginAvailable, setSteamLoginAvailable] = useState(true);

  useEffect(() => {
    if (!authOpen) return;
    void api
      .get<{ steam: { login: boolean } }>('/api/stats')
      .then((data) => setSteamLoginAvailable(data.steam.login))
      .catch(() => undefined);
  }, [authOpen]);
  if (!authOpen) return null;

  const handleSteamClick = () => {
    if (steamLoginAvailable) {
      window.location.href = '/auth/steam';
      return;
    }
    if (devLoginAvailable) {
      void devLogin();
    }
  };

  return (
    <Overlay onClose={() => setAuthOpen(false)}>
      <div className="modalCard">
        <div className="modalHead">
          <div>
            <h2>Вход в BUBS DROP</h2>
            <p className="modalSub">Авторизуйтесь для сохранения счёта, склада скинов и вывода в Steam.</p>
          </div>
          <button className="closeBtn" onClick={() => setAuthOpen(false)} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <button
          className="btn btnPrimary btnBlock"
          onClick={handleSteamClick}
          disabled={!ageConfirmed || (!steamLoginAvailable && !devLoginAvailable)}
        >
          <SteamGlyph />
          Войти через Steam
        </button>
        <p className="modalNote">
          Официальная авторизация через Steam OpenID — пароль аккаунта не запрашивается и не передаётся сайту.
        </p>

        {devLoginAvailable && (
          <>
            <div className="divider">мгновенный вход</div>
            <button className="btn btnGreen btnBlock" onClick={() => void devLogin()} disabled={!ageConfirmed}>
              Войти в 1 клик (профиль игрока)
            </button>
          </>
        )}

        <label className="ageGate">
          <input
            type="checkbox"
            checked={ageConfirmed}
            onChange={(event) => setAgeConfirmed(event.target.checked)}
          />
          <span>
            Мне 18+, я принимаю <Link to="/legal" onClick={() => setAuthOpen(false)}>правила сервиса</Link>.
          </span>
        </label>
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
  const { depositOpen, setDepositOpen, devLoginAvailable, refresh, toast, user, setAuthOpen } = useApp();
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [publicPromos, setPublicPromos] = useState<{ code: string; percent: number; minDeposit: number; freeDrumSpin: boolean }[]>([]);

  useEffect(() => {
    if (!depositOpen) return;
    void api
      .get<{ promos: { code: string; percent: number; minDeposit: number; freeDrumSpin: boolean }[] }>('/api/bonus/public-promos')
      .then((res) => setPublicPromos(res.promos ?? []))
      .catch(() => undefined);
  }, [depositOpen]);

  if (!depositOpen) return null;

  const activeCoupon =
    user?.activeDepositCoupon && new Date(user.activeDepositCoupon.expiresAt).getTime() > Date.now()
      ? user.activeDepositCoupon
      : null;

  const applyModalPromo = async (raw?: string) => {
    if (!user) {
      setDepositOpen(false);
      setAuthOpen(true);
      return;
    }
    const clean = (raw ?? promoInput).trim().toUpperCase();
    if (!clean || promoBusy) return;
    setPromoBusy(true);
    try {
      const res = await api.post<{
        kind?: 'balance' | 'deposit_percent';
        amount: number;
        percent?: number;
        freeDrumSpin?: boolean;
        code: string;
      }>('/api/bonus/promo', { code: clean });
      setPromoInput('');
      await refresh();
      if (res.kind === 'deposit_percent') {
        toast(
          `Промокод ${res.code} активирован: +${res.percent}% к пополнению${res.freeDrumSpin ? ' + бесплатный спин Барабана!' : '!'}`,
          'ok',
        );
      } else {
        toast(`Промокод ${res.code}: +${money(res.amount)} ₽ на баланс`, 'ok');
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Промокод не подошёл', 'error');
    } finally {
      setPromoBusy(false);
    }
  };

  const goToDeposit = async () => {
    if (devLoginAvailable) {
      if (!user) {
        setDepositOpen(false);
        setAuthOpen(true);
        return;
      }
      setBusy(true);
      try {
        const demo = await api.post<{ amount: number; bonus: number }>('/api/wallet/demo-topup', { amount });
        await refresh();
        setDepositOpen(false);
        toast(
          demo.bonus > 0
            ? `Баланс пополнен на ${money(demo.amount)} + бонус ${money(demo.bonus)}`
            : `Баланс пополнен на ${money(demo.amount)}`,
          'ok',
        );
        return;
      } catch {
        /* если включена живая касса — переходим на полную страницу */
      } finally {
        setBusy(false);
      }
    }
    setDepositOpen(false);
    navigate(`/deposit?amount=${amount}`);
  };

  const tieredQuote = activeCoupon
    ? computeTieredDepositBonus(amount, activeCoupon.percent, 2500)
    : null;
  const bonusExtra = tieredQuote ? tieredQuote.bonusRub : 0;

  return (
    <Overlay onClose={() => setDepositOpen(false)}>
      <div className="modalCard modalWide">
        <div className="modalHead">
          <div>
            <h2>Пополнение счёта</h2>
            <p className="modalSub">Мгновенное зачисление + применение активных промокодов и купонов Барабана.</p>
          </div>
          <button className="closeBtn" onClick={() => setDepositOpen(false)} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <div className="depositGrid">
          <div>
            <label className="field">
              <span>Сумма пополнения, ₽</span>
              <input
                type="number"
                min={100}
                max={50000}
                step={100}
                value={amount}
                onChange={(event) => setAmount(Math.min(50000, Math.max(0, Number(event.target.value))))}
              />
            </label>
            <div className="amountRow">
              {[500, 1000, 2500, 5000].map((value) => (
                <button key={value} aria-pressed={amount === value} onClick={() => setAmount(value)}>
                  {money(value)} ₽
                </button>
              ))}
            </div>

            <div className="depositPromoInline" style={{ marginTop: 10 }}>
              <input
                type="text"
                placeholder="Промокод (ARENA15 / START20)"
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                maxLength={24}
                onKeyDown={(e) => e.key === 'Enter' && void applyModalPromo()}
              />
              <button
                type="button"
                className="btn btnSm"
                disabled={promoBusy || !promoInput.trim()}
                onClick={() => void applyModalPromo()}
              >
                {promoBusy ? '…' : 'Применить'}
              </button>
            </div>

            {publicPromos.length > 0 && (
              <div className="promoQuickChips">
                {publicPromos
                  .filter((p) => !(user?.promos ?? []).includes(p.code))
                  .map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      className="promoQuickChip"
                      disabled={promoBusy}
                      onClick={() => void applyModalPromo(p.code)}
                    >
                      <b>{p.code}</b> +{p.percent}%{p.freeDrumSpin ? ' + Барабан' : ''}
                    </button>
                  ))}
              </div>
            )}

            <div className="convertLine">
              <span>К оплате: {money(amount)} ₽</span>
              <span aria-hidden="true">→</span>
              <b>К зачислению: {money(amount + bonusExtra)} ₽</b>
            </div>
            {tieredQuote && (
              <div className="depositTierLadder" style={{ marginBottom: 10 }}>
                <p className="modalNote" style={{ color: 'var(--mint)', fontWeight: 700, marginBottom: 4 }}>
                  Активен буст +{tieredQuote.effectivePercent}% (+{money(bonusExtra)} ₽
                  {tieredQuote.grantsFreeDrumSpin ? ' + бесплатный спин Барабана' : ''})!
                </p>
                {tieredQuote.nextTierThresholdRub && (
                  <button
                    type="button"
                    className="promoQuickChip"
                    onClick={() => setAmount(tieredQuote.nextTierThresholdRub!)}
                  >
                    От {money(tieredQuote.nextTierThresholdRub)} ₽ — буст вырастет до +
                    {Math.min(25, tieredQuote.basePercent + tieredQuote.nextTierExtraPercent)}%
                    {tieredQuote.nextTierThresholdRub >= 3000 ? ' + Барабан' : ''} →
                  </button>
                )}
              </div>
            )}
            <button className="btn btnGreen btnBlock" onClick={() => void goToDeposit()} disabled={busy || amount < 100}>
              {busy
                ? 'Зачисляем…'
                : devLoginAvailable
                  ? `Пополнить баланс на ${money(amount + bonusExtra)} ₽`
                  : `Перейти к оплате ${money(amount)} ₽`}
            </button>
            <p className="modalNote">
              Пополнение скинами из Steam доступно в{' '}
              <Link
                to="/deposit"
                onClick={() => setDepositOpen(false)}
                style={{ textDecoration: 'underline', textUnderlineOffset: '2px' }}
              >
                разделе Кассы
              </Link>
              .
            </p>
          </div>
          <div className="methods">
            <span className="methodsTitle">Способы оплаты</span>
            {[
              ['Карта РФ / СБП', '0% комиссии'],
              ['USDT TRC-20', 'Crypto Pay'],
              ['Скины CS2', 'из Steam'],
            ].map(([method, channel]) => (
              <span className="methodChip" key={method}>
                {method}
                <em>{channel}</em>
              </span>
            ))}
          </div>
        </div>
      </div>
    </Overlay>
  );
}

function SettingsModal() {
  const { settingsOpen, setSettingsOpen, muted, toggleMuted, reduceMotion, toggleReduceMotion, user, setUser, toast } =
    useApp();
  const [volume, setVolumeState] = useState(() => Math.round(getVolume() * 100));
  const [sessionBusy, setSessionBusy] = useState(false);

  const logoutEverywhere = async () => {
    setSessionBusy(true);
    try {
      const result = await api.post<{ dropped: number }>('/api/me/logout-all', {});
      setUser(null);
      setSettingsOpen(false);
      toast(`Сессии закрыты: ${result.dropped}`, 'ok');
    } catch {
      toast('Не получилось закрыть сессии', 'error');
    } finally {
      setSessionBusy(false);
    }
  };

  if (!settingsOpen) return null;
  return (
    <Overlay onClose={() => setSettingsOpen(false)}>
      <div className="modalCard">
        <div className="modalHead">
          <div>
            <h2>Настройки</h2>
            <p className="modalSub">Звук, движение и язык. Сохраняются в этом браузере.</p>
          </div>
          <button className="closeBtn" onClick={() => setSettingsOpen(false)} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <div className="settingsRow">
          <span>Звук рулетки</span>
          <button className="switch" aria-pressed={!muted} onClick={toggleMuted}>
            <span />
          </button>
        </div>
        <div className="settingsRow settingsVolume">
          <span>Громкость</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={volume}
            aria-label="Громкость звука"
            onChange={(event) => {
              const next = Number(event.target.value);
              setVolumeState(next);
              setVolume(next / 100);
            }}
          />
          <b>{volume}%</b>
        </div>
        <div className="settingsRow">
          <span>Меньше движения</span>
          <button className="switch" aria-pressed={reduceMotion} onClick={toggleReduceMotion}>
            <span />
          </button>
        </div>
        <div className="settingsRow">
          <span>Язык</span>
          <span className="settingsStatic">Русский</span>
        </div>
        {user && (
          <div className="settingsRow">
            <span>Вход на других устройствах</span>
            <button className="btn btnSm" onClick={() => void logoutEverywhere()} disabled={sessionBusy}>
              {sessionBusy ? 'Закрываем…' : 'Выйти везде'}
            </button>
          </div>
        )}
        <p className="modalNote">
          «Меньше движения» отключает анимации рулетки, ленты и переходов. Если в системе включено
          ограничение движения, сайт учтёт его при первом визите; выбор здесь всегда главнее.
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
  const dropMatch = path.match(/^\/drop\/([^/]+)$/);
  const battleMatch = path.match(/^\/battle\/([^/]+)$/);
  const publicProfileMatch = path.match(/^\/u\/([^/]+)$/);

  if (caseMatch) return <CasePage id={decodeURIComponent(caseMatch[1])} />;
  if (dropMatch) return <Drop id={decodeURIComponent(dropMatch[1])} />;
  if (battleMatch) return <Battle id={decodeURIComponent(battleMatch[1])} />;
  if (publicProfileMatch) return <PublicProfile id={decodeURIComponent(publicProfileMatch[1])} />;
  if (path === '/games') return <Games />;
  if (path === '/changer') return <Changer />;
  if (path === '/event') return <EventPass />;
  if (path === '/upgrade') return <Upgrade />;
  if (path === '/mines') return <Mines />;
  if (path === '/plinko') return <Plinko />;
  if (path === '/dice') return <Dice />;
  if (path === '/crash') return <Crash />;
  if (path === '/wheel') return <Wheel />;
  if (path === '/contract') return <Contract />;
  if (path === '/battles') return <Battles />;
  if (path === '/top') return <Top />;
  if (path === '/race') return <Race />;
  if (path === '/bonus') return <Bonus />;
  if (path === '/rewards') return <Rewards />;
  if (path === '/vip') return <Vip />;
  if (path === '/partners') return <Partners />;
  if (path === '/stream') return <Streamers />;
  if (path === '/daily') return <DailyCase />;
  if (path === '/admin') return <Admin />;
  if (path === '/deposit') return <Deposit />;
  if (path === '/legal') return <Legal />;
  if (path === '/terms') return <Policy kind="terms" />;
  if (path === '/privacy') return <Policy kind="privacy" />;
  if (path === '/refunds') return <Policy kind="refunds" />;
  if (path === '/inventory') return <Inventory />;
  if (path === '/profile') return <Profile />;
  if (path === '/status') return <Status />;
  if (path === '/support') return <Support />;
  if (path === '/fair') return <Fair />;
  if (path === '/how') return <HowItWorks />;
  if (path === '/guides') return <Guides />;
  if (path.startsWith('/guides/')) return <GuidePage />;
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

/** Один раз на профиль: без ответа нельзя ни играть, ни пополнять. */
function AgeGate() {
  const { user, refresh, setUser, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!user || user.ageConfirmedAt) return null;

  const answer = async (adult: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await api.post<{ ok: boolean; adult: boolean; ageConfirmedAt?: string }>('/api/me/age', { adult });
      if (adult) {
        // Не ждём повторного /api/me: модалка должна закрыться сразу после ответа сервера.
        setUser({ ...user, ageConfirmedAt: data.ageConfirmedAt ?? new Date().toISOString() });
      }
      await refresh();
      if (!adult) toast('Вход закрыт: играть и пополнять можно только с 18 лет', 'info');
    } catch (failure) {
      // Тост может оказаться под оверлеем, поэтому ошибку показываем прямо в карточке.
      setError(failure instanceof ApiError ? failure.message : 'Не получилось сохранить ответ — попробуйте ещё раз');
      toast('Не получилось сохранить ответ — попробуйте ещё раз', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay ageGateOverlay" role="dialog" aria-modal="true" aria-labelledby="ageGateTitle">
      <div className="modalCard ageGateCard">
        <span className="ageGateMark" aria-hidden="true">
          18+
        </span>
        <h2 id="ageGateTitle">Подтвердите возраст 18+</h2>
        <p>Доступ к открытию кейсов, апгрейду и баттлам CS2 открыт для совершеннолетних игроков.</p>
        <div className="ageGateActions">
          <button type="button" className="btn btnGreen" onClick={() => void answer(true)} disabled={busy}>
            {busy ? 'Входим…' : 'Мне есть 18 — войти'}
          </button>
          <button type="button" className="btn" onClick={() => void answer(false)} disabled={busy}>
            Выйти
          </button>
        </div>
        {error && (
          <p className="modalNote ageGateError" role="alert">
            {error}
          </p>
        )}
        <p className="modalNote">
          Пользовательское соглашение — в разделе <Link to="/legal">правил платформы</Link>.
        </p>
      </div>
    </div>
  );
}

export function App() {
  const { user, toast } = useApp();
  const path = usePath();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const auth = params.get('auth');
    if (!auth) return;
    if (auth === 'failed') toast('Steam не подтвердил вход. Попробуйте ещё раз.', 'error');
    if (auth === 'unreachable') toast('Steam не ответил. Это на их стороне — повторите через минуту.', 'error');
    params.delete('auth');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, [toast]);
  // Оверлей живёт без шапки, футера и возрастного окна: это сцена OBS, а не сайт.
  if (path === '/overlay') {
    return (
      <Suspense fallback={<div className="streamOverlay" aria-hidden="true" />}>
        <StreamOverlayPage />
      </Suspense>
    );
  }
  return (
    <div className="appShell appShellUnified">
      <div className="appColumn">
        <LiveTicker />
        <Header />
        <main id="main">
          {user?.blocked && (
            <div className="container">
              <div className="noticeBar blockedBar" role="status">
                <span>
                  Аккаунт заблокирован: открытие кейсов и апгрейд недоступны. Если это ошибка — напишите в поддержку,
                  указав id профиля.
                </span>
                <span className="blockedId">{user.id.slice(0, 8)}</span>
              </div>
            </div>
          )}
          <Suspense
            fallback={
              <div className="container page routeLoading" aria-busy="true" aria-live="polite">
                <span className="visually-hidden">Загружаем страницу…</span>
                <div className="routeLoadingSkeleton" />
                <div className="routeLoadingSkeleton" />
                <div className="routeLoadingSkeleton" />
              </div>
            }
          >
            <ErrorBoundary>
              <Routes />
            </ErrorBoundary>
          </Suspense>
        </main>
        <Footer />
      </div>
      <TabBar />
      <AuthModal />
      <DepositModal />
      <AgeGate />
      <SettingsModal />
      <Toasts />
    </div>
  );
}
