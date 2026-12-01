import assert from 'node:assert/strict';
import test from 'node:test';
import {
  summarizeBundle,
  withdrawalItemCount,
  withdrawalItems,
  withdrawalTitle,
  withdrawalValue,
} from '../src/shared/withdraw-bundle.ts';
import type { InventoryItem, WithdrawalRequest } from '../src/shared/types.ts';

function item(uid: string, price: number, name = `skin-${uid}`): InventoryItem {
  return {
    uid,
    caseId: 'case',
    caseName: 'Кейс',
    obtainedAt: '2026-11-01T00:00:00.000Z',
    item: {
      id: uid,
      name,
      image: '',
      rarity: 'Mil-Spec Grade',
      wear: 'Factory New',
      float: 0.01,
      price,
      category: 'rifle',
    },
  };
}

function request(items: InventoryItem[]): Pick<WithdrawalRequest, 'item' | 'items'> {
  return { item: items[0]!, items };
}

test('набор: старые заявки без items читаются как один предмет', () => {
  const single = item('a', 120, 'AK-47 Redline');
  assert.deepEqual(withdrawalItems({ item: single }).map((entry) => entry.uid), ['a']);
  assert.equal(withdrawalValue({ item: single }), 120);
  assert.equal(withdrawalItemCount({ item: single }), 1);
  assert.equal(withdrawalTitle({ item: single }), 'AK-47 Redline');
});

test('набор: стоимость, количество и подпись считаются по всем предметам', () => {
  const items = [item('a', 70, 'A'), item('b', 30, 'B'), item('c', 10, 'C')];
  assert.equal(withdrawalValue(request(items)), 110);
  assert.equal(withdrawalItemCount(request(items)), 3);
  assert.equal(withdrawalTitle(request(items)), '3 предмета · A и ещё 2');
});

test('набор: сводка показывает добор и оценку продажи, нулевой набор не проходит', () => {
  const summary = summarizeBundle([item('a', 30), item('b', 40)], 100, 0.9);
  assert.equal(summary.count, 2);
  assert.equal(summary.value, 70);
  assert.equal(summary.gap, 30);
  assert.equal(summary.enough, false);
  assert.equal(summary.saleValue, 63);

  const enough = summarizeBundle([item('a', 30), item('b', 90)], 100, 0.9);
  assert.equal(enough.enough, true);
  assert.equal(enough.gap, 0);

  const empty = summarizeBundle([], 100, 0.9);
  assert.equal(empty.enough, false);
  assert.equal(empty.value, 0);
});
