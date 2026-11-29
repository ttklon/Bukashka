import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWebhookSource, ipAllowed, normalizeIp, parseAllowlist } from '../src/server/webhook.ts';

test('IP нормализуется: порт, скобки, IPv4-mapped', () => {
  assert.equal(normalizeIp('185.71.76.1'), '185.71.76.1');
  assert.equal(normalizeIp('185.71.76.1:54321'), '185.71.76.1');
  assert.equal(normalizeIp('[2a02:5180::1]:443'), '2a02:5180::1');
  assert.equal(normalizeIp('::ffff:10.0.0.7'), '10.0.0.7');
});

test('CIDR-диапазоны IPv4 и IPv6 матчатся по границам', () => {
  const list = parseAllowlist('185.71.76.0/27, 2a02:5180::/32, 10.1.2.3');
  assert.equal(list.length, 3);
  assert.ok(ipAllowed('185.71.76.0', list));
  assert.ok(ipAllowed('185.71.76.31', list));
  assert.ok(!ipAllowed('185.71.76.32', list));
  assert.ok(!ipAllowed('185.71.75.255', list));
  assert.ok(ipAllowed('2a02:5180:ffff::9', list));
  assert.ok(!ipAllowed('2a02:5181::1', list));
  assert.ok(ipAllowed('10.1.2.3', list));
  assert.ok(!ipAllowed('10.1.2.4', list));
});

test('пустой список выключает фильтр, мусор игнорируется', () => {
  assert.ok(ipAllowed('203.0.113.5', parseAllowlist('')));
  assert.equal(parseAllowlist('garbage, 192.168.0.0/33, 1.2.3.4/40').length, 0);
  assert.ok(ipAllowed('192.0.2.9', parseAllowlist('192.0.2.77/24')));
});

test('проверка источника: IP, User-Agent, порядок причин', () => {
  const list = parseAllowlist('192.0.2.0/24');
  assert.deepEqual(checkWebhookSource({ ip: '192.0.2.10', userAgent: 'YooKassa', allowlist: list, userAgentNeedle: 'yookassa' }), { ok: true });
  assert.deepEqual(checkWebhookSource({ ip: '198.51.100.1', userAgent: 'YooKassa', allowlist: list }), { ok: false, reason: 'ip_not_allowed' });
  assert.deepEqual(checkWebhookSource({ ip: '192.0.2.10', allowlist: list, userAgentNeedle: '*' }), { ok: false, reason: 'user_agent_missing' });
  assert.deepEqual(checkWebhookSource({ ip: '192.0.2.10', userAgent: 'curl/8', allowlist: list, userAgentNeedle: 'yookassa' }), {
    ok: false,
    reason: 'user_agent_mismatch',
  });
  assert.deepEqual(checkWebhookSource({ ip: '192.0.2.10', userAgent: 'x', allowlist: list }), { ok: true });
});
