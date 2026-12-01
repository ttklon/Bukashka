import assert from 'node:assert/strict';
import { test } from 'node:test';
import { depositRiskScore } from '../src/shared/deposit-risk.ts';

const base = {
  ageDays: 40,
  sameIpAccounts: 0,
  pendingDeposits: 0,
  rejectedDeposits: 0,
  value: 1000,
  depositedTotal: 0,
  kycStatus: 'none' as const,
  selfExcluded: false,
};

test('спокойная заявка остаётся низким риском', () => {
  const risk = depositRiskScore({ ...base, depositedTotal: 8000, kycStatus: 'verified' });
  assert.equal(risk.level, 'low');
  assert.ok(risk.score < 20);
});

test('новый аккаунт, общий IP и отклонения поднимают скор', () => {
  const risk = depositRiskScore({
    ...base,
    ageDays: 0,
    sameIpAccounts: 6,
    pendingDeposits: 2,
    rejectedDeposits: 1,
    value: 24_000,
  });
  assert.equal(risk.level, 'critical');
  assert.ok(risk.reasons.some((reason) => reason.includes('создан сегодня')));
  assert.ok(risk.reasons.some((reason) => reason.includes('6 профиля')));
  assert.ok(risk.reasons.some((reason) => reason.includes('отклонённая')));
});

test('подтверждённая личность и история депозитов снижают риск', () => {
  const risky = depositRiskScore({ ...base, ageDays: 1, sameIpAccounts: 3 });
  const verified = depositRiskScore({
    ...base,
    ageDays: 1,
    sameIpAccounts: 3,
    kycStatus: 'verified',
    depositedTotal: 8000,
  });
  assert.ok(verified.score < risky.score);
  assert.ok(verified.reasons.some((reason) => reason.includes('минус к риску')));
});

test('скор не выходит за 0–100 и не пугает нулём причин', () => {
  const high = depositRiskScore({
    ...base,
    ageDays: 0,
    sameIpAccounts: 10,
    pendingDeposits: 5,
    rejectedDeposits: 4,
    value: 50_000,
    selfExcluded: true,
  });
  assert.ok(high.score >= 80 && high.score <= 100);
  const low = depositRiskScore({ ...base, depositedTotal: 100_000, kycStatus: 'verified' });
  assert.equal(low.score, 0);
  assert.ok(Array.isArray(low.reasons));
});
