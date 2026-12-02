import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOwnerDigest } from '../src/shared/digest.ts';
import { streakCostAlert } from '../src/shared/streak.ts';

const base = {
  day: '30.11',
  time: '09:00 UTC',
  stakes: 12_340,
  payout: 10_200,
  bonuses: 450,
  deposits: 5_000,
  newUsers: 7,
  active: 23,
  partnerPayout: 320,
  pendingWithdrawals: 2,
  oldestWithdrawalHours: 1.5,
  pendingDeposits: 0,
  kycPending: 0,
  openTickets: 1,
};

test('дайджест: считает GGR, NET и очередь', () => {
  const text = buildOwnerDigest(base);
  assert.match(text, /GGR 2\s140 · NET 1\s690/);
  assert.match(text, /ставки 12\s340 · выдача 10\s200/);
  assert.match(text, /бонусы 450 · партнёрам 320/);
  assert.match(text, /вывод 2 \(1,5 ч\)/);
  assert.match(text, /30\.11 · 09:00 UTC/);
});

test('дайджест: показывает кейс дня только когда были выдачи', () => {
  const quiet = buildOwnerDigest(base);
  assert.doesNotMatch(quiet, /кейс дня/);

  const active = buildOwnerDigest({ ...base, freeCaseClaims: 12, freeCaseValue: 1_180 });
  assert.match(active, /кейс дня 12 · выдано 1\s180/);
});

test('дайджест: показывает режимы прошлого дня и их остаток', () => {
  const text = buildOwnerDigest({
    ...base,
    modesDay: '29.11',
    modes: [
      { label: 'кейсы', stake: 10_000, payout: 9_400, net: 600, rtp: 0.94 },
      { label: 'мини-игры', stake: 4_000, payout: 4_200, net: -200, rtp: 1.05 },
      { label: 'апгрейд', stake: 0, payout: 0, net: 0, rtp: null },
    ],
  });
  assert.match(text, /режимы 29\.11:/);
  assert.match(text, /кейсы 10\s000 → 9\s400 · остаток \+600 · RTP 94,0%/);
  assert.match(text, /мини-игры 4\s000 → 4\s200 · остаток −200 · RTP 105,0%/);
  assert.doesNotMatch(text, /апгрейд/);
});

test('дайджест: ограничивает алерты и не пропускает мусор', () => {
  const text = buildOwnerDigest({
    ...base,
    alerts: ['первый', '   ', 'второй', 'третий', 'четвёртый'],
    adminUrl: 'javascript:alert(1)',
  });
  assert.match(text, /! первый/);
  assert.match(text, /! второй/);
  assert.match(text, /! третий/);
  assert.doesNotMatch(text, /четвёртый|javascript/);
});

test('дайджест: нули и отрицательный GGR не дают NaN', () => {
  const text = buildOwnerDigest({
    ...base,
    stakes: 0,
    payout: 0,
    bonuses: 0,
    deposits: 0,
    newUsers: 0,
    active: 0,
    partnerPayout: 0,
    pendingWithdrawals: 0,
    oldestWithdrawalHours: 0,
    pendingDeposits: 0,
    kycPending: 0,
    openTickets: 0,
    adminUrl: 'https://bubsdrop.fan/admin',
  });
  assert.doesNotMatch(text, /NaN|undefined/);
  assert.match(text, /https:\/\/bubsdrop\.fan\/admin/);
});

test('дайджест: партнёрская неделя показывает деньги и лучший канал', () => {
  const text = buildOwnerDigest({
    ...base,
    partnerWeekInvited: 4,
    partnerWeekCredited: 2,
    partnerWeekPaid: 180,
    partnerWeekSource: 'twitch',
  });
  assert.match(text, /партнёрка 7 дн: \+4 · 2 с депозитом · выплаты 180 · канал twitch/);
  assert.doesNotMatch(buildOwnerDigest(base), /партнёрка 7 дн/);
});

test('дайджест: здоровье OG, леджера и серии печатается только при наличии', () => {
  const quiet = buildOwnerDigest(base);
  assert.doesNotMatch(quiet, /OG |леджер:|серия:/);
  const text = buildOwnerDigest({
    ...base,
    ogStatus: 'OG 52/52 · средний 100 · замечаний 0',
    ledgerStatus: 'леджер: совпадение 100% за 24 ч',
    streakStatus: 'серия: наград 3 · 150 капель',
    funnelStatus: 'вывод: 111/120 ниже минимума · застряло 4206',
  });
  assert.match(text, /OG 52\/52/);
  assert.match(text, /совпадение 100%/);
  assert.match(text, /серия: наград 3/);
  assert.match(text, /вывод: 111\/120/);
});

test('серия: алерт стоимости срабатывает только после порога', () => {
  assert.equal(streakCostAlert(0, 10_000), null);
  assert.equal(streakCostAlert(100, 10_000), null);
  const amber = streakCostAlert(200, 10_000);
  assert.equal(amber?.level, 'amber');
  const red = streakCostAlert(400, 10_000);
  assert.equal(red?.level, 'red');
  assert.match(red?.detail ?? '', /STREAK_REWARD/);
});
