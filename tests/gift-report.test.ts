import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGiftReport,
  giftCategory,
  giftReportCsv,
  giftShareAlert,
  type GiftLedgerRow,
} from '../src/shared/gift-report.ts';

const now = new Date('2026-11-30T12:00:00.000Z').getTime();
const row = (
  id: string,
  userName: string,
  at: string,
  amount: number,
  note: string,
  kind = 'bonus',
): GiftLedgerRow => ({ userId: id, userName, at, amount, note, kind });

test('подарки: категории по заметкам леджера, dev-баланс не считается', () => {
  assert.equal(giftCategory('приветственный бонус'), 'welcome');
  assert.equal(giftCategory('бонус к первому пополнению'), 'deposit');
  assert.equal(giftCategory('капля дня'), 'daily');
  assert.equal(giftCategory('рейкбек за неделю'), 'rakeback');
  assert.equal(giftCategory('квест: open-3'), 'quest');
  assert.equal(giftCategory('награда за уровень 5'), 'level');
  assert.equal(giftCategory('гонка недели 2026-W48'), 'race');
  assert.equal(giftCategory('промокод BUBS'), 'promo');
  assert.equal(giftCategory('гарантия первого кейса · Prisma Case'), 'guarantee');
  assert.equal(giftCategory('стартовый баланс'), null);
  assert.equal(giftCategory('что-то новое'), 'other');
});

test('подарки: период, категории, дни и получатели', () => {
  const ledger = [
    row('u1', 'Аня', '2026-11-30T09:00:00.000Z', 300, 'приветственный бонус'),
    row('u1', 'Аня', '2026-11-30T10:00:00.000Z', 150, 'капля дня'),
    row('u1', 'Аня', '2026-11-29T10:00:00.000Z', 50, 'рейкбек за неделю'),
    row('u2', 'Боб', '2026-11-28T10:00:00.000Z', 75, 'квест: open-3'),
    row('u2', 'Боб', '2026-11-27T10:00:00.000Z', 2, 'гарантия первого кейса · Prisma Case'),
    row('u3', 'Гость', '2026-11-26T10:00:00.000Z', 500, 'промокод BUBS'),
    row('u3', 'Гость', '2026-11-25T10:00:00.000Z', 100, 'награда за уровень 5'),
    row('u2', 'Боб', '2026-11-24T10:00:00.000Z', 200, 'гонка недели 2026-W47'),
    row('u1', 'Аня', '2026-11-01T10:00:00.000Z', 9_999, 'приветственный бонус'),
    row('u1', 'Аня', '2026-11-30T11:00:00.000Z', 9_999, 'стартовый баланс'),
    row('u1', 'Аня', '2026-11-30T11:30:00.000Z', -50, 'списание'),
    row('u1', 'Аня', '2026-11-30T11:40:00.000Z', 40, 'пополнение', 'deposit'),
  ];
  const report = buildGiftReport({
    ledger,
    freeCases: [
      { userId: 'u1', userName: 'Аня', at: '2026-11-30T08:00:00.000Z', value: 40 },
      { userId: 'u2', userName: 'Боб', at: '2026-11-10T08:00:00.000Z', value: 300 },
    ],
    days: 7,
    now,
    turnover: 10_000,
  });
  assert.equal(report.days, 7);
  assert.equal(report.ledgerTotal, 1_377);
  assert.equal(report.freeCaseValue, 40);
  assert.equal(report.totalCost, 1_417);
  assert.equal(report.uniqueUsers, 3);
  assert.equal(report.freeCaseCount, 1);
  assert.equal(report.series.length, 7);
  assert.equal(report.series.at(-1)?.date, '2026-11-30');
  assert.equal(report.series.at(-1)?.total, 490);
  assert.equal(report.shareOfTurnover, 14.17);
  assert.equal(report.averagePerUser, 472.33);
  assert.equal(report.categories[0].id, 'promo');
  assert.equal(report.categories[0].amount, 500);
  assert.equal(report.top[0].name, 'Гость');
  assert.equal(report.top[0].amount, 600);
});

test('подарки: пустой период и CSV без падения', () => {
  const report = buildGiftReport({ ledger: [], days: 7, now });
  assert.equal(report.totalCost, 0);
  assert.equal(report.uniqueUsers, 0);
  assert.equal(report.shareOfTurnover, 0);
  assert.equal(report.series.length, 7);
  const csv = giftReportCsv(report);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /Всего подарено;0/);
  assert.match(csv, /день;бонусы;кейс дня;всего/);
});

test('подарки: алерт срабатывает по доле и не шумит на мелких суммах', () => {
  const report = {
    ...buildGiftReport({ ledger: [], days: 7, turnover: 10_000 }),
    totalCost: 3_000,
    turnover: 10_000,
    shareOfTurnover: 30,
  };
  assert.equal(giftShareAlert(report), null);

  const loud = { ...report, totalCost: 8_000, shareOfTurnover: 80 };
  const alert = giftShareAlert(loud);
  assert.equal(alert?.level, 'red');
  assert.match(alert?.title ?? '', /80/);

  const quiet = { ...report, totalCost: 6_000, shareOfTurnover: 12 };
  assert.equal(giftShareAlert(quiet), null);

  const amber = { ...report, totalCost: 6_000, shareOfTurnover: 16 };
  assert.equal(giftShareAlert(amber)?.level, 'amber');

  const noTurnover = { ...report, totalCost: 6_000, turnover: 0, shareOfTurnover: 0 };
  assert.equal(giftShareAlert(noTurnover)?.id, 'gift_share_no_turnover');
});
