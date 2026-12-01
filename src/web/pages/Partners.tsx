import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CircleDollarSign,
  Copy,
  Gift,
  Link2,
  LogIn,
  Megaphone,
  Percent,
  ScanLine,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { DropGlyph } from '../components/Coins.tsx';
import {
  PARTNER_TIERS,
  normalizeReferralSource,
  partnerPercent,
  referralLink,
  type PartnerTier,
} from '../../shared/partner.ts';

interface PartnerSource {
  source: string;
  clicks: number;
  signups: number;
  credited: number;
  lastAt: string;
  conversion: number;
}

interface PartnerInvitee {
  id: string;
  name: string;
  joinedAt: string | null;
  source: string;
  deposited: number;
  credited: boolean;
  review: boolean;
  level: number;
}

interface PartnerCommission {
  id: string;
  amount: number;
  note?: string;
  at: string;
}

interface PartnerPayload {
  code: string;
  earned: number;
  pending: number;
  pendingCount: number;
  nextPayoutAt: string | null;
  holdDays: number;
  earned30d: number;
  level2Earned: number;
  directEarned: number;
  invited: number;
  credited: number;
  clicks: number;
  lastClickAt: string | null;
  level2: number;
  basePercent: number;
  l2Percent: number;
  partner: {
    tier: PartnerTier;
    next: PartnerTier | null;
    credited: number;
    toNext: number;
    progress: number;
    basePercent: number;
    percent: number;
    nextPercent: number;
  };
  sources: PartnerSource[];
  commissions: PartnerCommission[];
  invitees: PartnerInvitee[];
  tiers: PartnerTier[];
  nextAt: number | null;
}

const PRESETS = ['telegram', 'youtube', 'tiktok', 'twitch', 'site'];

const SOURCE_LABEL: Record<string, string> = {
  direct: 'Прямой / без метки',
  telegram: 'Telegram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  twitch: 'Twitch',
  site: 'Сайт / блог',
};

const sourceName = (source: string) => SOURCE_LABEL[source] ?? source;

const dateRu = (iso: string | null) => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: '2-digit' });
};

const number = (value: number) => new Intl.NumberFormat('ru-RU').format(Math.round(value));

function TierRail({ basePercent, currentId }: { basePercent: number; currentId?: string }) {
  return (
    <div className="partnerRateLadder" aria-label="Уровни партнёрской ставки">
      {PARTNER_TIERS.map((tier, index) => (
        <div
          className={`partnerRateStep${tier.id === currentId ? ' isCurrent' : ''}`}
          key={tier.id}
          style={{ ['--partner-accent' as string]: tier.color }}
        >
          <span>{String(index + 1).padStart(2, '0')}</span>
          <b>{partnerPercent(basePercent, tier.minCredited)}%</b>
          <small>
            {tier.minCredited === 0 ? 'база' : `${tier.minCredited}+ деп.`}
          </small>
        </div>
      ))}
    </div>
  );
}

