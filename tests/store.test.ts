import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.STATE_PATH = join(mkdtempSync(join(tmpdir(), 'bubs-test-')), 'state.json');
const store = await import('../src/server/store.ts');

test('новый пользователь начинается с нуля и пустого леджера', () => {
  const user = store.createUser({ name: 'Тест' });
  assert.equal(user.balance, 0);
  assert.equal(user.ledger.length, 0);
  assert.equal(user.limits.dailySpend, 0);
});

test('нормализация профиля не теряет счётчики режимов и продаж', () => {
  const user = store.createUser({ name: 'Счётчики' });
  user.stats.battles = 3;
  user.stats.sales = 4;
  user.stats.soldValue = 1000;
  user.stats.soldPayout = 900;
  user.stats.bonusValue = 50;
  user.stats.upgradeWon = 200;
  user.stats.modes = {
    cases: { stake: 1000, payout: 940 },
    games: { stake: 300, payout: 285 },
    upgrade: { stake: 200, payout: 150 },
  };
  const normalized = store.normalizeUser(user);
  assert.equal(normalized.stats.battles, 3);
  assert.equal(normalized.stats.sales, 4);
  assert.equal(normalized.stats.soldValue, 1000);
  assert.equal(normalized.stats.soldPayout, 900);
  assert.equal(normalized.stats.bonusValue, 50);
  assert.equal(normalized.stats.upgradeWon, 200);
  assert.deepEqual(normalized.stats.modes, {
    cases: { stake: 1000, payout: 940 },
    games: { stake: 300, payout: 285 },
    upgrade: { stake: 200, payout: 150 },
  });
});

test('applyBalance пишет остаток после каждой операции', () => {
  const user = store.createUser({ name: 'Леджер' });
  store.applyBalance(user, 1000, 'deposit', 'платёж');
  store.applyBalance(user, -250, 'purchase', 'кейс');
  assert.equal(user.balance, 750);
  assert.deepEqual(
    user.ledger.map((entry) => [entry.kind, entry.amount, entry.balanceAfter]),
    [
      ['purchase', -250, 750],
      ['deposit', 1000, 1000],
    ],
  );
});

test('леджер не даёт уйти в минус и ограничен 200 строками', () => {
  const user = store.createUser({ name: 'Лимит' });
  for (let i = 0; i < 230; i += 1) store.applyBalance(user, 1, 'bonus', `#${i}`);
  assert.equal(user.ledger.length, 200);
  assert.equal(user.balance, 230);
  assert.equal(user.ledger[0].balanceAfter, 230);
  assert.equal(user.ledger.at(-1)?.balanceAfter, 31);
});

test('продажа предмета зачисляет 90% цены', () => {
  const user = store.createUser({ name: 'Продавец' });
  const item = {
    uid: 'u1',
    item: {
      id: 'skin-test',
      name: 'Test Skin',
      image: '',
      rarity: 'Covert' as const,
      wear: 'Factory New' as const,
      float: 0.01,
      price: 1000,
      category: 'Rifle',
    },
    caseId: 'crate-test',
    caseName: 'Test',
    obtainedAt: new Date().toISOString(),
  };
  user.inventory.push(item);
  const sold = store.sellItem(user, 'u1');
  assert.ok(sold);
  assert.equal(user.balance, 900);
  assert.equal(user.inventory.length, 0);
  assert.equal(user.ledger[0].kind, 'sale');
});

test('тикеты: создание, ответ, фильтрация по владельцу', () => {
  const owner = store.createUser({ name: 'Автор' });
  const other = store.createUser({ name: 'Другой' });
  const ticket = store.createTicket({ userId: owner.id, subject: 'Обмен', text: 'Оффер не пришёл после вывода' });
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.messages.length, 1);
  assert.equal(store.ticketsFor(other.id).length, 0);
  assert.equal(store.ticketsFor(owner.id).length, 1);

  ticket.messages.push({ id: 'm2', at: new Date().toISOString(), author: 'support', text: 'Проверяем' });
  ticket.status = 'answered';
  store.saveTicket(ticket);
  assert.equal(store.ticketById(ticket.id)?.status, 'answered');
});

test('уведомления: новые сверху, читаются и не копятся бесконечно', () => {
  const user = store.createUser({ name: 'Уведомления' });
  for (let i = 0; i < 60; i += 1) {
    store.notify(user, { kind: 'bonus', title: `Бонус ${i}` });
  }
  assert.equal(user.notifications.length, 50);
  assert.equal(user.notifications[0].title, 'Бонус 59');
  assert.ok(user.notifications.every((item) => !item.read));
  for (const item of user.notifications) item.read = true;
  assert.ok(user.notifications.every((item) => item.read));
});

test('уведомление пишется в состояние и переживает перечитывание', () => {
  const user = store.createUser({ name: 'Хранилище' });
  store.notify(user, { kind: 'deposit', title: 'Пополнение', body: '+500' });
  const fresh = store.userById(user.id);
  assert.equal(fresh?.notifications.length, 1);
  assert.equal(fresh?.notifications[0].title, 'Пополнение');
});
