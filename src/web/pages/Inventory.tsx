import { useMemo, useState } from 'react';
import { LogIn, PackageOpen } from 'lucide-react';
import { api } from '../lib/api.ts';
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

export function Inventory() {
  const { user, loading, setUser, setAuthOpen, toast, setDepositOpen, refresh } = useApp();
  const [busy, setBusy] = useState<string | null>(null);

  const totals = useMemo(() => {
    const items = user?.inventory ?? [];
    return {
      count: items.length,
      value: items.reduce((sum, entry) => sum + entry.item.price, 0),
      best: items.reduce((best, entry) => Math.max(best, entry.item.price), 0),
    };
  }, [user]);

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
      toast(`+${money(Math.round(price * 0.9))} капель на баланс`, 'ok');
    } catch (error) {
      toast('Не удалось продать предмет', 'error');
      void refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="container page">
      <div className="invHeader">
        <div>
          <span className="eyebrow">Профиль</span>
          <h1>Инвентарь</h1>
          <p style={{ color: 'var(--muted)', fontSize: '0.86rem', marginBlockStart: '0.35rem' }}>
            {user.name} · баланс {money(user.balance)} капель · открыто кейсов: {user.stats.opened}
          </p>
        </div>
        <div className="invStats">
          <div>
            <b>{totals.count}</b>
            <span>предметов</span>
          </div>
          <div>
            <b>{money(totals.value)}</b>
            <span>стоимость</span>
          </div>
          <div>
            <b>{money(totals.best)}</b>
            <span>лучший дроп</span>
          </div>
        </div>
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
                  className="btn btnSm"
                  onClick={() => void sell(entry.uid, entry.item.price)}
                  disabled={busy === entry.uid}
                >
                  Продать
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <section className="section">
        <div className="panel">
          <h2>Что дальше с инвентарём</h2>
          <p>
            Сейчас предметы продаются на баланс по 90% цены. На третьем этапе подключим вывод в Steam через
            трейд-бота: понадобится проверка trade-lock и лимиты на аккаунт. Пока кнопка вывода отключена честно,
            а не спрятана.
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', marginBlockStart: '0.8rem', flexWrap: 'wrap' }}>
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
