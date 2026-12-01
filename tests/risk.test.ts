import assert from 'node:assert/strict';
import test from 'node:test';
import { riskLevel, riskScore, type RiskFacts } from '../src/shared/risk.ts';

const base: RiskFacts = {
  ageDays: 90,
  depositedTotal: 5_000,
  balance: 1_000,
  inventoryValue: 500,
  spent: 4_000,
  bonusReceived: 300,
  sameIp: 0,
  pendingWithdrawals: 0,
  pendingWithdrawalAmount: 0,
  withdrawals24h: 0,
  deposits24h: 0,
  kycStatus: 'verified',
  blocked: false,
  selfExclusion: false,
};

test('риск: старый проверенный игрок с депозитом — низкий', () => {
  const view = riskScore(base);
  assert.equal(view.level, 'low');
  assert.ok(view.score <= 5);
  assert.equal(riskLevel(0), 'low');
  assert.equal(riskLevel(20), 'medium');
  assert.equal(riskLevel(40), 'high');
  assert.equal(riskLevel(60), 'critical');
});

test('риск: новый профиль без депозита, общий IP и вывод без KYC — критический', () => {
  const view = riskScore({
    ...base,
    ageDays: 0,
    depositedTotal: 0,
    balance: 12_000,
    inventoryValue: 3_000,
    spent: 1_500,
    bonusReceived: 900,
    sameIp: 4,
    pendingWithdrawals: 1,
    pendingWithdrawalAmount: 8_000,
    withdrawals24h: 2,
    deposits24h: 0,
    kycStatus: 'none',
  });
  assert.equal(view.level, 'critical');
  assert.ok(view.score >= 60);
  assert.ok(view.reasons.some((reason) => reason.includes('IP')));
  assert.ok(view.reasons.some((reason) => reason.includes('проверки личности')));
});

test('риск: бонусы больше половины оборота добавляют повод проверить', () => {
  const view = riskScore({ ...base, bonusReceived: 3_000, spent: 4_000, kycStatus: 'none', pendingWithdrawals: 1 });
  const modest = riskScore({ ...base, bonusReceived: 100, spent: 4_000, kycStatus: 'none', pendingWithdrawals: 1 });
  assert.ok(view.reasons.some((reason) => reason.includes('половины оборота')));
  assert.ok(view.score > modest.score);
});

test('риск: счёт не выходит за 0–100', () => {
  const clean = riskScore({ ...base, ageDays: 500, depositedTotal: 100_000, bonusReceived: 0 });
  assert.ok(clean.score >= 0 && clean.score <= 100);
  const noisy = riskScore({
    ...base,
    ageDays: 0,
    depositedTotal: 0,
    balance: 100_000,
    inventoryValue: 100_000,
    spent: 10,
    bonusReceived: 100_000,
    sameIp: 50,
    pendingWithdrawals: 10,
    pendingWithdrawalAmount: 100_000,
    withdrawals24h: 10,
    deposits24h: 10,
    kycStatus: 'rejected',
    blocked: true,
    selfExclusion: true,
  });
  assert.ok(noisy.score <= 100);
  assert.equal(noisy.level, 'critical');
});
