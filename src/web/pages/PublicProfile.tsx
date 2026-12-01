import { useEffect, useState } from 'react';
import { ArrowRight, Award, Package, Share2, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import type { PublicProfileView } from '../../shared/public-profile.ts';
import { api, ApiError } from '../lib/api.ts';
import { dateRu, money, RARITY_TINT } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';

export function PublicProfile({ id }: { id: string }) {
  const { toast } = useApp();
  const [data, setData] = useState<PublicProfileView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    void api
      .get<PublicProfileView>(`/api/public/users/${encodeURIComponent(id)}`)
      .then((payload) => {
        if (alive) setData(payload);
      })
      .catch((reason) => {
        if (!alive) return;
        setError(reason instanceof ApiError && reason.status === 404 ? 'closed' : 'error');
      });
    return () => {
      alive = false;
    };
  }, [id]);

  const share = async () => {
    const url = `${window.location.origin}/u/${encodeURIComponent(id)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${data?.name ?? 'Игрок'} — BUBS DROP`,
          text: data ? `Уровень ${data.level}, ${data.stats.opened} открытий, ${data.achievements.unlocked} достижений.` : undefined,
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast('Ссылка на витрину скопирована', 'ok');
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      toast('Не удалось скопировать ссылку', 'error');
    }
  };

  if (error) {
    return (
      <div className="container page">
        <div className="empty publicProfileClosed">
          <ShieldCheck size={30} aria-hidden="true" />
          <h2>{error === 'closed' ? 'Витрина закрыта' : 'Витрина не загрузилась'}</h2>
          <p>
            {error === 'closed'
              ? 'Игрок не открыл публичный профиль или снял его с публикации. Это его решение — данные не показываем.'
              : 'Проверьте ссылку или попробуйте ещё раз через минуту.'}
          </p>
          <Link className="btn btnPrimary" to="/">
            В каталог кейсов <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container page">
        <div className="skeletonRow" style={{ height: 190 }} />
        <div className="skeletonRow" style={{ height: 280, marginTop: 12 }} />
      </div>
    );
  }

  const tier = data.vip?.tier;
  return (
    <div className="container page publicProfilePage">
      <section className="publicHero" aria-labelledby="public-profile-title">
        <div className="publicIdentity">
          <span className="publicPortrait" aria-hidden="true">
            {data.avatar ? (
              <img src={data.avatar} alt="" referrerPolicy="no-referrer" />
            ) : (
              data.name.slice(0, 1).toUpperCase()
            )}
          </span>
          <div>
            <span className="eyebrow">Публичная витрина</span>
            <h1 id="public-profile-title">{data.name}</h1>
            <div className="publicMeta">
              <span>Уровень {data.level}</span>
              {data.createdAt && <span>с {dateRu(data.createdAt)}</span>}
              {tier && tier.id !== 'starter' && (
                <span className="publicVip" style={{ ['--vip-accent' as string]: tier.color }}>
                  VIP {tier.name}
                </span>
              )}
              <span className="publicVerified">
                <ShieldCheck size={12} aria-hidden="true" /> 18+
              </span>
            </div>
          </div>
        </div>
        <div className="publicActions">
          <button className="btn btnPrimary" onClick={() => void share()}>
            <Share2 size={14} /> Поделиться
          </button>
          <Link className="btn" to="/">
            Открыть кейс <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      <div className="publicStats" aria-label="Статистика игрока">
        <div>
          <span>Открыто кейсов</span>
          <b>{data.stats.opened}</b>
        </div>
        <div>
          <span>Лучший дроп</span>
          <b>{money(data.stats.best)}</b>
        </div>
        <div>
          <span>Выпало</span>
          <b>{money(data.stats.won)}</b>
        </div>
        <div>
          <span>Апгрейды</span>
          <b>{data.stats.upgrades}</b>
        </div>
        <div>
          <span>Раскладки</span>
          <b>{data.stats.contracts}</b>
        </div>
        <div>
          <span>Коллекция</span>
          <b>{money(data.stats.inventoryValue)}</b>
        </div>
      </div>

      <div className="publicSplit">
        <section className="publicPanel" aria-labelledby="public-drops-title">
          <div className="publicPanelHead">
            <div>
              <span className="eyebrow">Коллекция</span>
              <h2 id="public-drops-title">Лучшие дропы</h2>
            </div>
            <span className="publicCount">
              <Package size={13} aria-hidden="true" /> {data.stats.inventoryCount}
            </span>
          </div>
          {data.drops.length === 0 ? (
            <p className="publicHint">Пока пусто: первый дроп появится здесь после открытия кейса.</p>
          ) : (
            <div className="publicDrops">
              {data.drops.map((drop) => (
                <Link className="publicDrop" to={`/drop/${encodeURIComponent(drop.uid)}`} key={drop.uid}>
                  <span
                    className="publicDropImage"
                    style={{ ['--drop-tint' as string]: RARITY_TINT[drop.item.rarity] }}
                  >
                    <img src={drop.item.image} alt={drop.item.name} loading="lazy" />
                  </span>
                  <span className="publicDropText">
                    <b>{drop.item.name}</b>
                    <small>
                      {drop.item.wear} · {drop.caseName}
                    </small>
                  </span>
                  <span className="publicDropPrice">{money(drop.item.price)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <aside className="publicSide">
          <section className="publicPanel publicAchievements" aria-labelledby="public-ach-title">
            <div className="publicPanelHead">
              <div>
                <span className="eyebrow">Прогресс</span>
                <h2 id="public-ach-title">Достижения</h2>
              </div>
              <span className="publicAchCount">
                <Award size={13} aria-hidden="true" /> {data.achievements.unlocked} / {data.achievements.total}
              </span>
            </div>
            <span className="publicAchBar" aria-hidden="true">
              <i
                style={{
                  width: `${Math.max(
                    2,
                    Math.round((data.achievements.unlocked / Math.max(1, data.achievements.total)) * 100),
                  )}%`,
                }}
              />
            </span>
            {data.achievements.next ? (
              <div className="publicNext">
                <span className="publicNextIcon">
                  <Sparkles size={14} aria-hidden="true" />
                </span>
                <div>
                  <b>{data.achievements.next.title}</b>
                  <p>{data.achievements.next.description}</p>
                  <span>{Math.round(data.achievements.next.progress * 100)}%</span>
                </div>
              </div>
            ) : (
              <p className="publicHint">
                <Trophy size={14} aria-hidden="true" /> Все достижения собраны.
              </p>
            )}
          </section>

          <section className="publicPanel publicCta" aria-labelledby="public-cta-title">
            <span className="eyebrow">Свой профиль</span>
            <h2 id="public-cta-title">Собери витрину из своих дропов</h2>
            <p>Открывай кейсы, собирай коллекцию и покажи лучший дроп друзьям. Витрина включается в профиле.</p>
            <Link className="btn btnPrimary" to="/">
              Начать <ArrowRight size={14} />
            </Link>
          </section>
        </aside>
      </div>

      <p className="publicFoot">
        Показаны только данные, которые игрок открыл сам. Баланс, пополнения, KYC и история операций не публикуются.
        Азартные игры — 18+.
      </p>
    </div>
  );
}
