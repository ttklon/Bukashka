import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSeo, parseSeoHead } from '../src/shared/seo.ts';

const HEAD = (overrides = '') => `<!doctype html><html><head>
<title>BUBS DROP — кейсы CS2 с честными шансами</title>
<meta name="description" content="Открывай кейсы Counter-Strike 2 с официальными шансами Valve и проверяемой честностью." />
<meta property="og:title" content="BUBS DROP — кейсы CS2 с честными шансами" />
<meta property="og:description" content="Открывай кейсы Counter-Strike 2 с официальными шансами Valve и проверяемой честностью." />
<meta property="og:image" content="https://bubs.example/art/og-default.png" />
<meta property="og:url" content="https://bubs.example/cases" />
<meta property="og:type" content="website" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="https://bubs.example/art/og-default.png" />
<link rel="canonical" href="https://bubs.example/cases" />
${overrides}
</head><body></body></html>`;

test('OG: полный head проходит аудит', () => {
  const snapshot = parseSeoHead(HEAD());
  const audit = auditSeo(snapshot, { origin: 'https://bubs.example', path: '/cases' });
  assert.equal(audit.score, 100);
  assert.equal(audit.failed.length, 0);
});

test('OG: пустой и дублированный head не проходит', () => {
  const empty = parseSeoHead('<html><head></head></html>');
  const audit = auditSeo(empty, { origin: 'https://bubs.example', path: '/' });
  assert.ok(audit.score < 30);
  assert.ok(audit.failed.includes('og-image'));
  assert.ok(audit.failed.includes('title'));

  const duplicate = parseSeoHead(HEAD('<meta property="og:title" content="Дубликат" />'));
  const dupAudit = auditSeo(duplicate, { origin: 'https://bubs.example', path: '/cases' });
  assert.ok(dupAudit.failed.includes('single-title'));
  assert.equal(duplicate.ogTitleCount, 2);
});

test('OG: noindex и битый JSON-LD видны в проверках', () => {
  const snapshot = parseSeoHead(
    HEAD('<meta name="robots" content="noindex, nofollow" /><script type="application/ld+json">{oops</script>'),
  );
  const audit = auditSeo(snapshot, { origin: 'https://bubs.example', path: '/cases' });
  assert.ok(audit.failed.includes('robots'));
  assert.ok(audit.failed.includes('jsonld'));
});
