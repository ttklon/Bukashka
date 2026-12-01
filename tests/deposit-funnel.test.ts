import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDepositFunnel, depositStageLabel } from '../src/shared/deposit-funnel.ts';
import type { DepositIntent, DepositStage } from '../src/shared/types.ts';

const now = Date.parse('2026-11-30T12:00:00.000Z');

function intent(
  userId: string,
  stage: DepositStage,
  overrides: Partial<DepositIntent> = {},
): DepositIntent {
  return {
    id: `${userId}-${stage}-${overrides.ref ?? Math.random()}`,
    userId,
    stage,
    amount: 1000,
    items: 0,
    source: 'direct',
    ref: null,
    at: new Date(now - 3_600_000).toISOString(),
    ...overrides,
  };
}

test('воронка считает уникальных игроков, а не события', () => {
  const rows: DepositIntent[] = [
    intent('u1', 'page_view', { source: 'telegram' }),
    intent('u1', 'page_view', { source: 'telegram' }),
    intent('u1', 'invoice_created', { source: 'telegram', ref: 'inv-1' }),
    intent('u1', 'invoice_paid', { source: 'telegram', ref: 'inv-1', amount: 1000 }),
    intent('u1', 'invoice_paid', { source: 'telegram', ref: 'inv-1', amount: 1000 }),
    intent('u1', 'deposit_accepted', { source: 'telegram', ref: 'dep-1', amount: 1200 }),
    intent('u2', 'page_view'),
    intent('u2', 'invoice_created', { ref: 'inv-2' }),
    intent('u3', 'page_view'),
  ];
  const report = buildDepositFunnel(rows, { days: 30, now });
  assert.equal(report.totals.entryUsers, 3);
  assert.equal(report.totals.fundedUsers, 1);
  assert.equal(report.totals.fundingRate, 33.3);
  assert.equal(report.totals.amount, 1000);
  assert.equal(report.stages.find((stage) => stage.key === 'invoice_paid')?.events, 1);
  assert.equal(report.stages.find((stage) => stage.key === 'invoice_paid')?.users, 1);
  assert.equal(report.stages.find((stage) => stage.key === 'invoice_created')?.users, 2);
  assert.equal(report.noAutoReminders, true);
});

test('воронка не смешивает денежную и скин-ветку', () => {
  const rows: DepositIntent[] = [
    intent('u1', 'page_view'),
    intent('u1', 'invoice_created', { ref: 'inv-1' }),
    intent('u1', 'invoice_paid', { ref: 'inv-1' }),
    intent('u2', 'page_view'),
    intent('u2', 'deposit_submitted', { ref: 'dep-2', items: 3 }),
    intent('u2', 'deposit_accepted', { ref: 'dep-2', items: 3, amount: 500 }),
  ];
  const report = buildDepositFunnel(rows, { days: 30, now });
  const money = report.stages.filter((stage) => stage.branch === 'money');
  const skins = report.stages.filter((stage) => stage.branch === 'skins');
  assert.deepEqual(money.map((stage) => stage.key), ['invoice_created', 'invoice_paid']);
  assert.deepEqual(skins.map((stage) => stage.key), ['deposit_submitted', 'deposit_accepted']);
  assert.equal(money[1]?.fromPrevious, 100);
  assert.equal(skins[1]?.fromPrevious, 100);
  assert.equal(report.totals.moneyUsers, 1);
  assert.equal(report.totals.skinUsers, 1);
  assert.equal(report.totals.fundedUsers, 2);
});

test('старые события не попадают в окно, а каналы агрегируются', () => {
  const old = intent('u0', 'page_view', {
    at: new Date(now - 40 * 86_400_000).toISOString(),
    source: 'old',
  });
  const rows: DepositIntent[] = [
    old,
    intent('u1', 'page_view', { source: 'telegram' }),
    intent('u1', 'invoice_paid', { source: 'telegram', ref: 'inv-1', amount: 2500 }),
    intent('u2', 'page_view', { source: 'youtube' }),
  ];
  const report = buildDepositFunnel(rows, { days: 30, now });
  assert.equal(report.totals.events, 3);
  assert.equal(report.sources.find((source) => source.source === 'old'), undefined);
  assert.equal(report.sources.find((source) => source.source === 'telegram')?.paid, 1);
  assert.equal(report.sources.find((source) => source.source === 'youtube')?.pageViews, 1);
});

test('мусорные каналы нормализуются, пустые становятся direct', () => {
  const rows: DepositIntent[] = [
    intent('u1', 'page_view', { source: ' Telegram / бот ' }),
    intent('u2', 'page_view', { source: '' }),
  ];
  const report = buildDepositFunnel(rows, { days: 30, now });
  assert.ok(report.sources.some((source) => source.source === 'telegram'));
  assert.ok(report.sources.some((source) => source.source === 'direct'));
  assert.equal(depositStageLabel('invoice_paid'), 'Оплатили');
});
