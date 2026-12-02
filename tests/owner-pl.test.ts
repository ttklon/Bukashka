import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOwnerPnl, pnlCsv, type OwnerPnlAccount } from '../src/shared/owner-pl.ts';

const now = Date.UTC(2026, 11, 2, 12);
const at = (daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString();

function account(overrides: Partial<OwnerPnlAccount> = {}): OwnerPnlAccount {
  return {
    id: 'u-1',
    name: 'Игрок',
    balance: 100,
    inventoryValue: 500,
    depositedTotal: 1000,
    withdrawnDone: 0,
    withdrawnPending: 0,
    spent: 1000,
    won: 940,
    soldValue: 470,
    soldPayout: 423,
    bonusValue: 20,
    referralEarned: 5,
    freeCaseValue: 10,
    modes: {
      cases: { stake: 1000, payout: 940 },
      games: { stake: 0, payout: 0 },
      battles: { stake: 0, payout: 0 },
      upgrade: { stake: 200, payout: 150 },
      contract: { stake: 0, payout: 0 },
    },
    ledger: [
      { at: at(1), kind: 'deposit', amount: 1000 },
      { at: at(1), kind: 'purchase', amount: -1000 },
      { at: at(0), kind: 'bonus', amount: 20 },
      { at: at(0), kind: 'sale', amount: 423 },
      { at: at(40), kind: 'deposit', amount: 9999 },
    ],
    ...overrides,
  };
}

test('P&L: тестовые профили стенда не портят маржу', () => {
  const report = buildOwnerPnl(
    [
      account(),
      account({ id: 'smoke', name: 'Смоук Алиса', spent: 90_000, won: 200_000 }),
      account({ id: 'p18', name: 'P18Withdraw', spent: 50_000, won: 0 }),
      account({ id: 'dice', name: 'DiceTester', spent: 50_000, won: 0 }),
      account({ id: 'age', name: 'AgeTest', spent: 50_000, won: 0 }),
    ],
    { now, days: 14 },
  );
  assert.equal(report.accounts, 1);
  assert.equal(report.excludedAccounts, 4);
  assert.equal(report.turnover, 1000);
  assert.equal(report.nominalRtp, 0.94);

  const withTests = buildOwnerPnl([account(), account({ id: 'smoke', name: 'Смоук Алиса', spent: 90_000 })], {
    now,
    days: 14,
    includeTest: true,
  });
  assert.equal(withTests.accounts, 2);
  assert.equal(withTests.excludedAccounts, 0);
  assert.equal(withTests.turnover, 91_000);
});

test('P&L: GGR, sellback и бонусы не смешиваются', () => {
  const report = buildOwnerPnl([account()], { targetRtp: 0.94, sellbackRate: 0.9, now, days: 14 });
  assert.equal(report.grossGgr, 60);
  assert.equal(report.sellbackProfit, 47);
  assert.equal(report.netRevenue, 60 + 47 - 20 - 10 - 5);
  assert.equal(report.ownerMargin, Math.round((report.netRevenue / 1000) * 1e12) / 1e12);
  assert.equal(report.nominalRtp, 0.94);
  assert.equal(report.realizedRtp, 0.893);
  assert.equal(report.liability, 600);
  assert.equal(report.cash, 1000);
  assert.equal(report.equity, 400);
});

test('P&L: режимы показывают, где остаётся маржа', () => {
  const report = buildOwnerPnl(
    [
      account(),
      account({
        id: 'u-2',
        name: 'Второй',
        modes: {
          cases: { stake: 500, payout: 600 },
          games: { stake: 300, payout: 285 },
          battles: { stake: 100, payout: 90 },
          upgrade: { stake: 40, payout: 60 },
          contract: { stake: 80, payout: 70 },
        },
      }),
    ],
    { now, days: 14 },
  );
  const byMode = Object.fromEntries(report.modes.map((row) => [row.mode, row]));
  assert.equal(byMode.cases.stake, 1500);
  assert.equal(byMode.cases.payout, 1540);
  assert.equal(byMode.cases.net, -40);
  assert.equal(byMode.cases.cash, true);
  assert.equal(byMode.games.net, 15);
  assert.equal(byMode.battles.net, 10);
  assert.equal(byMode.upgrade.net, 30);
  assert.equal(byMode.upgrade.cash, false);
  assert.equal(byMode.contract.net, 10);
  assert.equal(byMode.contract.rtp, 0.875);
});

test('P&L: убыточный режим поднимает наблюдение и называет причину', () => {
  const report = buildOwnerPnl(
    [
      account({
        spent: 10_000,
        won: 1_000,
        soldValue: 0,
        soldPayout: 0,
        bonusValue: 0,
        freeCaseValue: 0,
        referralEarned: 0,
        modes: { cases: { stake: 10_000, payout: 12_000 } },
      }),
    ],
    { now, days: 14 },
  );
  assert.ok(report.netRevenue > 0);
  assert.equal(report.status.level, 'watch');
  assert.ok(report.status.notes.some((note) => note.includes('«кейсы»')), report.status.notes.join(' | '));
});

test('P&L: выигрыш апгрейда не раздувает выплаты и RTP', () => {
  const report = buildOwnerPnl([account({ won: 1140, upgradeWon: 200 })], { now, days: 14 });
  assert.equal(report.prizeValue, 1140);
  assert.equal(report.upgradePrizeValue, 200);
  assert.equal(report.grossGgr, 60);
  assert.equal(report.nominalRtp, 0.94);
});

test('P&L: обязательства считают баланс, инвентарь и незавершённые выводы', () => {
  const report = buildOwnerPnl(
    [account({ balance: 50, inventoryValue: 120, withdrawnDone: 800, withdrawnPending: 70 })],
    { now, days: 14 },
  );
  assert.equal(report.withdrawnDone, 800);
  assert.equal(report.withdrawnPending, 70);
  assert.equal(report.liability, 240);
  assert.equal(report.cash, 200);
  assert.equal(report.equity, -40);
});

test('P&L: отрицательная маржа поднимает риск, а не прячется', () => {
  const report = buildOwnerPnl(
    [account({ won: 1400, soldValue: 0, soldPayout: 0, bonusValue: 300 })],
    { now, targetRtp: 0.94 },
  );
  assert.equal(report.status.level, 'risk');
  assert.equal(report.status.headline, 'Маржа отрицательная');
});

test('P&L: дневной ряд ограничен окном и не берёт старые записи', () => {
  const report = buildOwnerPnl([account()], { now, days: 7 });
  assert.equal(report.series.length, 2);
  assert.equal(report.series[0].date, new Date(at(1)).toISOString().slice(0, 10));
  assert.equal(report.series[0].deposits, 1000);
  assert.equal(report.series[1].bonus, 20);
  assert.equal(report.series.reduce((sum, point) => sum + point.deposits, 0), 1000);
});

test('P&L: игроки делятся на принёсших и забравших больше', () => {
  const report = buildOwnerPnl(
    [
      account({ id: 'a', name: 'Платит', depositedTotal: 5000, balance: 0, inventoryValue: 1000 }),
      account({ id: 'b', name: 'Забрал', depositedTotal: 100, balance: 0, inventoryValue: 900 }),
    ],
    { now, days: 14 },
  );
  assert.equal(report.topContributors[0].name, 'Платит');
  assert.equal(report.topWinners[0].name, 'Забрал');
  assert.ok(report.topContributors[0].contribution > 0);
  assert.ok(report.topWinners[0].contribution < 0);
});

test('P&L: CSV для бухгалтерии содержит NET и дневной ряд', () => {
  const report = buildOwnerPnl([account()], { now, days: 7 });
  const csv = pnlCsv(report);
  assert.match(csv, /NET;72/);
  assert.match(csv, /Оборот;1000/);
  assert.match(csv, /День;Депозиты;Оборот/);
  assert.ok(csv.includes(new Date(at(1)).toISOString().slice(0, 10)));
  assert.ok(csv.includes('Игрок'));
  assert.match(csv, /Режим;Тип;Ставки;Выплаты;Остаток;RTP/);
  assert.match(csv, /cases;деньги;1000;940;60;94/);
});
