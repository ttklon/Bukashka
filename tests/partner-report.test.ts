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
