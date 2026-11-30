import { ArrowUpRight, Crown, Plus, Settings, Volume2, VolumeX } from 'lucide-react';
import { money, RARITY_TINT, shortName } from '../lib/format.ts';
import { useFeed } from '../lib/feed.ts';
import { useApp } from '../state.tsx';
import { DropGlyph } from './Coins.tsx';
import { Link } from '../lib/router.tsx';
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

      {user?.vip && (
        <Link
          className="railVip"
          to="/vip"
          style={{ ['--vip-accent' as string]: user.vip.tier.color }}
          aria-label={`VIP-клуб: ${user.vip.tier.name}, прогресс ${Math.round(user.vip.progress * 100)}%`}
        >
          <span className="railVipTop">
            <Crown size={11} aria-hidden="true" />
            VIP · {user.vip.tier.name}
            <ArrowUpRight size={11} aria-hidden="true" />
          </span>
          <span className="railVipBar" aria-hidden="true">
            <i style={{ width: `${Math.round(user.vip.progress * 100)}%` }} />
          </span>
          <span className="railVipHint">
            {user.vip.next ? `до ${user.vip.next.name} — ${money(user.vip.toNext)}` : 'максимальный статус'}
          </span>
        </Link>
      )}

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

      <span className="railFoot">живая лента · 18+</span>
    </aside>
  );
}
