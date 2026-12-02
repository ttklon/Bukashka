/**
 * Что происходит с заявкой на скины и когда ждать результат.
 *
 * Это не обещание мгновенной выдачи: пока обмен не подтверждён вручную, предметы
 * остаются в Steam. Поэтому показываем этапы, ориентир по последним проверкам и
 * честно помечаем заявку, которая ждёт дольше суток.
 */

import type { DepositStatus, SkinDeposit } from './types.ts';

export type DepositStepState = 'done' | 'current' | 'next' | 'bad';

export interface DepositTimelineStep {
  key: 'created' | 'review' | 'credit' | 'rejected';
  label: string;
  detail: string;
  state: DepositStepState;
  at: string | null;
}

export interface DepositTimeline {
  status: DepositStatus;
  steps: DepositTimelineStep[];
  ageHours: number;
  stale: boolean;
  queueAhead: number;
  reviewHours: number;
  etaLabel: string;
  etaDetail: string;
  etaAt: string | null;
}

export interface DepositTimelineInput {
  status: DepositStatus;
  createdAt: string;
  updatedAt?: string;
  note?: string;
  queueAhead?: number;
  reviewHours?: number;
  now?: number;
}

const HOUR = 3_600_000;

const dateTime = (iso: string | null): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const hours = (value: unknown, fallback: number): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(72, Math.max(1, Math.round(numeric * 10) / 10));
};

const queueText = (queueAhead: number): string => {
  if (queueAhead <= 0) return 'Вы первые в очереди.';
  const word = queueAhead === 1 ? 'заявка' : queueAhead < 5 ? 'заявки' : 'заявок';
  return `Перед вами ${queueAhead} ${word}.`;
};

/** Медиана подтверждённых проверок: на пяти заявках уже полезнее, чем «48 часов». */
export function depositReviewHours(deposits: SkinDeposit[], fallback = 6): number {
  const durations: number[] = [];
  for (const deposit of deposits) {
    if (deposit.status !== 'accepted') continue;
    const created = new Date(deposit.createdAt).getTime();
    const finished = new Date(deposit.updatedAt).getTime();
    if (!Number.isFinite(created) || !Number.isFinite(finished) || finished < created) continue;
    const value = (finished - created) / HOUR;
    if (value > 0 && value <= 7 * 24) durations.push(value);
  }
  if (durations.length < 5) return hours(fallback, 6);
  durations.sort((a, b) => a - b);
  const middle = Math.floor(durations.length / 2);
  const median = durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2;
  return hours(median, fallback);
}

export function depositTimeline(input: DepositTimelineInput): DepositTimeline {
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  const createdMs = new Date(input.createdAt).getTime();
  const created = Number.isFinite(createdMs) ? createdMs : now;
  const ageHours = Math.max(0, Math.round(((now - created) / HOUR) * 10) / 10);
  const reviewHours = hours(input.reviewHours, 6);
  const queueAhead = Math.max(0, Math.round(Number(input.queueAhead) || 0));
  const updatedAt = input.updatedAt && Number.isFinite(new Date(input.updatedAt).getTime()) ? input.updatedAt : null;
  const stale = input.status === 'pending' && ageHours >= 24;

  const createdStep: DepositTimelineStep = {
    key: 'created',
    label: 'Заявка создана',
    detail: `Steam-предметы ещё у вас. Заявка от ${dateTime(input.createdAt) || '—'}.`,
    state: 'done',
    at: input.createdAt,
  };

  if (input.status === 'accepted') {
    return {
      status: input.status,
      steps: [
        createdStep,
        {
          key: 'review',
          label: 'Обмен проверен',
          detail: 'Поддержка подтвердила получение предметов.',
          state: 'done',
          at: updatedAt,
        },
        {
          key: 'credit',
          label: 'Зачислено в инвентарь',
          detail: `Предметы уже на сайте${updatedAt ? ` · ${dateTime(updatedAt)}` : ''}.`,
          state: 'done',
          at: updatedAt,
        },
      ],
      ageHours,
      stale: false,
      queueAhead: 0,
      reviewHours,
      etaLabel: 'Зачислено',
      etaDetail: 'Заявка закрыта, предметы в инвентаре.',
      etaAt: null,
    };
  }

  if (input.status === 'rejected') {
    return {
      status: input.status,
      steps: [
        createdStep,
        {
          key: 'review',
          label: 'Проверка завершена',
          detail: 'Обмен не подтвердился, предметы остались у вас.',
          state: 'done',
          at: updatedAt,
        },
        {
          key: 'rejected',
          label: 'Заявка отклонена',
          detail: input.note ? `Причина: ${input.note}.` : 'Причина в поддержке: напишите, чтобы разобрать обмен.',
          state: 'bad',
          at: updatedAt,
        },
      ],
      ageHours,
      stale: false,
      queueAhead: 0,
      reviewHours,
      etaLabel: 'Отклонена',
      etaDetail: 'Можно отправить заявку заново после проверки инвентаря.',
      etaAt: null,
    };
  }

  const etaAt = new Date(created + reviewHours * HOUR).toISOString();
  return {
    status: input.status,
    steps: [
      createdStep,
      {
        key: 'review',
        label: stale ? 'Проверка задерживается' : 'Проверяем обмен',
        detail: stale
          ? 'Обычно проверка быстрее. Заявка не потеряна: поддержка видит её в очереди.'
          : 'Смотрим, что предметы пришли и совпадают с заявкой.',
        state: 'current',
        at: null,
      },
      {
        key: 'credit',
        label: 'Зачислим в инвентарь',
        detail: 'Только после подтверждения обмена: до этого ничего не начисляем.',
        state: 'next',
        at: null,
      },
    ],
    ageHours,
    stale,
    queueAhead,
    reviewHours,
    etaLabel: stale ? 'Проверка дольше обычного' : `Ориентир: ${dateTime(etaAt)}`,
    etaDetail: `${queueText(queueAhead)} Обычно обрабатываем до ${reviewHours} ч — зачисление на баланс сразу после приёма обмена.`,
    etaAt,
  };
}
