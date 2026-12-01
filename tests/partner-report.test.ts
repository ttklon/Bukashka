import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPartnerReport, type PartnerReportRow } from '../src/shared/partner-report.ts';

const row = (patch: Partial<PartnerReportRow>): PartnerReportRow => ({
  id: 'p1',
  code: 'code',
  name: 'Партнёр',
  clicks: 0,
  signups: 0,
  credited: 0,
  deposits: 0,
  paid: 0,
  paid30d: 0,
  l2: 0,
  pending: 0,
  lastAt: null,
  tier: 'Старт',
  percent: 5,
  ...patch,
});

test('партнёры: пустая программа не рисует ложных алертов', () => {
  const report = buildPartnerReport({ rows: [], sources: [] });
  assert.equal(report.totals.partners, 0);
  assert.equal(report.totals.conversion, 0);
  assert.equal(report.totals.cac, 0);
  assert.deepEqual(report.alerts, []);
});

test('партнёры: воронка, EPC, CAC и концентрация считаются по деньгам', () => {
  const report = buildPartnerReport(
    {
      rows: [
        row({ id: 'a', name: 'Альфа', clicks: 100, signups: 20, credited: 10, deposits: 5_000, paid: 300, paid30d: 200, l2: 20 }),
        row({ id: 'b', name: 'Бета', clicks: 50, signups: 5, credited: 2, deposits: 1_000, paid: 100 }),
      ],
      sources: [
        { source: 'twitch', clicks: 90, signups: 18, credited: 9 },
        { source: 'youtube', clicks: 60, signups: 7, credited: 3 },
      ],
    },
    new Date('2026-11-30T12:00:00.000Z'),
  );
  assert.equal(report.totals.clicks, 150);
  assert.equal(report.totals.credited, 12);
  assert.equal(report.totals.conversion, 8);
  assert.equal(report.totals.epc, 2.67);
  assert.equal(report.totals.cac, 33);
  assert.equal(report.totals.commissionLoad, 6.7);
  assert.equal(report.totals.topShare, 75);
  assert.equal(report.totals.top3Share, 100);
  assert.match(report.alerts[0], /Топ-партнёр даёт 75%/);
  assert.equal(report.rows[0].name, 'Альфа');
});

test('партнёры: клики без депозита и остывшая программа попадают в алерты', () => {
  const cold = buildPartnerReport({
    rows: [row({ clicks: 30, credited: 0, paid: 0 })],
    sources: [],
  });
  assert.match(cold.alerts[0], /кликали/);
  assert.match(cold.rows[0] ? cold.alerts.join(' ') : '', /кликали/);

  const stale = buildPartnerReport({
    rows: [row({ clicks: 50, signups: 4, credited: 2, deposits: 900, paid: 40, paid30d: 0 })],
    sources: [],
  });
  assert.match(stale.alerts.join(' '), /30 дней/);
});

test('партнёры: канал считается по деньгам, а не только по кликам', () => {
  const report = buildPartnerReport(
    {
      rows: [row({ clicks: 100, signups: 10, credited: 5, deposits: 2_000, paid: 300 })],
      sources: [
        { source: 'twitch', clicks: 50, signups: 8, credited: 5, deposits: 2_000, paid: 250, paid30d: 200 },
        { source: 'youtube', clicks: 50, signups: 2, credited: 0, deposits: 0, paid: 0 },
      ],
      review: [
        {
          userId: 'u1',
          partnerId: 'p1',
          partnerName: 'Партнёр',
          inviteeName: 'Игрок',
          code: 'abc12345',
          source: 'twitch',
          deposited: 1_000,
          at: '2026-11-30T10:00:00.000Z',
          reason: 'same_ip',
        },
      ],
      rejected: 1,
    },
    new Date('2026-11-30T12:00:00.000Z'),
  );
  const twitch = report.sources.find((source) => source.source === 'twitch')!;
  assert.equal(twitch.epc, 5);
  assert.equal(twitch.cac, 50);
  assert.equal(twitch.conversion, 10);
  assert.equal(report.totals.review, 1);
  assert.equal(report.totals.rejected, 1);
  assert.match(report.alerts.join(' '), /на проверке/);
  assert.match(report.alerts.join(' '), /youtube: 50 кликов без единого депозита/);
});


test('партнёры: удержание и клоубэк видны в отчёте', () => {
  const now = new Date('2026-11-30T12:00:00.000Z');
  const report = buildPartnerReport(
    {
      rows: [row({ clicks: 10, signups: 2, credited: 2, deposits: 1_000, paid: 50, pending: 150 })],
      sources: [{ source: 'twitch', clicks: 10, signups: 2, credited: 2, deposits: 1_000, paid: 50 }],
      payouts: [
        {
          id: 'p-paid',
          partnerId: 'p1',
          partnerName: 'Партнёр',
          inviteeId: 'u1',
          inviteeCode: 'aaa11111',
          inviteeName: 'Игрок 1',
          amount: 50,
          percent: 5,
          level: 1,
          status: 'paid',
          createdAt: '2026-11-01T12:00:00.000Z',
          availableAt: '2026-11-08T12:00:00.000Z',
          paidAt: '2026-11-08T12:00:00.000Z',
          source: 'twitch',
        },
        {
          id: 'p-pending',
          partnerId: 'p1',
          partnerName: 'Партнёр',
          inviteeId: 'u2',
          inviteeCode: 'bbb22222',
          inviteeName: 'Игрок 2',
          amount: 150,
          percent: 5,
          level: 1,
          status: 'pending',
          createdAt: '2026-11-29T12:00:00.000Z',
          availableAt: '2026-12-06T12:00:00.000Z',
          source: 'twitch',
        },
      ],
    },
    now,
  );
  assert.equal(report.totals.pending, 150);
  assert.equal(report.totals.pendingCount, 1);
  assert.equal(report.payouts[0].id, 'p-pending', 'удержание показываем первым');
  assert.match(report.alerts.at(-1) ?? '', /1 комиссий на 150 капель в удержании/);
});

test('партнёры: аномалии каналов ловят выплаты без депозитов и дорогой CAC', () => {
  const report = buildPartnerReport({
    rows: [row({ clicks: 80, credited: 10, deposits: 6_000, paid: 910 })],
    sources: [
      { source: 'fraud', clicks: 5, credited: 1, deposits: 0, paid: 900 },
      { source: 'empty', clicks: 40, credited: 0, deposits: 0, paid: 0 },
      { source: 'cheap', clicks: 35, credited: 9, deposits: 6_000, paid: 10 },
    ],
  });
  assert.equal(report.anomalies[0].level, 'red');
  assert.match(report.anomalies[0].title, /выплаты без депозитов/);
  assert.ok(report.anomalies.some((entry) => entry.source === 'empty' && /сливает клики/.test(entry.title)));
  assert.ok(report.anomalies.every((entry) => entry.detail.length > 20));
});
