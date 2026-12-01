import type { WithdrawalStatus } from './types.ts';

/**
 * Честный ориентир по заявке на вывод. Мы не обещаем «мгновенно»: показываем
 * очередь, ручную проверку и срок, который задан правилами. Если срок не
 * настроен (0), так и говорим, вместо выдуманной даты.
 */
export interface WithdrawalEtaInput {
  status: WithdrawalStatus;
  createdAt: string;
  updatedAt?: string;
  queueAhead?: number;
  holdHours?: number;
  etaHours?: number;
  /** Откуда срок: правило владельца или медиана завершённых выдач. */
  etaSource?: 'rule' | 'observed';
  etaSample?: number;
  etaP90Hours?: number | null;
  now?: number;
}

export interface WithdrawalEta {
  label: string;
  detail: string;
  etaAt: string | null;
  tone: 'done' | 'wait' | 'action' | 'muted';
}

const dateTime = (iso: string) => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const hours = (value: unknown) => Math.max(0, Math.round(Number(value) || 0) * 10) / 10;

export function withdrawalEta(input: WithdrawalEtaInput): WithdrawalEta {
  const created = new Date(input.createdAt);
  const createdMs = created.getTime();
  if (!Number.isFinite(createdMs)) {
    return { label: 'Срок неизвестен', detail: 'Дата создания заявки повреждена — напишите в поддержку.', etaAt: null, tone: 'muted' };
  }
  if (input.status === 'done') {
    const finished = input.updatedAt ? dateTime(input.updatedAt) : '';
    return {
      label: 'Выдан',
      detail: finished ? `Завершено ${finished}. Предмет у вас в Steam.` : 'Завершено. Предмет у вас в Steam.',
      etaAt: null,
      tone: 'done',
    };
  }
  if (input.status === 'cancelled') {
    return { label: 'Отменён', detail: 'Предмет вернулся в инвентарь, заявка закрыта.', etaAt: null, tone: 'muted' };
  }
  if (input.status === 'failed') {
    return {
      label: 'Не удался',
      detail: 'Оффер не прошёл. Напишите в поддержку — проверим Trade-ссылку и отправим заново.',
      etaAt: null,
      tone: 'action',
    };
  }
  if (input.status === 'hold') {
    return {
      label: 'На проверке',
      detail: 'Заявка ждёт ручной проверки. Срок обычной очереди к ней не применяется: причина и что дослать — ниже.',
      etaAt: null,
      tone: 'action',
    };
  }
  if (input.status === 'sent') {
    return {
      label: 'Оффер отправлен',
      detail: 'Подтвердите обмен в Steam. Если оффер не пришёл — проверьте Trade-ссылку и Steam Guard.',
      etaAt: null,
      tone: 'action',
    };
  }

  const queueAhead = Math.max(0, Math.round(Number(input.queueAhead) || 0));
  const hold = hours(input.holdHours);
  const eta = hours(input.etaHours);
  const queueLine = queueAhead > 0 ? ` Перед вами ${queueAhead} ${queueAhead === 1 ? 'заявка' : queueAhead < 5 ? 'заявки' : 'заявок'} в очереди.` : ' Вы первые в очереди.';
  if (eta <= 0) {
    return {
      label: 'Срок не обещаем',
      detail: `Заявка в очереди на ручную отправку.${queueLine} Ориентир появится, когда поддержка назначит срок.`,
      etaAt: null,
      tone: 'wait',
    };
  }
  const observed = input.etaSource === 'observed';
  // Факт считается от создания до выдачи, поэтому паузу второй раз не плюсуем.
  const etaMs = createdMs + (observed ? eta : hold + eta) * 3_600_000;
  const sample = Math.max(0, Math.round(Number(input.etaSample) || 0));
  const p90 = Number(input.etaP90Hours);
  const basis = observed
    ? `По ${sample || 'последним'} выдачам медиана ${eta} ч${Number.isFinite(p90) && p90 > 0 ? `, p90 ${p90} ч` : ''}.`
    : `Обычно до ${eta} ч после очереди${hold > 0 ? ` и ${hold} ч паузы` : ''}.`;
  return {
    label: `Ориентир: ${dateTime(new Date(etaMs).toISOString())}`,
    detail: `${basis}${queueLine} Это ориентир, не гарантия: задержка возможна из-за Steam или проверки.`,
    etaAt: new Date(etaMs).toISOString(),
    tone: 'wait',
  };
}
