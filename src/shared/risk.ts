/**
 * Скор риска для очереди вывода. Это подсказка владельцу, а не автоматический
 * запрет: ложные срабатывания на общих IP и новых аккаунтах дороже, чем ручная
 * проверка. Итоговое решение всегда за админом, а причина видна рядом с числом.
 */

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface RiskFacts {
  /** Возраст аккаунта в днях; 0 — создан сегодня. */
  ageDays: number;
  depositedTotal: number;
  balance: number;
  inventoryValue: number;
  spent: number;
  /** Сколько положительных бонусов получено (без стартового dev-баланса). */
  bonusReceived: number;
  sameIp: number;
  pendingWithdrawals: number;
  pendingWithdrawalAmount: number;
  withdrawals24h: number;
  deposits24h: number;
  kycStatus: 'none' | 'pending' | 'verified' | 'rejected';
  blocked: boolean;
  selfExclusion: boolean;
}

export interface RiskView {
  score: number;
  level: RiskLevel;
  reasons: string[];
}

const num = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
};

export function riskLevel(score: number): RiskLevel {
  if (score >= 60) return 'critical';
  if (score >= 40) return 'high';
  if (score >= 20) return 'medium';
  return 'low';
}

/**
 * Правила намеренно прозрачные. Максимум — 100: сумма весов ниже ограничена,
 * чтобы новый игрок с бонусом не выглядел «мошенником» только из-за возраста.
 */
export function riskScore(facts: RiskFacts): RiskView {
  let score = 0;
  const reasons: string[] = [];
  const deposited = num(facts.depositedTotal);
  const balance = num(facts.balance);
  const inventory = num(facts.inventoryValue);
  const spent = num(facts.spent);
  const bonuses = num(facts.bonusReceived);
  const sameIp = Math.round(num(facts.sameIp));
  const age = Math.round(num(facts.ageDays));

  if (deposited === 0) {
    score += 10;
    reasons.push('ни одного подтверждённого пополнения');
    if (bonuses > 0 && spent > 0) {
      score += 6;
      reasons.push('играет на бонусные капли');
    }
    if (balance + inventory > 0) {
      score += 4;
      reasons.push('есть баланс или предметы без депозита');
    }
  }

  if (sameIp >= 4) {
    score += 10;
    reasons.push(`на одном IP ${sameIp} профиля`);
  } else if (sameIp >= 2) {
    score += 5;
    reasons.push(`на одном IP ${sameIp} профиля`);
  }

  if (age < 1) {
    score += 6;
    reasons.push('аккаунт создан сегодня');
  } else if (age < 7) {
    score += 3;
    reasons.push('аккаунт младше недели');
  }

  if (facts.pendingWithdrawals > 0) {
    if (facts.kycStatus === 'none' || facts.kycStatus === 'rejected') {
      score += 14;
      reasons.push('вывод без проверки личности');
    }
    if (num(facts.pendingWithdrawalAmount) >= 5_000) {
      score += 8;
      reasons.push('крупная заявка на вывод');
    }
  }

  if (bonuses >= 1_000 && spent >= 500 && bonuses > spent * 0.5) {
    score += 8;
    reasons.push('бонусы больше половины оборота');
  }

  if (facts.withdrawals24h >= 2) {
    score += 8;
    reasons.push(`${facts.withdrawals24h} заявки на вывод за сутки`);
  }
  if (facts.deposits24h >= 3) {
    score += 4;
    reasons.push(`${facts.deposits24h} пополнения за сутки`);
  }

  if (facts.kycStatus === 'verified') {
    score -= 14;
    reasons.push('личность подтверждена — минус к риску');
  }
  if (deposited > 0 && age >= 30) {
    score -= 8;
    reasons.push('депозит и аккаунт старше месяца — минус к риску');
  }
  if (facts.blocked) {
    score += 10;
    reasons.push('аккаунт заблокирован');
  }
  if (facts.selfExclusion) {
    score += 6;
    reasons.push('активное самоисключение');
  }

  const clean = Math.max(0, Math.min(100, Math.round(score)));
  return { score: clean, level: riskLevel(clean), reasons };
}
