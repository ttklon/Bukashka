import type { HoldReason, WithdrawalStatus } from './types.ts';

export interface HoldReasonView {
  id: HoldReason;
  label: string;
  /** Что игрок должен сделать. Без обещаний «через 5 минут» и без запроса паролей. */
  player: string;
}

export const HOLD_REASONS: HoldReasonView[] = [
  {
    id: 'kyc',
    label: 'Проверка личности (KYC)',
    player: 'Загрузите документ в разделе KYC. Поддержка не просит пароль Steam, коды Guard или перевод на карту.',
  },
  {
    id: 'trade_link',
    label: 'Ссылка на обмен',
    player: 'Проверьте ссылку на обмен: она должна вести на ваш профиль Steam и быть открытой для получения.',
  },
  {
    id: 'steam_guard',
    label: 'Steam Guard / трейд-бан',
    player: 'У Steam включён Guard или трейд-бан. Снимите ограничение и ответьте в тикете — заявка продолжится.',
  },
  {
    id: 'fraud_check',
    label: 'Проверка на мультиаккаунт',
    player: 'Заявка на ручной проверке. Мы смотрим историю пополнений и выводов; ответ придёт в тикет.',
  },
  {
    id: 'payment_check',
    label: 'Проверка пополнения',
    player: 'Платёж ещё подтверждается. Как только банк подтвердит операцию, заявка вернётся в очередь.',
  },
  {
    id: 'manual_review',
    label: 'Ручная проверка',
    player: 'Заявку смотрит оператор. Мы напишем в тикет, если понадобятся детали.',
  },
];

export function holdReasonView(reason: HoldReason | string | null | undefined): HoldReasonView | null {
  return HOLD_REASONS.find((entry) => entry.id === reason) ?? null;
}

export function normalizeHoldReason(value: unknown): HoldReason | null {
  return HOLD_REASONS.some((entry) => entry.id === value) ? (value as HoldReason) : null;
}

export function withdrawalStatusRu(status: string): string {
  return (
    {
      pending: 'в очереди',
      hold: 'на паузе',
      sent: 'оффер отправлен',
      done: 'выдан',
      cancelled: 'отменён',
      failed: 'отклонён',
    }[status] ?? status
  );
}

/**
 * Матрица переходов. `hold` — не отдельная воронка: из паузы заявка либо
 * возвращается в очередь, либо сразу уходит оффером, либо отклоняется.
 * Из `pending` нельзя прыгнуть в `done`: пока оффер не отправлен, «выдано»
 * было бы ложью в истории игрока.
 */
export const WITHDRAWAL_TRANSITIONS: Record<WithdrawalStatus, WithdrawalStatus[]> = {
  pending: ['hold', 'sent', 'failed', 'cancelled'],
  hold: ['pending', 'sent', 'failed', 'cancelled'],
  sent: ['done', 'failed'],
  done: [],
  cancelled: [],
  failed: [],
};

export function canTransitionWithdrawal(from: WithdrawalStatus, to: WithdrawalStatus): boolean {
  return WITHDRAWAL_TRANSITIONS[from]?.includes(to) ?? false;
}
