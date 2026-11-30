import { useMemo } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Crown,
  Droplets,
  LockKeyhole,
  LogIn,
  RefreshCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { DropGlyph } from '../components/Coins.tsx';
import {
  vipDailyAmount,
  vipRakebackPercent,
  vipTiers,
  vipView,
} from '../../shared/vip.ts';

const ACCENT = '--vip-accent' as string;
const PROGRESS = '--vip-progress' as string;
const ANGLE = '--vip-angle' as string;

function pct(value: number) {
  return value.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/**
 * VIP-клуб. Страница продаёт не «скидку», а предсказуемую прибавку к тому, что
 * игрок и так получает: рейкбеку недели и капле дня. Статус растёт только от
 * подтверждённых пополнений и не сгорает, поэтому его не нужно «фармить» игрой.
 */
export function Vip() {
  const { user, setAuthOpen, setDepositOpen } = useApp();
  const economy = useEconomy();
  const boost = economy.vipBoost;
  const tiers = useMemo(() => vipTiers(boost), [boost]);
  const deposited = user?.depositedTotal ?? 0;
  const status = user?.vip ?? vipView(deposited, boost);
  const currentIndex = tiers.findIndex((tier) => tier.id === status.tier.id);
  const effectiveRakeback = vipRakebackPercent(economy.rakebackPercent, deposited, boost);
  const daily = vipDailyAmount(economy.dailyBonus, deposited, boost);
  const rakeBonus = Math.max(0, effectiveRakeback - economy.rakebackPercent);
  const progressPercent = Math.round(status.progress * 100);
  const accent = status.tier.color;
  const topTier = tiers[tiers.length - 1];

  return (
    <div className="container page vipPage" style={{ [ACCENT]: accent }}>
      <section className="vipHero">
        <div className="vipHeroCopy">
          <span className="vipEyebrow">
            <Crown size={14} aria-hidden="true" />
            VIP-клуб
            <i>счёт по депозитам</i>
          </span>
          <h1>
            Статус, который
            <br />
            <em>возвращает больше.</em>
          </h1>
          <p>
            Чем больше вы пополняли, тем выше ваша прибавка к недельному рейкбеку и капле дня. Без подписки,
            без «сгорающих» уровней и без условий по обороту: подтверждённые пополнения остаются в зачёте
            навсегда.
          </p>
          <div className="vipHeroActions">
            {user ? (
              <button className="btn btnGreen" onClick={() => setDepositOpen(true)}>
                <DropGlyph size={14} /> Пополнить и расти
              </button>
            ) : (
              <button className="btn btnGreen" onClick={() => setAuthOpen(true)}>
                <LogIn size={15} /> Войти через Steam
              </button>
            )}
            <a className="btn vipGhostBtn" href="#vip-tiers">
              Все пять уровней <ArrowDown size={14} />
            </a>
          </div>
          <div className="vipHeroProof">
            <span>
              <ShieldCheck size={13} aria-hidden="true" /> только подтверждённые пополнения
            </span>
            <span>
              <RefreshCcw size={13} aria-hidden="true" /> прибавки применяются сами
            </span>
            <span>
              <Sparkles size={13} aria-hidden="true" /> статус не сгорает
            </span>
          </div>
        </div>

        <aside className="vipPass" aria-label="Ваш VIP-статус">
          <div className="vipPassTop">
            <span>BUBS / CLUB</span>
            <span className="vipPassNo">CARD · {String(currentIndex + 1).padStart(2, '0')}</span>
          </div>
          <div className="vipPassBody">
            <div
              className="vipCrest"
              style={{ [ANGLE]: `${Math.max(4, status.progress * 360)}deg` }}
              aria-hidden="true"
            >
              <div className="vipCrestInner">
                <Crown size={30} />
                <b>{status.tier.name.slice(0, 1)}</b>
              </div>
            </div>
            <div className="vipPassMeta">
              <span className="vipPassLabel">{user ? 'ваш статус' : 'статус гостя'}</span>
              <h2>{status.tier.name}</h2>
              <span className="vipPassDeposited">
                <DropGlyph size={11} /> {money(deposited)} подтверждено
              </span>
            </div>
          </div>
          <div className="vipPassProgress">
            <div className="vipPassProgressHead">
              <span>
                {status.next ? (
                  <>
                    до <b>{status.next.name}</b>
                  </>
                ) : (
                  'максимальный статус'
                )}
              </span>
              <b>{progressPercent}%</b>
            </div>
            <span
              className="vipProgressTrack"
              role="progressbar"
              aria-label="Прогресс до следующего VIP-статуса"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <i style={{ [PROGRESS]: `${progressPercent}%` }} />
            </span>
            <span className="vipPassHint">
              {!user
                ? 'Войдите, чтобы увидеть личный прогресс — он уже считается.'
                : status.next
                  ? `ещё ${money(status.toNext)} капель до следующего уровня`
                  : `вы на вершине: ${topTier.name} уже с вами`}
            </span>
          </div>
          <span className="vipPassStamp" aria-hidden="true">
            {status.tier.name}
          </span>
        </aside>
      </section>

      <section className="vipImpact" aria-label="Ваши прибавки">
        <div className="vipImpactHead">
          <div>
            <span className="eyebrow">Сейчас на вашем статусе</span>
            <h2>Три вещи, которые меняются</h2>
          </div>
          <p>
            Это не обещание дохода: базовая математика площадки остаётся прежней. Статус лишь возвращает
            чуть больше из той части, которую вы уже отыграли.
          </p>
        </div>
        <div className="vipImpactGrid">
          <article className="vipImpactCard vipImpactRake">
            <span className="vipImpactIcon">
              <RefreshCcw size={18} aria-hidden="true" />
            </span>
            <span className="vipImpactLabel">недельный рейкбек</span>
            <b>
              {pct(effectiveRakeback)}
              <small>%</small>
            </b>
            <p>
              база {pct(economy.rakebackPercent)}%{' '}
              {rakeBonus > 0 ? (
                <>
                  + <b>+{pct(rakeBonus)} п.п.</b> за статус
                </>
              ) : (
                'без прибавки — она появится со следующим уровнем'
              )}
            </p>
            <div className="vipImpactScale" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (effectiveRakeback / 5) * 100)}%` }} />
              <span>0%</span>
              <span>5%</span>
            </div>
          </article>

          <article className="vipImpactCard vipImpactDrop">
            <span className="vipImpactIcon">
              <Droplets size={18} aria-hidden="true" />
            </span>
            <span className="vipImpactLabel">капля дня</span>
            <b>
              {money(daily)}
              <small>капель</small>
            </b>
            <p>
              база {money(economy.dailyBonus)} ×{' '}
              <b>{status.tier.dailyMultiplier.toLocaleString('ru-RU')}</b> за статус
            </p>
            <div className="vipDropRow" aria-hidden="true">
              <span className="isBase" />
              <span className="isNow" />
              <span className="isMax" />
            </div>
          </article>

          <article className="vipImpactCard vipImpactPass">
            <span className="vipImpactIcon">
              <BadgeCheck size={18} aria-hidden="true" />
            </span>
            <span className="vipImpactLabel">статус и бейдж</span>
            <b className="vipImpactTitle">{status.tier.name}</b>
            <p>
              {status.next
                ? `следующий — ${status.next.name} на ${money(status.next.minDeposit)} капель пополнений`
                : `${topTier.name} — максимальный уровень клуба`}
            </p>
            <Link className="vipInlineLink" to={user ? '/rewards' : '/bonus'}>
              {user ? 'Забрать рейкбек' : 'Что дают бонусы'} <ArrowUpRight size={14} />
            </Link>
          </article>
        </div>
      </section>

      <section className="vipTiersSection" id="vip-tiers" aria-labelledby="vip-tiers-title">
        <div className="vipTiersHead">
          <div>
            <span className="eyebrow">Пять уровней</span>
            <h2 id="vip-tiers-title">Лестница клуба</h2>
          </div>
          <p>
            Порог — сумма подтверждённых пополнений за всё время. Один раз дошли до уровня — он остаётся,
            даже если баланс потрачен.
          </p>
        </div>

        <div className="vipTierGrid">
          {tiers.map((tier, index) => {
            const state = !user ? 'idle' : index < currentIndex ? 'passed' : index === currentIndex ? 'current' : 'locked';
            return (
              <article
                className={`vipTierCard is-${state}`}
                key={tier.id}
                style={{ [ACCENT]: tier.color }}
                aria-current={state === 'current' ? 'true' : undefined}
              >
                <header className="vipTierTop">
                  <span className="vipTierNo">{String(index + 1).padStart(2, '0')}</span>
                  {state === 'current' && <span className="vipTierFlag">вы здесь</span>}
                  {state === 'passed' && (
                    <span className="vipTierFlag isPassed">
                      <BadgeCheck size={11} /> пройден
                    </span>
                  )}
                  {state === 'locked' && (
                    <span className="vipTierFlag isLocked">
                      <LockKeyhole size={11} /> впереди
                    </span>
                  )}
                </header>
                <h3>{tier.name}</h3>
                <span className="vipTierFrom">от {money(tier.minDeposit)} капель</span>
                <div className="vipTierNumbers">
                  <span>
                    <small>рейкбек</small>
                    <b>+{pct(tier.rakebackBonus)} п.п.</b>
                  </span>
                  <span>
                    <small>капля</small>
                    <b>×{tier.dailyMultiplier.toLocaleString('ru-RU')}</b>
                  </span>
                </div>
                <ul className="vipTierPerks">
                  {tier.perks.map((perk) => (
                    <li key={perk}>
                      {state === 'locked' ? <LockKeyhole size={11} aria-hidden="true" /> : <BadgeCheck size={11} aria-hidden="true" />}
                      {perk}
                    </li>
                  ))}
                </ul>
                {state === 'current' && status.next && (
                  <span className="vipTierProgress">
                    <i style={{ width: `${progressPercent}%` }} />
                    <em>{progressPercent}% до {status.next.name}</em>
                  </span>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="vipHow" aria-labelledby="vip-how-title">
        <div className="vipHowCopy">
          <span className="eyebrow">Без условий и квестов</span>
          <h2 id="vip-how-title">Как это работает</h2>
          <p>
            Никаких скрытых шагов: статус двигают только деньги, которые вы реально внесли. Бонусные капли,
            выигрыши и рейкбек в зачёт не идут — поэтому уровень нельзя накрутить бесплатной игрой.
          </p>
          <div className="vipHowCta">
            {user ? (
              <button className="btn btnPrimary" onClick={() => setDepositOpen(true)}>
                Пополнить <ArrowRight size={15} />
              </button>
            ) : (
              <button className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
                Создать профиль <ArrowRight size={15} />
              </button>
            )}
            <Link className="btn" to="/deposit">
              Способы пополнения
            </Link>
          </div>
        </div>
        <ol className="vipSteps">
          <li>
            <span>01</span>
            <div>
              <b>Пополните баланс</b>
              <p>ЮKassa, Crypto Pay или скины из Steam. В зачёт идёт сумма, которую подтвердил платёжный провайдер.</p>
            </div>
          </li>
          <li>
            <span>02</span>
            <div>
              <b>Статус обновится сам</b>
              <p>Через секунду после подтверждения: без заявок, переписок и ожидания менеджера.</p>
            </div>
          </li>
          <li>
            <span>03</span>
            <div>
              <b>Забирайте прибавки</b>
              <p>Рейкбек станет больше в ближайший понедельник, капля дня — уже в следующий клейм.</p>
            </div>
          </li>
        </ol>
      </section>

      <section className="vipFine" aria-label="Правила VIP-клуба">
        <div className="vipFineMark" aria-hidden="true">
          <Crown size={20} />
          VIP
        </div>
        <div className="vipFineBody">
          <h2>Мелкий шрифт, который не хочется прятать</h2>
          <ul>
            <li>В зачёт идут только подтверждённые пополнения; возвраты и отменённые платежи вычитаются.</li>
            <li>Прибавка к рейкбеку действует на недельный клейм, прибавка к капле — на следующий ежедневный бонус.</li>
            <li>Множитель прибавок задаёт площадка; актуальные значения всегда видны на этой странице.</li>
            <li>VIP не меняет RTP кейсов и игр и не гарантирует прибыль. Играйте на сумму, которую готовы потерять.</li>
          </ul>
          <span className="vipFineFoot">
            <ShieldCheck size={13} aria-hidden="true" /> 18+ · статус не является финансовым инструментом
          </span>
        </div>
      </section>
    </div>
  );
}
