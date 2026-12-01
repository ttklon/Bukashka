import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWithdrawFunnel } from '../src/shared/withdraw-funnel.ts';

const now = Date.parse('2026-11-30T12:00:00.000Z');

test('воронка: застрявшая стоимость и корзины по цене', () => {
  const funnel = buildWithdrawFunnel(
    [
      { inventory: [{ price: 5 }, { price: 30 }, { price: 120 }], withdrawals: [], sales: [] },
      { inventory: [{ price: 80 }], withdrawals: [{ status: 'pending', value: 80, createdAt: '2026-11-29T10:00:00Z' }], sales: [] },
    ],
    { minValue: 100, sellbackRate: 0.9, now },
  );
  assert.equal(funnel.usersWithInventory, 2);
  assert.equal(funnel.belowUsers, 2);
  assert.equal(funnel.eligibleUsers, 1);
  assert.equal(funnel.belowItems, 3);
  assert.equal(funnel.stuckGross, 115);
  assert.equal(funnel.stuckSaleValue, 104);
  assert.equal(funnel.buckets.find((bucket) => bucket.label === 'до 25')?.items, 1);
  assert.equal(funnel.buckets.find((bucket) => bucket.label === '25–49')?.items, 1);
  assert.equal(funnel.buckets.find((bucket) => bucket.label === '75–99')?.items, 1);
  assert.equal(funnel.conversion, 50);
});

test('воронка: последние 30 дней отделяют старые заявки и продажи', () => {
  const funnel = buildWithdrawFunnel(
    [
      {
        inventory: [],
        withdrawals: [
          { status: 'done', value: 120, createdAt: '2026-11-29T10:00:00Z' },
          { status: 'failed', value: 120, createdAt: '2026-09-01T10:00:00Z' },
        ],
        sales: [{ value: 300, at: '2026-11-20T10:00:00Z' }, { value: 50, at: '2026-01-01T10:00:00Z' }],
      },
    ],
    { minValue: 100, sellbackRate: 0.9, now },
  );
  assert.equal(funnel.requestTotal, 2);
  assert.equal(funnel.last30.requests, 1);
  assert.equal(funnel.last30.done, 1);
  assert.equal(funnel.last30.saleCount, 1);
  assert.equal(funnel.last30.saleValue, 300);
  assert.equal(funnel.withdrawUsers, 1);
});
