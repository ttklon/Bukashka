import assert from 'node:assert/strict';
import { test } from 'node:test';
import { depositReviewHours, depositTimeline } from '../src/shared/deposit-status.ts';
import type { SkinDeposit } from '../src/shared/types.ts';

const now = Date.parse('2026-11-30T12:00:00.000Z');
const createdAt = new Date(now - 3_600_000).toISOString();

function deposit(overrides: Partial<SkinDeposit> = {}): SkinDeposit {
  return {
    id: 'dep-1',
    userId: 'u-1',
    items: [],
    totalValue: 100,
    status: 'pending',
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

test('свежая заявка показывает этапы, очередь и ориентир', () => {
  const view = depositTimeline({
    status: 'pending',
    createdAt,
    queueAhead: 2,
    reviewHours: 6,
    now,
  });
  assert.equal(view.stale, false);
  assert.equal(view.queueAhead, 2);
  assert.deepEqual(view.steps.map((step) => step.state), ['done', 'current', 'next']);
  assert.ok(view.etaLabel.startsWith('Ориентир:'));
  assert.ok(view.etaDetail.includes('Перед вами 2'));
  assert.ok(view.etaAt);
});

test('заявка старше суток честно помечается, но не отменяется', () => {
  const old = new Date(now - 30 * 3_600_000).toISOString();
  const view = depositTimeline({ status: 'pending', createdAt: old, reviewHours: 6, now });
  assert.equal(view.stale, true);
  assert.equal(view.etaLabel, 'Проверка дольше обычного');
  assert.ok(view.steps[1]?.label.includes('задерживается'));
  assert.ok(view.steps[1]?.detail.includes('не потеряна'));
});

test('принятая заявка закрывает все этапы, отклонённая показывает причину', () => {
  const accepted = depositTimeline({
    status: 'accepted',
    createdAt,
    updatedAt: new Date(now - 1_800_000).toISOString(),
    now,
  });
  assert.deepEqual(accepted.steps.map((step) => step.state), ['done', 'done', 'done']);
  assert.equal(accepted.etaLabel, 'Зачислено');

  const rejected = depositTimeline({
    status: 'rejected',
    createdAt,
    updatedAt: new Date(now - 1_800_000).toISOString(),
    note: 'обмен не пришёл',
    now,
  });
  assert.equal(rejected.steps.at(-1)?.state, 'bad');
  assert.ok(rejected.steps.at(-1)?.detail.includes('обмен не пришёл'));
});

test('медиана проверок считается только на достаточной выборке', () => {
  const rows = [
    deposit({ status: 'accepted', createdAt: new Date(now - 8 * 3_600_000).toISOString(), updatedAt: new Date(now - 6 * 3_600_000).toISOString() }),
    deposit({ status: 'accepted', createdAt: new Date(now - 8 * 3_600_000).toISOString(), updatedAt: new Date(now - 5 * 3_600_000).toISOString() }),
    deposit({ status: 'accepted', createdAt: new Date(now - 8 * 3_600_000).toISOString(), updatedAt: new Date(now - 4 * 3_600_000).toISOString() }),
    deposit({ status: 'accepted', createdAt: new Date(now - 8 * 3_600_000).toISOString(), updatedAt: new Date(now - 3 * 3_600_000).toISOString() }),
  ];
  assert.equal(depositReviewHours(rows, 6), 6);
  rows.push(
    deposit({ status: 'accepted', createdAt: new Date(now - 10 * 3_600_000).toISOString(), updatedAt: new Date(now - 9 * 3_600_000).toISOString() }),
  );
  assert.equal(depositReviewHours(rows, 6), 3);
  assert.equal(depositReviewHours([], 6), 6);
});
