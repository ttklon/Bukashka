/**
 * Простые продуктовые эксперименты без внешнего флага-сервиса.
 *
 * Правила: вариант считается детерминированно от id (один игрок — один вариант
 * навсегда), экспозиция фиксируется только когда экран реально показан, а
 * отчёт отделяет конверсию от гардрейлов. Никаких «победителей» на выборке
 * меньше 100 на группу.
 */
export type ExperimentKey = 'ftd_nudge_v1';

export interface ExperimentVariant {
  key: string;
  name: string;
  share: number;
}

export interface ExperimentDefinition {
  id: ExperimentKey;
  name: string;
  hypothesis: string;
  metric: string;
  guardrails: string;
  variants: ExperimentVariant[];
}

export const FTD_EXPERIMENT: ExperimentDefinition = {
  id: 'ftd_nudge_v1',
  name: 'Подсказка к первому пополнению',
  hypothesis: 'Точная сумма бонуса и «зачислим сразу» снижают страх первого платежа.',
  metric: 'конверсия в первое подтверждённое пополнение ≥ 500 капель',
  guardrails: 'тикеты поддержки и доля заблокированных среди показанных',
  variants: [
    { key: 'control', name: 'Текущая карточка', share: 50 },
    { key: 'clear', name: 'Точная сумма и срок', share: 50 },
  ],
};

export const EXPERIMENTS: ExperimentDefinition[] = [FTD_EXPERIMENT];

/** FNV-1a: стабильный bucket без crypto и без зависимости от порядка запусков. */
export function experimentBucket(userId: string, key: ExperimentKey): number {
  let hash = 2166136261;
  const input = `${key}:${userId}`;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 100;
}

export function assignExperiment(userId: string, experiment: ExperimentDefinition = FTD_EXPERIMENT): string {
  const bucket = experimentBucket(userId, experiment.id);
  let cursor = 0;
  for (const variant of experiment.variants) {
    cursor += variant.share;
    if (bucket < cursor) return variant.key;
  }
  return experiment.variants[experiment.variants.length - 1].key;
}

export interface ExperimentExposure {
  userId: string;
  variant: string;
  at: string;
}

export interface ExperimentUserRow {
  userId: string;
  variant: string;
  exposedAt: string;
  firstDeposit: number;
  bonus: number;
  tickets: number;
  blocked: boolean;
}

export interface ExperimentGroup {
  variant: string;
  name: string;
  exposed: number;
  converted: number;
  conversion: number;
  averageFirstDeposit: number;
  bonusCost: number;
  tickets: number;
  ticketRate: number;
  blocked: number;
  blockedRate: number;
}

export interface ExperimentReport {
  experiment: ExperimentDefinition;
  groups: ExperimentGroup[];
  exposureWindowDays: number;
  minPerGroup: number;
  sampleReady: boolean;
  remaining: number;
  upliftPp: number;
  decision: 'insufficient' | 'ship' | 'iterate' | 'stop';
  decisionLabel: string;
  reason: string;
}

/**
 * Сводка по экспозициям. `bonus` — сколько бонусных капель ушло именно этим
 * игрокам (по леджеру), поэтому стоимость варианта видна рядом с конверсией.
 */
export function buildExperimentReport(
  rows: ExperimentUserRow[],
  experiment: ExperimentDefinition = FTD_EXPERIMENT,
  options: { minPerGroup?: number; exposureWindowDays?: number } = {},
): ExperimentReport {
  const minPerGroup = options.minPerGroup ?? 100;
  const groups: ExperimentGroup[] = experiment.variants.map((variant) => {
    const own = rows.filter((row) => row.variant === variant.key);
    const exposed = own.length;
    const converted = own.filter((row) => row.firstDeposit > 0).length;
    return {
      variant: variant.key,
      name: variant.name,
      exposed,
      converted,
      conversion: exposed ? Math.round((converted / exposed) * 1000) / 10 : 0,
      averageFirstDeposit: converted
        ? Math.round(own.filter((row) => row.firstDeposit > 0).reduce((sum, row) => sum + row.firstDeposit, 0) / converted)
        : 0,
      bonusCost: Math.round(own.reduce((sum, row) => sum + row.bonus, 0)),
      tickets: own.reduce((sum, row) => sum + row.tickets, 0),
      ticketRate: exposed ? Math.round((own.reduce((sum, row) => sum + row.tickets, 0) / exposed) * 1000) / 10 : 0,
      blocked: own.filter((row) => row.blocked).length,
      blockedRate: exposed ? Math.round((own.filter((row) => row.blocked).length / exposed) * 1000) / 10 : 0,
    };
  });
  const control = groups.find((group) => group.variant === 'control') ?? groups[0];
  const challenger = groups.find((group) => group.variant !== 'control') ?? groups[1] ?? groups[0];
  const upliftPp = Math.round((challenger.conversion - control.conversion) * 10) / 10;
  const enough = groups.every((group) => group.exposed >= minPerGroup);
  const guardrailWorse =
    challenger.ticketRate > control.ticketRate + 2 || challenger.blockedRate > control.blockedRate + 1;
  let decision: ExperimentReport['decision'];
  let decisionLabel: string;
  let reason: string;
  if (!enough) {
    decision = 'insufficient';
    decisionLabel = 'Рано решать';
    reason = `Нужно по ${minPerGroup} показов на группу: сейчас ${groups.map((group) => group.exposed).join(' / ')}.`;
  } else if (guardrailWorse) {
    decision = 'stop';
    decisionLabel = 'Остановить вариант';
    reason = 'Гардрейлы хуже контроля: тикеты или блокировки выросли выше допуска.';
  } else if (upliftPp >= 1) {
    decision = 'ship';
    decisionLabel = 'Раскатить вариант';
    reason = `Конверсия выше на ${upliftPp} п.п. без ухудшения гардрейлов.`;
  } else {
    decision = 'iterate';
    decisionLabel = 'Оставить контроль';
    reason =
      upliftPp <= -1
        ? `Вариант проигрывает ${Math.abs(upliftPp)} п.п. — вернуть контрольную карточку.`
        : 'Разница меньше 1 п.п. — эффект в пределах шума, менять нечего.';
  }
  return {
    experiment,
    groups,
    exposureWindowDays: options.exposureWindowDays ?? 30,
    minPerGroup,
    sampleReady: enough,
    remaining: Math.max(0, ...groups.map((group) => minPerGroup - group.exposed)),
    upliftPp,
    decision,
    decisionLabel,
    reason,
  };
}

/** Копия для Deposit.tsx: тексты держим рядом с экспериментом, а не в JSX. */
export const FTD_COPY: Record<string, { title: string; note: (bonus: string) => string }> = {
  control: {
    title: 'к первому пополнению',
    note: (bonus) => `до ${bonus} капель бонусом`,
  },
  clear: {
    title: 'вернём на баланс',
    note: (bonus) => `${bonus} капель зачислим сразу после оплаты — без условий`,
  },
};
