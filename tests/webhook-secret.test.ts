import assert from 'node:assert/strict';
import test from 'node:test';
import { checkWebhookSecret } from '../src/server/webhook.ts';

test('Crypto Pay: секрет принимается только из заголовка и совпадает точно', () => {
  assert.deepEqual(checkWebhookSecret('s3cret', 's3cret'), { ok: true });
  assert.deepEqual(checkWebhookSecret(undefined, 's3cret'), { ok: false, reason: 'secret_missing' });
  assert.deepEqual(checkWebhookSecret('other', 's3cret'), { ok: false, reason: 'secret_mismatch' });
  assert.deepEqual(checkWebhookSecret('s3cret', ''), { ok: false, reason: 'secret_not_configured' });
});
