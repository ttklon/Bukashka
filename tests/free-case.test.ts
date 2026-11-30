import assert from 'node:assert/strict';
import test from 'node:test';
import { freeCaseProgress, type FreeCaseRules } from '../src/shared/free-case.ts';

const rules: FreeCaseRules = { minDeposit: 500, minWager: 1000, cooldownHours: 24 };
const now = Date.parse('2026-11-30T12:00:00.000Z');

test('кейс дня: нужен депозит и оборот, а не просто вход', () => {
  const empty = freeCaseProgress({ spent: 0, depositedTotal: 0, now }, rules);
  assert.equal(empty.ready, false);
  assert.equal(empty.depositLeft, 500);
  assert.equal(empty.wagerLeft, 1000);

  const depositOnly = freeCaseProgress({ spent: 0, depositedTotal: 500, now }, rules);
  assert.equal(depositOnly.depositReady, true);
  assert.equal(depositOnly.wagerReady, false);
  assert.equal(depositOnly.ready, false);
});

test('кейс дня: первый кейс после 1 000 оборота', () => {
  const first = freeCaseProgress({ spent: 1000, depositedTotal: 500, now }, rules);
  assert.equal(first.ready, true);
  assert.equal(first.wagerProgress, 1);
  assert.equal(first.wagerLeft, 0);
  assert.equal(first.nextAt, null);
});

test('кейс дня: 24 часа и новый оборот считаются от прошлой выдачи', () => {
  const claimedAt = new Date(now - 3_600_000).toISOString();
  const cooling = freeCaseProgress({ claimedAt, wagerBase: 1000, spent: 3000, depositedTotal: 500, now }, rules);
  assert.equal(cooling.wagerReady, true);
  assert.equal(cooling.cooldownReady, false);
  assert.equal(cooling.msLeft, 23 * 3_600_000);
  assert.equal(cooling.ready, false);

  const nextDay = now + 25 * 3_600_000;
  const notEnough = freeCaseProgress({
    claimedAt,
    wagerBase: 1000,
    spent: 1500,
    depositedTotal: 500,
    now: nextDay,
  }, rules);
  assert.equal(notEnough.cooldownReady, true);
  assert.equal(notEnough.wagerLeft, 500);
  assert.equal(notEnough.ready, false);

  const ready = freeCaseProgress({ claimedAt, wagerBase: 1000, spent: 2000, depositedTotal: 500, now: nextDay }, rules);
  assert.equal(ready.ready, true);
});
