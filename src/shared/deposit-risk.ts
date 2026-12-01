/**
 * Риск заявки на скины — подсказка поддержке, а не автоматический запрет.
 *
 * Скины приходят обменом, поэтому до подтверждения мы не начисляем капли.
 * Скор помогает увидеть заявку, которую стоит проверить внимательнее: новый
 * аккаунт, много профилей на одном IP, повторные отклонения. Ошибка в сторону
 * лишней проверки дешевле, чем зачисление чужого инвентаря.
 */

import { riskLevel, type RiskLevel } from './risk.ts';

export interface DepositRiskFacts {
  ageDays: number;
  sameIpAccounts: number;
  pendingDeposits: number;
  rejectedDeposits: number;
  value: number;
  depositedTotal: number;
  kycStatus: 'none' | 'pending' | 'verified' | 'rejected';
  selfExcluded: boolean;
}

export interface DepositRisk {
  score: number;
  level: RiskLevel;
  reasons: string[];
}

const positive = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
};

export function depositRiskScore(facts: DepositRiskFacts): DepositRisk {
  let score = 0;
  const reasons: string[] = [];
  const age = Math.round(positive(facts.ageDays));
  const sameIp = Math.round(positive(facts.sameIpAccounts));
  const pending = Math.round(positive(facts.pendingDeposits));
  const rejected = Math.round(positive(facts.rejectedDeposits));
  const value = Math.round(positive(facts.value));
  const deposited = positive(facts.depositedTotal);

  if (age < 1) {
    score += 12;
    reasons.push('аккаунт создан сегодня');
  } else if (age < 7) {
    score += 6;
    reasons.push('аккаунт младше недели');
  }

  if (sameIp >= 5) {
    score += 15;
    reasons.push(`на одном IP ${sameIp} профиля`);
  } else if (sameIp >= 3) {
    score += 8;
    reasons.push(`на одном IP ${sameIp} профиля`);
  } else if (sameIp >= 2) {
    score += 3;
    reasons.push(`на одном IP ${sameIp} профиля`);
  }

  if (pending >= 2) {
    score += 10;
    reasons.push(`${pending} заявки одновременно`);
  } else if (pending >= 1) {
    score += 4;
    reasons.push('есть другая заявка в ожидании');
  }

  if (rejected >= 1) {
    score += 15;
    reasons.push(`${rejected} отклонённая заявка`);
  }

  if (value >= 20_000) {
    score += 15;
    reasons.push('крупная заявка от 20 000 капель');
  } else if (value >= 5_000) {
    score += 8;
    reasons.push('заявка от 5 000 капель');
  }

  if (facts.kycStatus === 'none') {
    score += 4;
    reasons.push('личность не подтверждена');
  } else if (facts.kycStatus === 'pending') {
    score += 2;
    reasons.push('KYC ждёт проверки');
  } else if (facts.kycStatus === 'verified') {
    score -= 8;
    reasons.push('личность подтверждена — минус к риску');
  }

  if (deposited >= 5_000) {
    score -= 6;
    reasons.push('уже были подтверждённые пополнения');
  }

  if (facts.selfExcluded) {
    score += 10;
    reasons.push('активное самоисключение');
  }

  const clean = Math.max(0, Math.min(100, Math.round(score)));
  return { score: clean, level: riskLevel(clean), reasons };
}
