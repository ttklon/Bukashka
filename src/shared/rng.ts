import { createHash, createHmac, randomBytes } from 'node:crypto';

/** Детерминированные утилиты: никакой случайности на клиенте, только здесь. */

export const hash256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const hmac256 = (key: string, value: string) =>
  createHmac('sha256', key).update(value).digest('hex');

export const newServerSeed = () => randomBytes(32).toString('hex');
export const newClientSeed = () => randomBytes(8).toString('hex');

/** Первые 4 байта hex-строки -> целое 0..2^32-1 -> [0,1). */
export function hexToUnit(hex: string, offset = 0): number {
  const slice = hex.slice(offset * 8, offset * 8 + 8);
  return parseInt(slice, 16) / 0x1_0000_0000;
}

export function hexToInt(hex: string, offset = 0): number {
  return parseInt(hex.slice(offset * 8, offset * 8 + 8), 16);
}

/**
 * Provably fair: roll = HMAC_SHA256(serverSeed, clientSeed:nonce:context).
 * Клиент видит sha256(serverSeed) до игры и может пересчитать roll после ротации сида.
 */
export function provableRoll(serverSeed: string, clientSeed: string, nonce: number, context: string) {
  return hmac256(serverSeed, `${clientSeed}:${nonce}:${context}`);
}

/** Стабильный хеш строки в 0..1 — для производных цен и «характера» предмета. */
export function stableUnit(seedText: string): number {
  const hex = hash256(seedText).slice(0, 8);
  return parseInt(hex, 16) / 0x1_0000_0000;
}
