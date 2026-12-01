import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canTransitionWithdrawal,
  HOLD_REASONS,
  holdReasonView,
  normalizeHoldReason,
  withdrawalStatusRu,
  WITHDRAWAL_TRANSITIONS,
} from '../src/shared/withdrawals.ts';

test('пауза не даёт прыгнуть в «выдано» без оффера', () => {
  assert.equal(canTransitionWithdrawal('pending', 'done'), false);
  assert.equal(canTransitionWithdrawal('hold', 'done'), false);
  assert.equal(canTransitionWithdrawal('sent', 'done'), true);
  assert.equal(canTransitionWithdrawal('done', 'pending'), false);
  assert.equal(canTransitionWithdrawal('cancelled', 'pending'), false);
});

test('из паузы есть только возврат, оффер или отказ', () => {
  assert.deepEqual(WITHDRAWAL_TRANSITIONS.hold, ['pending', 'sent', 'failed', 'cancelled']);
  assert.deepEqual(WITHDRAWAL_TRANSITIONS.pending, ['hold', 'sent', 'failed', 'cancelled']);
  assert.deepEqual(WITHDRAWAL_TRANSITIONS.done, []);
});

test('причины паузы имеют понятный текст для игрока', () => {
  assert.ok(HOLD_REASONS.length >= 6);
  for (const reason of HOLD_REASONS) {
    assert.ok(reason.label.length > 3);
    assert.ok(reason.player.length > 30, reason.id);
    assert.equal(normalizeHoldReason(reason.id), reason.id);
    assert.equal(holdReasonView(reason.id)?.label, reason.label);
  }
  assert.equal(normalizeHoldReason('because'), null);
  assert.equal(holdReasonView('nope'), null);
});

test('статусы выводятся по-русски', () => {
  assert.equal(withdrawalStatusRu('hold'), 'на паузе');
  assert.equal(withdrawalStatusRu('sent'), 'оффер отправлен');
});
