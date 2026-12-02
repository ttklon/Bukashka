import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  CreditCard,
  LifeBuoy,
  MessageSquare,
  Package,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { Ticket } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useEconomy } from '../lib/economy.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';

const STATUS: Record<Ticket['status'], { label: string; tone: string }> = {
  open: { label: 'в работе', tone: 'is-open' },
  answered: { label: 'есть ответ', tone: 'is-answered' },
  closed: { label: 'закрыто', tone: 'is-closed' },
};

const when = (iso: string) => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const HELP = [
  {
    icon: <CreditCard size={17} />,
    title: 'Пополнение не пришло',
    text: 'Проверьте статус в кассе. Если платёж прошёл, а баланс нет — создайте обращение и приложите время оплаты.',
    to: '/deposit',
    action: 'Открыть кассу',
  },
  {
    icon: <Package size={17} />,
    title: 'Где мой предмет',
    text: 'Дроп сразу попадает в инвентарь. Оттуда его можно продать на баланс или вывести в Steam от 100 капель.',
    to: '/inventory',
    action: 'Инвентарь',
  },
  {
    icon: <ShieldCheck size={17} />,
    title: 'Проверить открытие',
    text: 'Сид, хеш и номер ролла лежат в профиле. Проверка повторяется в браузере на странице честности.',
    to: '/fair',
    action: 'Открыть проверку',
  },
  {
    icon: <Sparkles size={17} />,
    title: 'Бонусы и кейс дня',
    text: 'Ежедневная капля, квесты, рейкбек и кейс дня — в разделе наград. Условия и таймеры видны до клика.',
    to: '/rewards',
    action: 'Награды',
  },
];

