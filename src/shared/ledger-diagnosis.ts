/**
 * Диагноз расхождения леджера. Сумма уже известна, но владельцу нужно понимать
 * причину: вступительный остаток, бонус без строки или выдача, записанная мимо
 * леджера. Это подсказка с доказательством, а не приговор: коррекция всё равно
 * пишется отдельной append-only строкой.
 */
export interface DiagnosisLedgerEntry {
  kind: string;
  amount: number;
  ref?: string;
  note?: string;
}

export interface DiagnosisHistoryEntry {
  kind: string;
  value: number;
}

export interface LedgerDiagnosisInput {
  balance: number;
  ledger: number;
  entries: DiagnosisLedgerEntry[];
  history?: DiagnosisHistoryEntry[];
}

export type LedgerCauseCode =
  | 'no_ledger'
  | 'opening_balance'
  | 'bonus_unrecorded'
  | 'income_unrecorded'
  | 'credit_duplicate'
  | 'withdrawal_unrecorded'
  | 'unknown';

export interface LedgerDiagnosis {
  code: LedgerCauseCode;
  label: string;
  detail: string;
  confidence: 'high' | 'medium' | 'low';
  amount: number;
}

const sum = (values: number[]) => values.reduce((total, value) => total + (Number(value) || 0), 0);

export function diagnoseLedgerGap(input: LedgerDiagnosisInput): LedgerDiagnosis {
  const balance = Math.round(Number(input.balance) || 0);
  const ledger = Math.round(Number(input.ledger) || 0);
  const amount = balance - ledger;
  const entries = Array.isArray(input.entries) ? input.entries : [];
  const sumOf = (kind: string) => sum(entries.filter((entry) => entry.kind === kind).map((entry) => entry.amount));
  const bonusLedger = sumOf('bonus');
  const bonusHistory = sum((input.history ?? []).filter((entry) => entry.kind === 'bonus').map((entry) => entry.value));
  const opening = entries.some((entry) => entry.ref === 'backfill' || String(entry.note ?? '').includes('вступительный'));
  if (!entries.length) {
    return {
      code: 'no_ledger',
      label: 'Нет строк леджера',
      detail: 'У профиля нет ни одной операции: сначала backfill, потом сверка. Коррекция без вступительного остатка скроет старую историю.',
      confidence: 'high',
      amount,
    };
  }
  if (amount > 0) {
    if (opening) {
      return {
        code: 'opening_balance',
        label: 'Вступительный остаток',
        detail: 'В леджере есть строка backfill, но баланс выше суммы операций. Проверьте, не менялся ли баланс до включения append-only леджера.',
        confidence: 'high',
        amount,
      };
    }
    if (bonusHistory > bonusLedger + 1) {
      return {
        code: 'bonus_unrecorded',
        label: 'Бонус без строки леджера',
        detail: `В истории бонусов на ${bonusHistory}, в леджере только ${bonusLedger}. Похоже, часть начислений прошла мимо ledger.`,
        confidence: 'high',
        amount,
      };
    }
    return {
      code: 'income_unrecorded',
      label: 'Начисление без строки',
      detail: 'Баланс выше суммы операций: пополнение, продажа или возврат могли быть записаны в обход ledger.',
      confidence: 'medium',
      amount,
    };
  }
  if (amount < 0) {
    if (bonusLedger > 0 && Math.abs(amount) <= bonusLedger) {
      return {
        code: 'credit_duplicate',
        label: 'Возможная двойная запись',
        detail: `Леджер выше баланса на ${Math.abs(amount)}, в нём бонусов на ${bonusLedger}. Проверьте повторное начисление.`,
        confidence: 'medium',
        amount,
      };
    }
    return {
      code: 'withdrawal_unrecorded',
      label: 'Списание без строки',
      detail: 'Сумма операций выше баланса: вывод, покупка или игра могли не дописать списание.',
      confidence: 'medium',
      amount,
    };
  }
  return { code: 'unknown', label: 'Сходится', detail: 'Расхождения нет.', confidence: 'low', amount: 0 };
}

/** Сводка по плану коррекций: владелец видит не 12 строк, а 2 причины. */
export function summariseLedgerCauses(diagnoses: LedgerDiagnosis[]): { code: string; label: string; count: number; amount: number }[] {
  const byCode = new Map<string, { code: string; label: string; count: number; amount: number }>();
  for (const diagnosis of diagnoses) {
    const entry = byCode.get(diagnosis.code) ?? { code: diagnosis.code, label: diagnosis.label, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += diagnosis.amount;
    byCode.set(diagnosis.code, entry);
  }
  return [...byCode.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
