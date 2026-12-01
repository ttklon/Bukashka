/**
 * Проверка источника вебхука платёжного провайдера.
 *
 * ЮKassa не подписывает уведомления, поэтому единственные доступные опоры — адрес отправителя
 * (список сетей) и User-Agent. Тело всё равно не считается доверенным: обработчик перепроверяет
 * платёж через API провайдера. Эта проверка — дополнительный слой, а не замена перепроверке.
 *
 * `YOOKASSA_WEBHOOK_IPS` — через запятую IP или CIDR (IPv4/IPv6), например:
 *   `185.71.76.0/27, 185.71.77.0/27, 2a02:5180::/32`
 * Пустое значение = фильтр выключен (для локальной разработки и первых запусков).
 *
 * `YOOKASSA_WEBHOOK_UA` — подстрока User-Agent (регистр не важен). `*` требует непустой User-Agent.
 * Пусто = проверка User-Agent выключена.
 */

import { timingSafeEqual } from 'node:crypto';

interface Cidr {
  version: 4 | 6;
  base: bigint;
  bits: number;
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function parseIPv4(value: string): bigint | null {
  const match = value.match(IPV4);
  if (!match) return null;
  let result = 0n;
  for (let index = 1; index <= 4; index += 1) {
    const part = Number(match[index]);
    if (!Number.isInteger(part) || part < 0 || part > 255) return null;
    result = (result << 8n) | BigInt(part);
  }
  return result;
}

function parseIPv6(value: string): bigint | null {
  const zone = value.indexOf('%');
  const clean = zone >= 0 ? value.slice(0, zone) : value;
  if (!clean.includes(':')) return null;
  const halves = clean.split('::');
  if (halves.length > 2) return null;
  const parseGroups = (chunk: string): string[] => (chunk ? chunk.split(':') : []);
  const head = parseGroups(halves[0] ?? '');
  const tail = halves.length === 2 ? parseGroups(halves[1] ?? '') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => '0'), ...tail];
  if (groups.length !== 8) return null;
  let result = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    result = (result << 16n) | BigInt(parseInt(group, 16));
  }
  return result;
}

/** Убирает порт, скобки и IPv4-mapped префикс: `[::ffff:1.2.3.4]:80` → `1.2.3.4`. */
export function normalizeIp(raw: string): string {
  let value = raw.trim();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end > 0) value = value.slice(1, end);
  } else if ((value.match(/:/g) ?? []).length === 1) {
    value = value.slice(0, value.indexOf(':'));
  }
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  return (mapped?.[1] ?? value).toLowerCase();
}

export function parseAllowlist(spec: string): Cidr[] {
  const entries: Cidr[] = [];
  for (const raw of spec.split(',')) {
    const entry = raw.trim().toLowerCase();
    if (!entry) continue;
    const [address, prefixRaw] = entry.split('/');
    const ip = normalizeIp(address);
    const v4 = parseIPv4(ip);
    const v6 = v4 === null ? parseIPv6(ip) : null;
    if (v4 === null && v6 === null) continue;
    const maxBits = v4 === null ? 128 : 32;
    const bits = prefixRaw === undefined ? maxBits : Number(prefixRaw);
    if (!Number.isInteger(bits) || bits < 0 || bits > maxBits) continue;
    const version = v4 === null ? 6 : 4;
    const width = version === 4 ? 32 : 128;
    const all = version === 4 ? MASK32 : MASK128;
    const value = v4 ?? (v6 as bigint);
    const mask = bits === 0 ? 0n : (all << BigInt(width - bits)) & all;
    // Хост-биты в записи вида 192.0.2.77/24 отбрасываем: админ имел в виду сеть.
    entries.push({ version, base: value & mask, bits });
  }
  return entries;
}

const MASK32 = (1n << 32n) - 1n;
const MASK128 = (1n << 128n) - 1n;

function inRange(ip: bigint, version: 4 | 6, cidr: Cidr): boolean {
  if (version !== cidr.version) return false;
  const width = version === 4 ? 32 : 128;
  const all = version === 4 ? MASK32 : MASK128;
  const shift = BigInt(width - cidr.bits);
  const mask = cidr.bits === 0 ? 0n : (all << shift) & all;
  return (ip & mask) === (cidr.base & mask);
}

export function ipAllowed(ip: string, allowlist: Cidr[]): boolean {
  if (allowlist.length === 0) return true;
  const value = normalizeIp(ip);
  const v4 = parseIPv4(value);
  const v6 = v4 === null ? parseIPv6(value) : null;
  if (v4 === null && v6 === null) return false;
  return allowlist.some((cidr) => inRange(v4 ?? (v6 as bigint), v4 === null ? 6 : 4, cidr));
}

export type WebhookRejection = 'ip_not_allowed' | 'user_agent_missing' | 'user_agent_mismatch';

export interface WebhookCheckInput {
  ip?: string;
  userAgent?: string;
  allowlist: Cidr[];
  userAgentNeedle?: string;
}

export function checkWebhookSource(input: WebhookCheckInput): { ok: true } | { ok: false; reason: WebhookRejection } {
  if (!ipAllowed(input.ip ?? '', input.allowlist)) return { ok: false, reason: 'ip_not_allowed' };
  const needle = (input.userAgentNeedle ?? '').trim().toLowerCase();
  if (!needle) return { ok: true };
  const agent = (input.userAgent ?? '').trim();
  if (needle === '*') {
    return agent ? { ok: true } : { ok: false, reason: 'user_agent_missing' };
  }
  if (!agent) return { ok: false, reason: 'user_agent_missing' };
  return agent.toLowerCase().includes(needle) ? { ok: true } : { ok: false, reason: 'user_agent_mismatch' };
}

/**
 * Секрет Crypto Pay нельзя держать в пути URL: прокси и журналы сохраняют путь
 * целиком. Сравниваем заголовок `X-Crypto-Pay-Secret` за постоянное время.
 * Пустой ожидаемый секрет = приём выключен: не превращаем забытую настройку в «пускает всех».
 */
export function checkWebhookSecret(
  receivedRaw: string | undefined,
  expectedRaw: string,
): { ok: true } | { ok: false; reason: 'secret_not_configured' | 'secret_missing' | 'secret_mismatch' } {
  const expected = (expectedRaw ?? '').trim();
  if (!expected) return { ok: false, reason: 'secret_not_configured' };
  const received = (receivedRaw ?? '').trim();
  if (!received) return { ok: false, reason: 'secret_missing' };
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return { ok: false, reason: 'secret_mismatch' };
  return timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'secret_mismatch' };
}
