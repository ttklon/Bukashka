import { useEffect, useState } from 'react';
import { CreditCard, Landmark, Lock, Wallet } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { Coins } from '../components/Coins.tsx';

const METHODS = [
  { id: 'sbp', name: 'СБП', note: 'по номеру телефона или QR', fee: '0%', icon: <Landmark size={17} /> },
  { id: 'card', name: 'Карта РФ', note: 'Мир, Visa, Mastercard', fee: '0%', icon: <CreditCard size={17} /> },
  { id: 'crypto', name: 'Крипта', note: 'USDT TRC-20, TON, BTC', fee: '1%', icon: <Wallet size={17} /> },
];

const PRESETS = [500, 1000, 2500, 5000, 10000];

export function Deposit() {
  const { user, toast, setAuthOpen, refresh } = useApp();
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paid = Number(params.get('paid'));
    if (!paid) return;
    toast(`Баланс пополнен на ${money(paid)} капель`, 'ok');
    void refresh();
    params.delete('paid');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (amount < 100) {
      toast('Минимум 100 капель', 'error');
      return;
    }
    setBusy(true);
    try {
      const data = await api.post<{ payUrl: string | null; demo: boolean }>('/api/wallet/invoices', { amount });
      if (data.payUrl) {
        window.location.href = data.payUrl;
        return;
      }
      toast('Счёт создан. Перенаправляем к провайдеру…', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось создать счёт', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container page depositPage">
      <div className="upgradeHead">
        <div>
          <span className="eyebrow">Баланс</span>
          <h1>Пополнение</h1>
          <p>
            Рубль — одна капля. Капли тратятся на кейсы и апгрейды, вывести их деньгами нельзя: наружу уходят только
            скины трейд-ботом. Ниже — честное демо: суммы начисляются без оплаты.
          </p>
        </div>
        <Link className="btn btnSm" to="/how">
          Правила и лимиты
        </Link>
      </div>

      <div className="depositLayout">
        <section className="panel depositForm">
          <div className="depositFormHead">
            <div>
              <span className="eyebrow">Сумма</span>
              <h2>Сколько зачислить</h2>
            </div>
            {user && (
              <span className="depositBalance">
                сейчас <Coins value={user.balance} size={12} />
              </span>
            )}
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

          <div className="amountRow">
            {PRESETS.map((value) => (
              <button key={value} aria-pressed={amount === value} onClick={() => setAmount(value)}>
                {money(value)}
              </button>
            ))}
          </div>

          <div className="convertLine">
            <span>{money(amount)} ₽</span>
            <span aria-hidden="true">→</span>
            <Coins value={amount} size={13} />
          </div>

          <button className="btn btnGreen btnBlock depositCta" onClick={() => void submit()} disabled={busy || amount < 100}>
            {busy ? 'Создаём счёт…' : `Перейти к оплате ${money(amount)} ₽`}
          </button>

          <p className="depositFine">
            <Lock size={13} aria-hidden="true" />
            Счёт создаётся на сервере, зачисление проходит только после подтверждения провайдера (вебхук с
            HMAC-подписью), запись идёт в леджер. В демо-режиме открывается касса-заглушка: деньги не списываются,
            но весь путь счёта — от создания до идемпотентного зачисления — настоящий.
          </p>
        </section>

        <aside className="depositSide">
          <section className="panel">
            <h2>Способы оплаты</h2>
            <p className="depositSideNote">Подключаются вместе с платежами. Пока перечислены как план, а не как кнопки.</p>
            <ul className="payMethods">
              {METHODS.map((method) => (
                <li className="payMethod" key={method.id}>
                  <span className="payIcon" aria-hidden="true">
                    {method.icon}
                  </span>
                  <span className="payBody">
                    <b>{method.name}</b>
                    <em>{method.note}</em>
                  </span>
                  <span className="payFee">{method.fee}</span>
                  <span className="paySoon">скоро</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel">
            <h2>Лимиты</h2>
            <dl className="depositFacts">
              <div>
                <dt>Минимум</dt>
                <dd>100 ₽</dd>
              </div>
              <div>
                <dt>Максимум за раз</dt>
                <dd>50 000 ₽</dd>
              </div>
              <div>
                <dt>Курс</dt>
                <dd>1 ₽ = 1 капля</dd>
              </div>
              <div>
                <dt>Вывод денег</dt>
                <dd>нет, только скины</dd>
              </div>
              <div>
                <dt>Комиссия площадки</dt>
                <dd>заложена в цену кейса</dd>
              </div>
            </dl>
            {user && (
              <Link className="btn btnSm btnBlock" to="/bonus" style={{ marginBlockStart: '0.6rem' }}>
                Ввести промокод
              </Link>
            )}
          </section>
        </aside>
      </div>

      <section className="section">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">Как будет на проде</span>
            <h2 className="sectionTitle">Платёж в три шага</h2>
          </div>
          <p className="sectionNote">
            Никакой «магии»: провайдер присылает подписанный вебхук, сервер сверяет сумму и id, пишет двойную запись.
            Повторный вебхук не начислит второй раз.
          </p>
        </div>
        <div className="depositSteps">
          <div className="depositStep">
            <span>01</span>
            <b>Создание счёта</b>
            <p>Сервер фиксирует сумму, курс и idempotency-ключ, отдаёт ссылку провайдера.</p>
          </div>
          <div className="depositStep">
            <span>02</span>
            <b>Вебхук с подписью</b>
            <p>Проверяем HMAC, сумму и статус. Несовпадение — отказ и алерт в админку.</p>
          </div>
          <div className="depositStep">
            <span>03</span>
            <b>Леджер и баланс</b>
            <p>Две строки: дебет провайдера и кредит капель. Баланс считается из леджера, а не «правится».</p>
          </div>
        </div>
      </section>
    </div>
  );
}