export function Support() {
  const { user, setAuthOpen, toast } = useApp();
  const economy = useEconomy();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    let alive = true;
    void api
      .get<{ tickets: Ticket[] }>('/api/support/tickets')
      .then((data) => {
        if (!alive) return;
        setTickets(data.tickets);
        setSelected(data.tickets.find((ticket) => ticket.status !== 'closed')?.id ?? data.tickets[0]?.id ?? null);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [userId]);

  const active = useMemo(() => tickets.find((ticket) => ticket.id === selected) ?? null, [tickets, selected]);
  const openCount = tickets.filter((ticket) => ticket.status !== 'closed').length;

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api.post<{ ticket: Ticket }>('/api/support/tickets', { subject, text });
      setTickets((current) => [data.ticket, ...current]);
      setSelected(data.ticket.id);
      setSubject('');
      setText('');
      toast('Обращение создано', 'ok');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось создать обращение', 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async () => {
    if (!active || busy || reply.trim().length < 2) return;
    setBusy(true);
    try {
      const data = await api.post<{ ticket: Ticket }>(`/api/support/tickets/${active.id}/reply`, { text: reply });
      setTickets((current) => current.map((ticket) => (ticket.id === data.ticket.id ? data.ticket : ticket)));
      setReply('');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Сообщение не отправилось', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container page supportPage">
      <section className="supportHero" aria-labelledby="support-title">
        <div>
          <span className="supportKicker">
            <LifeBuoy size={14} /> поддержка BUBS DROP
          </span>
          <h1 id="support-title">Разберёмся без переписки на неделю</h1>
          <p>
            Пополнение, вывод, дроп или бонус — напишите, что случилось. Обращение сразу попадает в очередь
            поддержки и остаётся в истории профиля.
          </p>
          <div className="supportHeroActions">
            <a className="btn btnPrimary" href="#ticket">
              <MessageSquare size={15} /> Новое обращение
            </a>
            <Link className="btn" to="/status">
              Статус сервиса <ArrowRight size={14} />
            </Link>
          </div>
        </div>
        <div className="supportSla" aria-label="Как работает поддержка">
          <span className="supportSlaMark">
            <Clock3 size={15} /> очередь
          </span>
          <b>{user ? (openCount > 0 ? `${openCount} открытых` : 'Обращений нет') : 'Вход в профиль'}</b>
          <p>
            {user
              ? 'Ответ приходит в это же обращение. Открытых обращений может быть до трёх — так очередь движется быстрее.'
              : 'Войдите, чтобы увидеть свои обращения и ответы поддержки.'}
          </p>
          <div className="supportSlaRows">
            <span>
              <CheckCircle2 size={13} /> история сохраняется
            </span>
            <span>
              <ShieldCheck size={13} /> без переписки в личке
            </span>
          </div>
        </div>
      </section>

      <section className="supportHelp" aria-label="Быстрые ответы">
        {HELP.map((item) => (
          <Link key={item.title} to={item.to} className="supportHelpCard">
            <span className="supportHelpIcon" aria-hidden="true">
              {item.icon}
            </span>
            <b>{item.title}</b>
            <p>{item.text}</p>
            <em>
              {item.action} <ArrowRight size={12} />
            </em>
          </Link>
        ))}
      </section>

      <section className="supportTickets" id="ticket" aria-labelledby="tickets-title">
        <div className="supportTicketsHead">
          <div>
            <span className="pnlEyebrow">обращения</span>
            <h2 id="tickets-title">Мои обращения</h2>
          </div>
          {user && <span className="supportCount">{tickets.length}</span>}
        </div>

        {!user ? (
          <div className="supportLogin">
            <p>История обращений привязана к профилю — так поддержка видит ваши заявки и покупки.</p>
            <button type="button" className="btn btnPrimary" onClick={() => setAuthOpen(true)}>
              Войти в профиль
            </button>
          </div>
        ) : (
          <div className="supportGrid">
            <div className="supportList">
              <div className="supportListHead">
                <span>История</span>
                <small>{loading ? 'загружаем…' : `${openCount} в работе`}</small>
              </div>
              {tickets.length === 0 && !loading ? (
                <p className="supportEmpty">Обращений пока нет. Опишите проблему справа — ответ появится здесь.</p>
              ) : (
                tickets.map((ticket) => (
                  <button
                    key={ticket.id}
                    type="button"
                    className={`supportTicket${selected === ticket.id ? ' isActive' : ''}`}
                    onClick={() => setSelected(ticket.id)}
                  >
                    <span className={`supportStatus ${STATUS[ticket.status].tone}`}>{STATUS[ticket.status].label}</span>
                    <b>{ticket.subject}</b>
                    <small>
                      {when(ticket.updatedAt)} · {ticket.messages.length} сообщ.
                    </small>
                  </button>
                ))
              )}
            </div>

            <div className="supportThread">
              {active ? (
                <>
                  <div className="supportThreadHead">
                    <div>
                      <span className={`supportStatus ${STATUS[active.status].tone}`}>
                        {STATUS[active.status].label}
                      </span>
                      <h3>{active.subject}</h3>
                    </div>
                    <small>{when(active.createdAt)}</small>
                  </div>
                  <div className="supportMessages">
                    {active.messages.map((message) => (
                      <div key={message.id} className={`supportMessage is-${message.author}`}>
                        <span>{message.author === 'support' ? 'поддержка' : 'вы'}</span>
                        <p>{message.text}</p>
                        <small>{when(message.at)}</small>
                      </div>
                    ))}
                  </div>
                  {active.status !== 'closed' ? (
                    <div className="supportReply">
                      <textarea
                        value={reply}
                        onChange={(event) => setReply(event.target.value)}
                        placeholder="Дополнить обращение…"
                        rows={3}
                        maxLength={2000}
                      />
                      <button
                        type="button"
                        className="btn btnPrimary btnSm"
                        onClick={() => void sendReply()}
                        disabled={busy || reply.trim().length < 2}
                      >
                        <Send size={13} /> Отправить
                      </button>
                    </div>
                  ) : (
                    <p className="supportEmpty">Обращение закрыто. Для нового вопроса создайте следующее.</p>
                  )}
                </>
              ) : (
                <div className="supportNew">
                  <div className="supportNewHead">
                    <Plus size={16} />
                    <b>Новое обращение</b>
                  </div>
                  <label className="field">
                    <span>Тема</span>
                    <input
                      value={subject}
                      onChange={(event) => setSubject(event.target.value)}
                      placeholder="Например: не пришло пополнение"
                      maxLength={80}
                    />
                  </label>
                  <label className="field">
                    <span>Что случилось</span>
                    <textarea
                      value={text}
                      onChange={(event) => setText(event.target.value)}
                      placeholder="Время, сумма, номер заявки — всё, что поможет разобраться быстрее"
                      rows={5}
                      maxLength={2000}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btnPrimary"
                    onClick={() => void create()}
                    disabled={busy || subject.trim().length < 3 || text.trim().length < 10}
                  >
                    {busy ? 'Отправляем…' : 'Создать обращение'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {user && tickets.length > 0 && (
        <div className="supportNewInline">
          <div>
            <b>Нужно новое обращение?</b>
            <span>История старых ответов останется на месте.</span>
          </div>
          <button type="button" className="btn btnSm" onClick={() => setSelected(null)}>
            <Plus size={14} /> Создать
          </button>
        </div>
      )}

      <section className="supportFaq" aria-labelledby="support-faq-title">
        <div>
          <span className="pnlEyebrow">коротко</span>
          <h2 id="support-faq-title">Частые вопросы</h2>
        </div>
        <div className="supportFaqList">
          <details>
            <summary>Почему баланс меньше, чем сумма дропов?</summary>
            <p>
              Дроп — стоимость предмета, а не деньги на балансе. Пока предмет лежит в инвентаре, его цена не
              потрачена. При продаже на баланс приходит {Math.round(economy.sellbackRate * 100)}% цены; полный расчёт виден в
              кошельке в шапке.
            </p>
          </details>
          <details>
            <summary>Сколько идёт вывод в Steam?</summary>
            <p>
              Заявка проверяется вручную, трейд отправляется после проверки. Ориентир и фактическая медиана
              показываются в инвентаре до создания заявки.
            </p>
          </details>
          <details>
            <summary>Можно ли отменить вывод?</summary>
            <p>Да, пока заявка не отправлена. После отправки трейда отмена недоступна — предмет уже ушёл.</p>
          </details>
          <details>
            <summary>Как проверить, что дроп честный?</summary>
            <p>
              В профиле есть сид и хеш, а на <Link to="/fair">странице честности</Link> — проверка в браузере.
              Один и тот же ролл нельзя пересчитать «под игрока».
            </p>
          </details>
        </div>
      </section>
    </div>
  );
}
