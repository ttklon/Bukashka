import assert from 'node:assert/strict';
import test from 'node:test';
import { withdrawalEta } from '../src/shared/withdrawal-eta.ts';

const base = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-04T10:00:00.000Z' };

test('вывод: очередь и ориентир считаются от создания', () => {
  const eta = withdrawalEta({ ...base, status: 'pending', queueAhead: 3, holdHours: 2, etaHours: 48 });
  assert.equal(eta.tone, 'wait');
  assert.equal(eta.etaAt, '2026-12-03T02:00:00.000Z');
  assert.match(eta.label, /^Ориентир:/);
  assert.match(eta.detail, /3 заявки/);
  assert.match(eta.detail, /2 ч паузы/);
});

test('вывод: без настроенного срока не выдумываем дату', () => {
  const eta = withdrawalEta({ ...base, status: 'pending', etaHours: 0, queueAhead: 0 });
  assert.equal(eta.etaAt, null);
  assert.equal(eta.label, 'Срок не обещаем');
  assert.match(eta.detail, /первые в очереди/);
});

test('вывод: ручная проверка и оффер важнее очереди', () => {
  const hold = withdrawalEta({ ...base, status: 'hold', queueAhead: 9, etaHours: 48 });
  assert.equal(hold.tone, 'action');
  assert.equal(hold.etaAt, null);
  assert.match(hold.detail, /ручной проверки/);

  const sent = withdrawalEta({ ...base, status: 'sent', etaHours: 48 });
  assert.equal(sent.tone, 'action');
  assert.match(sent.detail, /Steam/);
});

test('вывод: завершённые состояния', () => {
  const done = withdrawalEta({ ...base, status: 'done' });
  assert.equal(done.tone, 'done');
  assert.match(done.detail, /Завершено/);

  assert.equal(withdrawalEta({ ...base, status: 'cancelled' }).tone, 'muted');
  assert.equal(withdrawalEta({ ...base, status: 'failed' }).tone, 'action');
  assert.equal(withdrawalEta({ ...base, status: 'pending', createdAt: 'bad' }).tone, 'muted');
});

test('вывод: фактическая медиана не складывается с паузой повторно', () => {
  const eta = withdrawalEta({
    ...base,
    status: 'pending',
    holdHours: 24,
    etaHours: 6,
    etaSource: 'observed',
    etaSample: 12,
    etaP90Hours: 9,
  });
  assert.equal(eta.etaAt, '2026-12-01T06:00:00.000Z');
  assert.match(eta.detail, /По 12 выдачам медиана 6 ч, p90 9 ч/);
  assert.doesNotMatch(eta.detail, /24 ч паузы/);
});
