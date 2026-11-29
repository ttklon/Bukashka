import { useMemo, useState } from 'react';
import { Check, LogIn, PackageOpen, Plus, Wallet } from 'lucide-react';
import type { HistoryEntry } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_RU, RARITY_TINT, shortName, WEAR_RU, floatText } from '../lib/format.ts';
import { Coins } from '../components/Coins.tsx';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';

const WEAR_CODE: Record<string, string> = {
  'Factory New': 'FN',
  'Minimal Wear': 'MW',
  'Field-Tested': 'FT',
  'Well-Worn': 'WW',
  'Battle-Scarred': 'BS',
};
const wearCode = (wear: string) => WEAR_CODE[wear] ?? wear.slice(0, 2).toUpperCase();

type Tab = 'all' | HistoryEntry['kind'];

const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'Всё' },
  { id: 'open', label: 'Кейсы' },
  { id: 'upgrade', label: 'Апгрейды' },
  { id: 'sale', label: 'Продажи' },
  { id: 'bonus', label: 'Бонусы' },
];

const KIND_LABEL: Record<HistoryEntry['kind'], string> = {
  open: 'кейс',
  upgrade: 'апгрейд',
  sale: 'продажа',
  bonus: 'бонус',
};

function when(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function Inventory() {
  const { user, loading, setUser, setAuthOpen, toast, setDepositOpen, refresh } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [tradeUrl, setTradeUrl] = useState('');
  const [tradeBusy, setTradeBusy] = useState(false);
  const [tradeSaved, setTradeSaved] = useState(false);

  const totals = useMemo(() => {
    const items = user?.inventory ?? [];
    return {
      count: items.length,
      value: items.reduce((sum, entry) => sum + entry.item.price, 0),
      best: items.reduce((best, entry) => Math.max(best, entry.item.price), 0),
    };
  }, [user]);

  const history = useMemo(() => {
    const entries = user?.history ?? [];
    return tab === 'all' ? entries : entries.filter((entry) => entry.kind === tab);
  }, [user, tab]);

  if (loading) {
    return (
      <div className="container page">
        <div className="skeletonRow" style={{ height: 120 }} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container page">
        <div className="empty">
          <PackageOpen size={30} aria-hidden="true" color="var(--pink)" />
          <h2>Инвентарь ждёт первого дропа</h2>
          <p>Войдите через Steam или создайте демо-профиль — предметы из кейсов будут храниться здесь.</p>
          <button className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
            <LogIn size={16} />
            Войти
          </button>
        </div>
      </div>
    );
  }

  const sell = async (uid: string, price: number) => {
    setBusy(uid);
    try {
      const payload = await api.post<{ balance: number }>(`/api/inventory/${uid}/sell`);
      setUser({
        ...user,
        balance: payload.balance,
        inventory: user.inventory.filter((entry) => entry.uid !== uid),
      });
      toast(`+${money(Math.floor(price * 0.9))} капель на баланс`, 'ok');
      void refresh();
    } catch (error) {
      toast(error instanceof ApiError && error.code === 'unauthorized' ? 'Сессия истекла — войдите заново' : 'Не удалось продать предмет', 'error');
      void refresh();
    } finally {
      setBusy(null);
    }
  };

  const saveTradeUrl = async () => {
    const value = tradeUrl.trim();
    if (!value) {
      toast('Вставьте ссылку на обмен из Steam', 'error');
      return;
    }
    if (!/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d+&token=[A-Za-z0-9_-]{4,}$/.test(value)) {
      toast('Это не похоже на trade-ссылку Steam', 'error');
      return;
    }
    setTradeBusy(true);
    try {
      const payload = await api.post<{ tradeUrl: string }>('/api/me/trade-url', { tradeUrl: value });
      setUser({ ...user, tradeUrl: payload.tradeUrl });
      setTradeSaved(true);
      setTradeUrl('');
      toast('Trade-ссылка сохранена', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не получилось сохранить ссылку', 'error');
    } finally {
      setTradeBusy(false);
    }
  };

  return (
    <div className="container page">
      <section className="profileBar">
        <div className="profileWho">
          <span className="profileAvatar" aria-hidden="true">
            {user.avatar ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" /> : user.name.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <span className="eyebrow">Профиль</span>
            <h1>{user.name}</h1>
            <p>
              {user.steamId ? `Steam ID ${user.steamId}` : 'демо-профиль'} · не выводится деньгами, только скинами
            </p>
          </div>
        </div>
        <div className="profileMoney">
          <span>Баланс</span>
          <b>
            <Coins value={user.balance} size={15} />
          </b>
          <div className="profileMoneyActions">
            <button className="btn btnSm btnPrimary" onClick={() => setDepositOpen(true)}>
              <Plus size={14} />
              Пополнить
            </button>
            <Link className="btn btnSm" to="/">
              Открыть кейс
            </Link>
          </div>
        </div>
      </section>

      <div className="statTiles">
        <div className="statTile">
          <span>Открыто кейсов</span>
          <b>{user.stats.opened}</b>
        </div>
        <div className="statTile">
          <span>Апгрейдов</span>
          <b>{user.stats.upgrades}</b>
        </div>
        <div className="statTile">
          <span>Лучший дроп</span>
          <b>{money(user.stats.best)}</b>
        </div>
        <div className="statTile">
          <span>Потрачено</span>
          <b>{money(user.stats.spent)}</b>
        </div>
        <div className="statTile">
          <span>Стоимость инвентаря</span>
          <b>{money(totals.value)}</b>
        </div>
      </div>

      <section className="panel tradePanel">
        <div className="tradePanelHead">
          <div>
            <h2>
              <Wallet size={16} aria-hidden="true" /> Trade-ссылка Steam
            </h2>
            <p>
              Нужна для вывода скинов. Откройте Steam → «Инвентарь» → «Обмен» → «Создать ссылку» и вставьте её сюда.
              Ссылку видно только вам и трейд-боту.
            </p>
          </div>
          {user.tradeUrl && (
            <span className="tradeState">
              <Check size={13} aria-hidden="true" /> сохранена
            </span>
          )}
        </div>
        <div className="tradeRow">
          <input
            type="url"
            value={tradeUrl}
            onChange={(event) => {
              setTradeUrl(event.target.value);
              setTradeSaved(false);
            }}
            placeholder={user.tradeUrl ? user.tradeUrl : 'https://steamcommunity.com/tradeoffer/new/?partner=…&token=…'}
            aria-label="Trade-ссылка"
            spellCheck={false}
          />
          <button className="btn btnSm" onClick={() => void saveTradeUrl()} disabled={tradeBusy}>
            {tradeBusy ? 'Сохраняем…' : tradeSaved ? 'Сохранено' : 'Сохранить'}
          </button>
        </div>
      </section>

      <div className="sectionHead invHead">
        <div>
          <h2 className="sectionTitle">Предметы</h2>
          <p className="sectionNote">
            {totals.count} шт. · лучший {money(totals.best)} капель · продажа на баланс за 90% цены рынка
          </p>
        </div>
        <span className="invCount">
          <Coins value={totals.value} size={12} />
        </span>
      </div>

      {totals.count === 0 ? (
        <div className="empty">
          <PackageOpen size={30} aria-hidden="true" color="var(--pink)" />
          <h2>Пока пусто</h2>
          <p>Откройте первый кейс — предмет появится здесь и его можно будет продать в один клик.</p>
          <Link className="btn btnPrimary" to="/">
            Выбрать кейс
          </Link>
        </div>
      ) : (
        <div className="invGrid">
          {user.inventory.map((entry) => (
            <article
              className="invCard"
              key={entry.uid}
              style={{ ['--tier' as string]: RARITY_TINT[entry.item.rarity] }}
            >
              <div className="invArt">
                <img src={entry.item.image} alt={entry.item.name} loading="lazy" referrerPolicy="no-referrer" />
              </div>
              <span className="wearBadge">{wearCode(entry.item.wear)}</span>
              <h2 className="invName">{shortName(entry.item.name)}</h2>
              <span className="invWear">
                {RARITY_RU[entry.item.rarity]} · {WEAR_RU[entry.item.wear] ?? entry.item.wear} · {floatText(entry.item.float)}
              </span>
              <div className="invFoot">
                <Coins className="invPrice" value={entry.item.price} size={11} />
                <button
                  className="btn btnSm btnGreen"
                  title={`Продать за ${money(Math.floor(entry.item.price * 0.9))} капель`}
                  onClick={() => void sell(entry.uid, entry.item.price)}
                  disabled={busy === entry.uid}
                >
                  {busy === entry.uid ? '…' : `Продать +${money(Math.floor(entry.item.price * 0.9))}`}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <section className="section">
        <div className="historyHead">
          <h2 className="sectionTitle">История</h2>
          <div className="histTabs" role="tablist" aria-label="История">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                role="tab"
                aria-selected={tab === entry.id}
                className={`histTab${tab === entry.id ? ' active' : ''}`}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        {history.length === 0 ? (
          <p className="historyEmpty">Здесь появятся открытия, апгрейды и продажи. Пока пусто.</p>
        ) : (
          <ul className="historyList">
            {history.map((entry) => (
              <li className="historyRow" key={entry.id}>
                <span className={`historyDot kind-${entry.kind}`} aria-hidden="true" />
                <div className="historyText">
                  <b>{entry.title}</b>
                  <span>
                    {KIND_LABEL[entry.kind]} · {when(entry.at)}
                    {entry.detail ? ` · ${entry.detail}` : ''}
                  </span>
                </div>
                <span className={`historyValue${entry.kind === 'sale' ? ' plus' : ''}`}>
                  {entry.kind === 'sale' || entry.kind === 'bonus' ? '+' : ''}
                  {money(entry.value)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section">
        <div className="panel">
          <h2>Что дальше с инвентарём</h2>
          <p>
            Сейчас предметы продаются на баланс по 90% цены. Вывод в Steam подключим через трейд-бота: понадобится
            проверка trade-lock и лимиты на аккаунт. Пока кнопка вывода отключена честно, а не спрятана.
          </p>
          <div className="inlineActions">
            <button className="btn btnSm" onClick={() => setDepositOpen(true)}>
              Пополнить баланс
            </button>
            <button
              className="btn btnSm"
              onClick={() => toast('Вывод в Steam появится на этапе 3 — см. план в docs/ROADMAP.md')}
            >
              Вывод в Steam
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
