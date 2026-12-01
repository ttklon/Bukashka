import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { fairReceiptMessage, receiptStatusRu, seedForReceipt } from '../src/shared/fair-receipts.ts';
import type { FairReceipt } from '../src/shared/types.ts';

const receipt: FairReceipt = {
  id: 'r1',
  at: '2026-11-30T10:00:00.000Z',
  game: 'case',
  caseId: 'starter',
  caseName: 'Стартовый',
  itemId: 'ak',
  itemName: 'AK-47',
  itemPrice: 120,
  roll: '',
  nonce: 3,
  clientSeed: 'client',
  serverSeedHash: 'hash',
};

test('квитанция: строка HMAC совпадает с формулой сервера', () => {
  assert.equal(fairReceiptMessage(receipt), 'client:3:starter');
  const seed = 'secret-seed';
  const hash = createHash('sha256').update(seed).digest('hex');
  const roll = createHmac('sha256', seed).update(fairReceiptMessage(receipt)).digest('hex');
  assert.equal(roll, createHmac('sha256', seed).update('client:3:starter').digest('hex'));
  assert.match(hash, /^[a-f0-9]{64}$/);
});

test('квитанция: сид находится только после раскрытия архива', () => {
  const archive = [{ hash: 'hash', seed: 'secret-seed', at: '2026-11-30T11:00:00.000Z' }];
  assert.equal(seedForReceipt(receipt, archive)?.seed, 'secret-seed');
  assert.equal(seedForReceipt(receipt, []), null);
  assert.equal(receiptStatusRu(receipt, archive), 'ready');
  assert.equal(receiptStatusRu(receipt, []), 'waiting');
});
