import { Plus, Settings, Volume2, VolumeX } from 'lucide-react';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';
import { useFeed } from '../lib/feed.ts';
import { useApp } from '../state.tsx';
import { DropGlyph } from './Coins.tsx';
import { useCountUp } from '../lib/useCountUp.ts';

/** Левый рейл как в референсе: баланс, звук, настройки и живая лента дропов. */
export function Sidebar() {
  const { user, muted, toggleMuted, setDepositOpen, setAuthOpen, setSettingsOpen } = useApp();
  const drops = useFeed(7);
  const balance = useCountUp(user?.balance ?? 0);

  return (
    <aside className="rail" aria-label="Баланс и последние дропы">
      <div className="railBalance">
        <span className="railLabel">Баланс</span>
        {user ? (
          <button className="railValue" onClick={() => setDepositOpen(true)} title="Пополнить баланс">
            <DropGlyph size={14} />
            {money(balance)}
            <span className="railPlus" aria-hidden="true">
              <Plus size={13} />
            </span>
            <span className="visually-hidden">Пополнить баланс</span>
          </button>
        ) : (
          <button className="btn btnSm btnBlock" onClick={() => setAuthOpen(true)}>
            Войти
          </button>
        )}
      </div>

      <div className="railActions">
        <button
          className="iconBtn"
          onClick={toggleMuted}
          aria-pressed={!muted}
          aria-label={muted ? 'Включить звук' : 'Выключить звук'}
          title={muted ? 'Включить звук' : 'Выключить звук'}
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
        <button className="iconBtn" onClick={() => setSettingsOpen(true)} aria-label="Настройки" title="Настройки">
          <Settings size={16} />
        </button>
      </div>

      <div className="railFeed">
        <span className="railTitle">
          <span className="dot" aria-hidden="true" />
          Лента дропов
        </span>
        <div className="railList">
          {drops.map((drop) => (
            <div className="railItem" key={drop.id} title={`${drop.userName}: ${drop.item.name}`}>
              <img src={drop.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <div className="railItemMeta">
                <span className="railItemName">
                  {shortName(drop.item.name)}
                  {drop.demo && <i className="demoTag">демо</i>}
                </span>
                <span className="railItemPrice">
                  <DropGlyph size={10} />
                  {money(drop.item.price)}
                </span>
              </div>
              <span className="railItemRarity" style={{ background: RARITY_TINT[drop.item.rarity] }} aria-hidden="true" />
            </div>
          ))}
          {drops.length === 0 && <p className="railEmpty">Ждём первый дроп…</p>}
        </div>
      </div>

      <span className="railFoot">демо-лента · 18+</span>
    </aside>
  );
}
