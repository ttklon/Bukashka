import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PARTNER_TIERS,
  REFERRAL_HOLD_DAYS,
  referralHoldUntil,
  normalizeReferralSource,
  partnerPercent,
  partnerTierFor,
  partnerView,
  referralGuard,
  referralLink,
} from '../src/shared/partner.ts';

test('партнёр: три уровня и рост процента от базы 5 %', () => {
  assert.equal(PARTNER_TIERS.length, 3);
  assert.equal(partnerTierFor(0).id, 'starter');
  assert.equal(partnerTierFor(4).id, 'starter');
  assert.equal(partnerTierFor(5).id, 'partner');
  assert.equal(partnerTierFor(19).id, 'partner');
  assert.equal(partnerTierFor(20).id, 'ambassador');
  assert.equal(partnerPercent(5, 0), 5);
  assert.equal(partnerPercent(5, 5), 7);
  assert.equal(partnerPercent(5, 20), 10);
});

test('партнёр: прогресс до следующего уровня и максимум', () => {
  const start = partnerView(5, 2);
  assert.equal(start.next?.id, 'partner');
  assert.equal(start.toNext, 3);
  assert.equal(start.progress, 0.4);
  assert.equal(start.nextPercent, 7);

  const top = partnerView(5, 200);
  assert.equal(top.next, null);
  assert.equal(top.progress, 1);
  assert.equal(top.percent, 10);
});

test('партнёр: база ограничена и масштабирует уровни', () => {
  assert.equal(partnerPercent(4, 20), 8);
  assert.equal(partnerPercent(6, 0), 6);
  assert.equal(partnerPercent(100, 20), 20);
  assert.equal(partnerPercent(0, 20), 0);
});

test('UTM-метка нормализуется и не ломает ссылку', () => {
  assert.equal(normalizeReferralSource(' YouTube '), 'youtube');
  assert.equal(normalizeReferralSource('https://t.me/bubs'), 't-me-bubs');
  assert.equal(normalizeReferralSource(''), 'direct');
  assert.equal(normalizeReferralSource('Привет мир'), 'direct');
  assert.equal(normalizeReferralSource('a'.repeat(80)).length, 24);

  assert.equal(referralLink('https://bubsdrop.fan/', 'ABC123', 'youtube'), 'https://bubsdrop.fan/?ref=ABC123&utm_source=youtube');
  assert.equal(referralLink('https://bubsdrop.fan', 'ABC123', 'direct'), 'https://bubsdrop.fan/?ref=ABC123');
});

test('партнёр: своя сессия и совпавший IP не получают комиссию молча', () => {
  assert.deepEqual(
    referralGuard({ sessionUserId: 'partner-1', referrerId: 'partner-1' }),
    { action: 'ignore', reason: 'self_click' },
  );
  assert.deepEqual(
    referralGuard({
      sessionUserId: 'buyer-2',
      referrerId: 'partner-1',
      inviteeIp: '::ffff:203.0.113.9',
      referrerRegIp: '203.0.113.9',
    }),
    { action: 'hold', reason: 'same_ip' },
  );
  assert.deepEqual(
    referralGuard({
      inviteeIp: '198.51.100.7',
      referrerId: 'partner-1',
      referrerRegIp: '203.0.113.9',
      referrerLastIp: '203.0.113.10',
    }),
    { action: 'allow', reason: null },
  );
  assert.deepEqual(referralGuard({ inviteeIp: '', referrerRegIp: null }), { action: 'allow', reason: null });
});


test('партнёры: комиссия держится ровно 7 дней', () => {
  assert.equal(REFERRAL_HOLD_DAYS, 7);
  const created = Date.parse('2026-11-30T12:00:00.000Z');
  assert.equal(referralHoldUntil(created), '2026-12-07T12:00:00.000Z');
  assert.equal(
    Date.parse(referralHoldUntil(created)) - created,
    REFERRAL_HOLD_DAYS * 86_400_000,
  );
});