export function Partners() {
  const { user, toast, setAuthOpen } = useApp();
  const economy = useEconomy();
  const [data, setData] = useState<PartnerPayload | null>(null);
  const [source, setSource] = useState('telegram');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) {
      setData(null);
      return;
    }
    let alive = true;
    void api
      .get<PartnerPayload>('/api/me/partner')
      .then((payload) => {
        if (alive) setData(payload);
      })
      .catch((error) => {
        if (alive && error instanceof ApiError && error.status !== 401) toast(error.message, 'error');
      });
    return () => {
      alive = false;
    };
  }, [user, toast]);

  const basePercent = data?.basePercent ?? economy.referralPercent;
  const partner = data?.partner;
  const percent = partner?.percent ?? partnerPercent(basePercent, 0);
  const link = useMemo(
    () => (data ? referralLink(window.location.origin, data.code, source) : ''),
    [data, source],
  );
  const maxClicks = Math.max(1, ...(data?.sources.map((row) => row.clicks) ?? [0]));
  const conversion = data && data.clicks > 0 ? Math.round((data.credited / data.clicks) * 1000) / 10 : 0;
  const reviewCount = data?.invitees.filter((entry) => entry.review).length ?? 0;
  const currentId = partner?.tier.id;

  const copy = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(message, 'ok');
    } catch {
      toast(value, 'info');
    }
  };

  const buildSource = (value: string) => {
    setSource(normalizeReferralSource(value, 'direct'));
  };

  const copyLink = async () => {
    if (!data) {
      setAuthOpen(true);
      return;
    }
    setBusy(true);
    await copy(link, `Ссылка для ${sourceName(source)} скопирована`);
    setBusy(false);
  };

  const shareLink = async () => {
    if (!data) {
      setAuthOpen(true);
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'BUBS DROP — кейсы CS2',
          text: `Мой код ${data.code}: дропы CS2 без подкрутки.`,
          url: link,
        });
        return;
      }
      await copy(link, `Ссылка для ${sourceName(source)} скопирована`);
    } catch (error) {
      if ((error as DOMException)?.name !== 'AbortError') {
        toast(`Не удалось поделиться: ${link}`, 'error');
      }
    }
  };

  return (
    <div className="container page partnerPage" style={{ ['--partner-accent' as string]: partner?.tier.color ?? '#86df5a' }}>
      <section className="partnerHero">
        <div className="partnerHeroCopy">
          <span className="eyebrow">
            <Megaphone size={13} aria-hidden="true" /> Партнёрская программа
          </span>
          <h1>
            Ваш трафик.
            <br />
            <em>Ваша ставка.</em>
          </h1>
          <p>
            Приводите игроков и получайте процент с их первого пополнения. Чем больше в вашей сети людей,
            которые реально занесли депозит, тем выше ставка: {partnerPercent(basePercent, 0)}%,{' '}
            {partnerPercent(basePercent, 5)}% или {partnerPercent(basePercent, 20)}%. Без кликов «в пустоту» и
            без оплаты за регистрацию.
          </p>
          <div className="partnerHeroActions">
            {user ? (
              <button className="btn btnGreen" onClick={() => void copyLink()} disabled={busy || !data}>
                <Copy size={15} /> {busy ? 'Копируем…' : 'Скопировать ссылку'}
              </button>
            ) : (
              <button className="btn btnGreen" onClick={() => setAuthOpen(true)}>
                <LogIn size={15} /> Войти и получить ссылку
              </button>
            )}
            <a className="btn partnerGhostBtn" href="#partner-how">
              Как это работает <ArrowRight size={14} />
            </a>
          </div>
          <div className="partnerHeroMeta">
            <span>
              <ShieldCheck size={13} aria-hidden="true" /> выплата через {data?.holdDays ?? 7} дней после депозита
            </span>
            <span>
              <BadgeCheck size={13} aria-hidden="true" /> второй уровень — {economy.referralL2Percent}%
            </span>
          </div>
        </div>

        <aside className="partnerRateCard" aria-label="Ваша партнёрская ставка">
          <div className="partnerRateTop">
            <span>REV / SHARE</span>
            <span>{data ? `CODE · ${data.code}` : 'GUEST'}</span>
          </div>
          <div className="partnerRateMain">
            <span className="partnerRateLabel">ваша ставка</span>
            <b>
              {percent}
              <small>%</small>
            </b>
            <span className="partnerRateTier">
              {partner?.tier.name ?? 'Старт'} · с первого пополнения
            </span>
          </div>
          <TierRail basePercent={basePercent} currentId={currentId} />
          <div className="partnerRateProgress">
            <div>
              <span>{partner?.next ? `до ${partner.next.name}` : 'максимальная ставка'}</span>
              <b>{partner?.next ? `${partner.toNext} деп.` : 'MAX'}</b>
            </div>
            <span className="partnerProgressTrack" aria-hidden="true">
              <i style={{ width: `${Math.round((partner?.progress ?? 0) * 100)}%` }} />
            </span>
          </div>
          <span className="partnerRateStamp" aria-hidden="true">
            {percent}%
          </span>
        </aside>
      </section>

      <section className="partnerStats" aria-label="Партнёрская воронка">
        <div>
          <span>
            <ScanLine size={14} aria-hidden="true" /> переходы
          </span>
          <b>{number(data?.clicks ?? 0)}</b>
          <small>по вашим ссылкам</small>
        </div>
        <div>
          <span>
            <Users size={14} aria-hidden="true" /> регистрации
          </span>
          <b>{number(data?.invited ?? 0)}</b>
          <small>создали профиль</small>
        </div>
        <div>
          <span>
            <CircleDollarSign size={14} aria-hidden="true" /> с депозитом
          </span>
          <b>{number(data?.credited ?? 0)}</b>
          <small>подтвердили первый платёж</small>
        </div>
        <div>
          <span>
            <Percent size={14} aria-hidden="true" /> конверсия
          </span>
          <b>{conversion}%</b>
          <small>из перехода в депозит</small>
        </div>
        <div className="partnerStatsMoney">
          <span>
            <Gift size={14} aria-hidden="true" /> заработано
          </span>
          <b>
            <DropGlyph size={13} />
            {money(data?.earned ?? 0)}
          </b>
          <small>
            {money(data?.earned30d ?? 0)} за 30 дней
            {(data?.pending ?? 0) > 0 ? ` · ${money(data?.pending ?? 0)} в удержании` : ''}
            {data?.nextPayoutAt ? ` · ближайшая ${dateRu(data.nextPayoutAt)}` : ''}
          </small>
        </div>
      </section>

      <section className="partnerBuilder" aria-labelledby="partner-link-title">
        <div className="partnerBuilderCopy">
          <span className="eyebrow">Атрибуция</span>
          <h2 id="partner-link-title">Ссылка под каждый канал</h2>
          <p>
            UTM-метка сохраняется в cookie вместе с кодом и попадает в профиль нового игрока. В таблице ниже
            видно, какой канал дал переходы, регистрации и депозиты — без сторонних трекеров.
          </p>
          <div className="partnerBuilderPresets" aria-label="Быстрые метки">
            {PRESETS.map((item) => (
              <button
                key={item}
                className={`partnerPreset${source === item ? ' isOn' : ''}`}
                onClick={() => buildSource(item)}
                type="button"
              >
                {sourceName(item)}
              </button>
            ))}
          </div>
          <label className="partnerSourceField">
            <span>своя метка / utm_source</span>
            <input
              value={source}
              onChange={(event) => setSource(event.target.value)}
              onBlur={(event) => buildSource(event.target.value)}
              maxLength={32}
              placeholder="youtube"
              disabled={!user}
            />
          </label>
        </div>

        <div className="partnerTerminal">
          <div className="partnerTerminalBar">
            <span>
              <i aria-hidden="true" />
              ваш реферальный URL
            </span>
            <span>#{data ? data.code.slice(0, 4).toUpperCase() : 'GUEST'}</span>
          </div>
          {user && data ? (
            <>
              <div className="partnerTerminalCode">
                <Link2 size={16} aria-hidden="true" />
                <code>{link}</code>
              </div>
              <div className="partnerTerminalActions">
                <button className="btn btnGreen" onClick={() => void copyLink()} disabled={busy}>
                  <Copy size={14} /> {busy ? 'Копируем…' : 'Скопировать ссылку'}
                </button>
                <button className="btn" onClick={() => void shareLink()}>
                  <Share2 size={14} /> Поделиться
                </button>
                <button className="btn" onClick={() => void copy(data.code, 'Код партнёра скопирован')}>
                  <Sparkles size={14} /> Только код
                </button>
              </div>
              <div className="partnerTerminalFoot">
                <span>код: {data.code}</span>
                <span>cookie: 30 дней</span>
                <span>метка: {source}</span>
              </div>
            </>
          ) : (
            <div className="partnerTerminalGuest">
              <Link2 size={24} aria-hidden="true" />
              <b>Ссылка привязана к профилю</b>
              <p>Войдите через Steam — код создастся автоматически, статистика начнёт считаться с первого перехода.</p>
              <button className="btn btnGreen" onClick={() => setAuthOpen(true)}>
                <LogIn size={14} /> Войти
              </button>
            </div>
          )}
        </div>
      </section>

      <div className="partnerGrid">
        <section className="partnerPanel partnerSourcesPanel" aria-labelledby="partner-sources-title">
          <div className="partnerPanelHead">
            <div>
              <span className="eyebrow">Воронка по каналам</span>
              <h2 id="partner-sources-title">Что работает</h2>
            </div>
            <span className="partnerPanelHint">{data?.sources.length ?? 0} меток</span>
          </div>
          {data && data.sources.length > 0 ? (
            <div className="partnerSourceTable">
              <div className="partnerSourceRow isHead" aria-hidden="true">
                <span>канал</span>
                <span>клики</span>
                <span>рег.</span>
                <span>деп.</span>
                <span>конв.</span>
              </div>
              {data.sources.map((row) => (
                <div className="partnerSourceRow" key={row.source}>
                  <span className="partnerSourceName">
                    <i style={{ width: `${Math.max(3, Math.round((row.clicks / maxClicks) * 100))}%` }} aria-hidden="true" />
                    <b>{sourceName(row.source)}</b>
                    <em>{dateRu(row.lastAt)}</em>
                  </span>
                  <span>{number(row.clicks)}</span>
                  <span>{number(row.signups)}</span>
                  <span>{number(row.credited)}</span>
                  <span>{row.conversion}%</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="partnerEmpty">
              <ScanLine size={22} aria-hidden="true" />
              <b>{user ? 'Пока ни одного перехода' : 'Статистика появится после входа'}</b>
              <p>
                {user
                  ? 'Скопируйте ссылку с меткой и отправьте туда, где сидят ваши люди. Первый клик появится здесь почти сразу.'
                  : 'Ссылка и таблица каналов доступны в личном кабинете партнёра.'}
              </p>
            </div>
          )}
        </section>

        <section className="partnerPanel partnerTierPanel" aria-labelledby="partner-tiers-title">
          <div className="partnerPanelHead">
            <div>
              <span className="eyebrow">Ставка растёт</span>
              <h2 id="partner-tiers-title">Лестница партнёра</h2>
            </div>
            <span className="partnerPanelHint">по подтверждённым депозитам</span>
          </div>
          <div className="partnerTiers">
            {(data?.tiers ?? PARTNER_TIERS).map((tier) => (
              <article
                key={tier.id}
                className={`partnerTier${tier.id === currentId ? ' isCurrent' : ''}`}
                style={{ ['--partner-accent' as string]: tier.color }}
              >
                <header>
                  <span>{tier.name}</span>
                  {tier.id === currentId && <em>ваш</em>}
                </header>
                <b>{partnerPercent(basePercent, tier.minCredited)}%</b>
                <span className="partnerTierFrom">
                  {tier.minCredited === 0 ? 'с первого депозита' : `${tier.minCredited}+ депозитов`}
                </span>
                <p>{tier.hint}</p>
              </article>
            ))}
          </div>
          <p className="partnerTierNote">
            Базовый процент площадки — {basePercent}%. Уровень считается по числу приглашённых, которые
            подтвердили первый депозит от 500 капель; регистрации без оплаты не повышают ставку.
          </p>
        </section>
      </div>

      <div className="partnerGrid partnerGridBottom">
        <section className="partnerPanel partnerInviteesPanel" aria-labelledby="partner-invitees-title">
          <div className="partnerPanelHead">
            <div>
              <span className="eyebrow">Ваша сеть</span>
              <h2 id="partner-invitees-title">Приглашённые</h2>
            </div>
            <span className="partnerPanelHint">
              {data?.credited ?? 0} с депозитом{reviewCount > 0 ? ` · ${reviewCount} на проверке` : ''}
            </span>
          </div>
          {data && data.invitees.length > 0 ? (
            <ul className="partnerInvitees">
              {data.invitees.map((entry) => (
                <li key={entry.id}>
                  <span className="partnerAvatar" aria-hidden="true">
                    {entry.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div>
                    <b>{entry.name}</b>
                    <span>
                      {sourceName(entry.source)} · {dateRu(entry.joinedAt)} · ур. {entry.level}
                    </span>
                  </div>
                  <span className="partnerInviteeMoney">
                    <DropGlyph size={10} />
                    {money(entry.deposited)}
                  </span>
                  {entry.review && !entry.credited ? (
                    <span className="partnerCreditChip isReview" title="Совпал IP с партнёром: комиссия ждёт проверки владельцем">
                      <ShieldAlert size={11} />
                      проверка
                    </span>
                  ) : (
                    <span className={`partnerCreditChip${entry.credited ? ' isOn' : ''}`}>
                      {entry.credited ? <BadgeCheck size={11} /> : null}
                      {entry.credited ? 'депозит' : 'ждём'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="partnerEmpty isCompact">
              <Users size={22} aria-hidden="true" />
              <b>{user ? 'Вы пока никого не пригласили' : 'Список появится после входа'}</b>
              <p>{user ? 'Отправьте ссылку другу или в канал — регистрация привяжется к вам автоматически.' : 'Войдите, чтобы видеть свою сеть и комиссии.'}</p>
            </div>
          )}
        </section>

        <section className="partnerPanel partnerCommissionsPanel" aria-labelledby="partner-commissions-title">
          <div className="partnerPanelHead">
            <div>
              <span className="eyebrow">Выплаты</span>
              <h2 id="partner-commissions-title">Комиссии</h2>
            </div>
            <span className="partnerPanelHint">
              <TrendingUp size={13} aria-hidden="true" /> {money(data?.earned30d ?? 0)} / 30 дн.
            </span>
          </div>
          {data && data.commissions.length > 0 ? (
            <ul className="partnerCommissions">
              {data.commissions.map((entry) => (
                <li key={entry.id}>
                  <span className="partnerCommissionIcon" aria-hidden="true">
                    <CircleDollarSign size={15} />
                  </span>
                  <div>
                    <b>+{money(entry.amount)} капель</b>
                    <span>{entry.note ?? 'реферальное начисление'}</span>
                  </div>
                  <time dateTime={entry.at}>{dateRu(entry.at)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <div className="partnerEmpty isCompact">
              <CircleDollarSign size={22} aria-hidden="true" />
              <b>{user ? 'Комиссий пока нет' : 'История доступна в профиле'}</b>
              <p>Начисление появляется после первого подтверждённого пополнения приглашённого.</p>
            </div>
          )}
          <div className="partnerPayoutFoot">
            <span>
              <DropGlyph size={10} /> всего: {money(data?.earned ?? 0)}
            </span>
            <span>второй уровень: {money(data?.level2Earned ?? 0)}</span>
          </div>
        </section>
      </div>

      <section className="partnerHow" id="partner-how" aria-labelledby="partner-how-title">
        <div className="partnerHowCopy">
          <span className="eyebrow">Без ручной работы</span>
          <h2 id="partner-how-title">Как это работает</h2>
          <p>
            Ссылка, cookie, регистрация и начисление — одна цепочка на сервере. Вам не нужно присылать
            скриншоты и ждать ответа поддержки: комиссия сразу фиксируется в удержании, а на баланс
            выходит через 7 дней после подтверждения платежа.
          </p>
          <div className="partnerHowCta">
            {user ? (
              <button className="btn btnPrimary" onClick={() => void copyLink()}>
                <Copy size={14} /> Забрать ссылку
              </button>
            ) : (
              <button className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
                Стать партнёром <ArrowRight size={14} />
              </button>
            )}
            <Link className="btn" to="/bonus">
              Бонусы игрокам <ArrowUpRight size={14} />
            </Link>
          </div>
        </div>
        <ol className="partnerSteps">
          <li>
            <span>01</span>
            <div>
              <b>Отправьте ссылку</b>
              <p>Канал помечается UTM-меткой: YouTube, Telegram, TikTok или своя строка.</p>
            </div>
          </li>
          <li>
            <span>02</span>
            <div>
              <b>Игрок регистрируется</b>
              <p>Код и метка сохраняются на 30 дней и привязываются к профилю при входе.</p>
            </div>
          </li>
          <li>
            <span>03</span>
            <div>
              <b>Первый депозит</b>
              <p>От 500 капель: комиссия уходит в 7-дневное удержание, а сеть сразу получает новый уровень.</p>
            </div>
          </li>
          <li>
            <span>04</span>
            <div>
              <b>Ставка растёт</b>
              <p>
                {partnerPercent(basePercent, 0)} → {partnerPercent(basePercent, 5)} →{' '}
                {partnerPercent(basePercent, 20)}% по числу подтверждённых депозитов. Второй уровень даёт ещё{' '}
                {economy.referralL2Percent}%.
              </p>
            </div>
          </li>
        </ol>
      </section>

      <section className="partnerFine">
        <div className="partnerFineMark" aria-hidden="true">
          <ShieldCheck size={18} />
          <span>18+</span>
        </div>
        <div>
          <h2>Условия без звёздочек</h2>
          <ul>
            <li>Комиссия — процент от первого подтверждённого пополнения приглашённого, а не от его проигрышей.</li>
            <li>Минимальная сумма для зачёта — 500 капель. Возвраты и отменённые платежи не оплачиваются.</li>
            <li>Уровень считается по числу разных приглашённых с подтверждённым депозитом; самореферал запрещён.</li>
            <li>
              Комиссия выходит на баланс через 7 дней после депозита. Если платёж отменён или найден
              самореферал, удержание отменяется, а выплаченное снимается клоубэком.
            </li>
            <li>Вывод — скинами по общим правилам площадки; баланс и история комиссий видны в профиле.</li>
            <li>Партнёрская программа не меняет шансы игр и не гарантирует доход партнёру.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
