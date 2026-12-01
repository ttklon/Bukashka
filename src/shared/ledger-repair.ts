/**
 * План коррекции леджера для профиля, где сумма append-only операций не
 * совпадает с балансом. Баланс — источник истины: коррекция дописывает
 * недостающую разницу в леджер и НЕ меняет баланс. Так деньги не появляются
 * из воздуха, а расхождение остаётся видимым в истории.
 */
export interface LedgerRepairInput {
  userId: string;
  name: string;
  balance: number;
  ledger: number;
}

export interface LedgerRepairPlan {
  userId: string;
  name: string;
  balance: number;
  ledger: number;
  /** Насколько леджер изменится: `balance - ledger`. */
  amount: number;
  note: string;
  ref: string;
  at: string;
  /** Вероятная причина, подсказка владельцу; на запись не влияет. */
  cause?: {
    code: string;
    label: string;
    detail: string;
    confidence: 'high' | 'medium' | 'low';
    amount: number;
  };
}

export interface LedgerRepairRejected {
  ok: false;
  code: 'reason_short' | 'reason_long' | 'balanced' | 'bad_amount';
  error: string;
}

export interface LedgerRepairAccepted {
  ok: true;
  plan: LedgerRepairPlan;
}

const clean = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();

export function planLedgerRepair(
  input: LedgerRepairInput,
  reason: string,
  at: string,
  nonce: string,
): LedgerRepairAccepted | LedgerRepairRejected {
  const text = clean(reason);
  if (text.length < 10) {
    return { ok: false, code: 'reason_short', error: 'Причина коррекции: минимум 10 символов' };
  }
  if (text.length > 200) {
    return { ok: false, code: 'reason_long', error: 'Причина коррекции: не больше 200 символов' };
  }
  const balance = Math.round(Number(input.balance));
  const ledger = Math.round(Number(input.ledger));
  if (!Number.isFinite(balance) || !Number.isFinite(ledger)) {
    return { ok: false, code: 'bad_amount', error: 'Баланс или леджер не число' };
  }
  const amount = balance - ledger;
  if (amount === 0) {
    return { ok: false, code: 'balanced', error: 'Уже сходится: коррекция не нужна' };
  }
  return {
    ok: true,
    plan: {
      userId: input.userId,
      name: clean(input.name).slice(0, 80),
      balance,
      ledger,
      amount,
      note: `сверка: ${text}`.slice(0, 220),
      ref: `repair:${at}:${clean(nonce).slice(0, 16)}`,
      at,
    },
  };
}
