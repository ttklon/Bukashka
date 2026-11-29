/**
 * TOTP (RFC 6238) для админки: HMAC-SHA1, 6 цифр, шаг 30 секунд.
 * Секрет — Base32 из приложения-аутентификатора (Google Authenticator, 1Password, Aegis).
 */

import { createHmac } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '').replace(/=+$/, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function totp(secret: string, timestamp = Date.now(), step = 30, digits = 6): string {
  const counter = Math.floor(timestamp / 1000 / step);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', decodeBase32(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(code % 10 ** digits).padStart(digits, '0');
}

export function verifyTotp(secret: string, code: string, window = 1, timestamp = Date.now()): boolean {
  if (!secret) return false;
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  for (let offset = -window; offset <= window; offset += 1) {
    if (totp(secret, timestamp + offset * 30_000) === clean) return true;
  }
  return false;
}

/** Из otpauth:// ссылки или сырого секрета достаём Base32. */
export function totpSecretFrom(input: string): string {
  const value = input.trim();
  if (!value) return '';
  if (value.startsWith('otpauth://')) {
    const url = new URL(value);
    return (url.searchParams.get('secret') ?? '').toUpperCase();
  }
  return value.toUpperCase();
}
