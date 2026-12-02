import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getCase, listCases } from '../src/shared/catalog.ts';
import { normalizeEconomyConfig } from '../src/shared/economy-config.ts';
import {
  computeOwnerUnitEconomics,
  MAX_CONTRACT_RTP,
  MAX_SELLBACK_RATE,
  MIN_GAME_EDGE,
  projectTicketRanges,
  rollToTicket,
  settleBalanceRound,
  settleItemRound,
  TICKET_SPACE,
} from '../src/shared/round-math.ts';

test('settleBalanceRound: частичный возврат ×0.5 — это убыток, а не выигрыш', () => {
  const half = settleBalanceRound(100, 50);
  assert.equal(half.net, -50);
  assert.equal(half.profitOnWin, 0);
  assert.equal(half.outcome, 'partial');

  const win = settleBalanceRound(100, 150);
  assert.equal(win.net, 50);
  assert.equal(win.profitOnWin, 50);
  assert.equal(win.outcome, 'profit');

  const even = settleBalanceRound(100, 100);
  assert.equal(even.net, 0);
  assert.equal(even.outcome, 'even');

  const bust = settleBalanceRound(100, 0);
  assert.equal(bust.net, -100);
  assert.equal(bust.outcome, 'loss');
});

test('settleItemRound: разделяет каталожную цену скина и выкуп на баланс', () => {
  const drop = settleItemRound(100, 105, 0.9);
  assert.equal(drop.sellValue, 95);
  assert.equal(drop.netByItem, 5);
  assert.equal(drop.netByCash, -5);
  assert.equal(drop.outcome, 'even');

  const big = settleItemRound(100, 200, 0.9);
  assert.equal(big.sellValue, 180);
  assert.equal(big.netByCash, 80);
  assert.equal(big.outcome, 'profit');
});

test('projectTicketRanges: непрерывная шкала 1..100 000 без дыр и раздувания редких дропов', () => {
  const spans = projectTicketRanges([0.000001, 0.0025, 0.197499, 0.8]);
  assert.equal(spans[0]!.ticketFrom, 1);
  assert.equal(spans[0]!.tickets, 1); // редчайший нож не получает остаток округления
  assert.equal(spans[spans.length - 1]!.ticketTo, TICKET_SPACE);
  for (let i = 1; i < spans.length; i += 1) {
    assert.equal(spans[i]!.ticketFrom, spans[i - 1]!.ticketTo + 1);
  }
  assert.equal(rollToTicket(0), 1);
  assert.equal(rollToTicket(0.999999), TICKET_SPACE);
});

test('все 42 кейса каталога имеют непрерывные билеты 1..100 000', () => {
  const summaries = listCases();
  assert.equal(summaries.length, 42);
  for (const summary of summaries) {
    const details = getCase(summary.id);
    assert.ok(details, summary.id);
    assert.equal(details.contents[0]!.ticketFrom, 1);
    assert.equal(details.contents[details.contents.length - 1]!.ticketTo, TICKET_SPACE);
  }
});

test('жёсткие замки маржи владельца блокируют нулевую комиссию и арбитраж в контракте', () => {
  const { config, warnings } = normalizeEconomyConfig({
    sellbackRate: 1,
    upgradeEdge: 0,
    minesEdge: 0,
    plinkoEdge: 0,
    diceEdge: 0,
    crashEdge: 0,
    wheelEdge: 0,
    contractBandLow: 0.95,
    contractBandHigh: 1.4,
  });
  assert.equal(config.sellbackRate, MAX_SELLBACK_RATE);
  assert.equal(config.upgradeEdge, MIN_GAME_EDGE);
  assert.equal(config.minesEdge, MIN_GAME_EDGE);
  assert.equal(config.crashEdge, MIN_GAME_EDGE);
  assert.ok((config.contractBandLow + config.contractBandHigh) / 2 <= MAX_CONTRACT_RTP + 0.0001);
  assert.ok(warnings.length >= 6);
});

test('computeOwnerUnitEconomics: 94% RTP + 90% выкуп дают положительное МО владельца', () => {
  const econ = computeOwnerUnitEconomics({ targetRtp: 0.94, sellbackRate: 0.9, observedSellbackShare: 0.8, bonusShare: 0.04 });
  assert.equal(econ.catalogEdgePct, 6);
  assert.ok(econ.effectiveEdgePct > 13, `effectiveEdgePct=${econ.effectiveEdgePct}`);
  assert.ok(econ.netEdgeAfterBonusesPct > 9);
  assert.equal(econ.guaranteedPositive, true);
});

test('обложки игровых режимов и custom-кейса присутствуют на диске', () => {
  const required = [
    '/art/cases/custom-case.jpg',
    '/art/modes/battles.jpg',
    '/art/modes/upgrade.jpg',
    '/art/modes/contract.jpg',
    '/art/modes/crash.jpg',
    '/art/modes/mines.jpg',
    '/art/modes/plinko.jpg',
    '/art/modes/wheel.jpg',
    '/art/modes/dice.jpg',
  ];
  for (const rel of required) {
    const file = fileURLToPath(new URL(`../public${rel}`, import.meta.url));
    assert.ok(existsSync(file), `нет файла ${rel}`);
  }
});
