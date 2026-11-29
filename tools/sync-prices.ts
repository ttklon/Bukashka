/**
 * Снимок цен Steam Market → data/prices.json.
 *
 * Каталог читает этот файл при старте: цена предмета = цена скина из снимка × коэффициент износа.
 * Пока файла нет, работает честная оценка по редкости с пометкой `estimate` в `/api/stats`.
 *
 * Запуск на VPS (cron раз в сутки, ночью):
 *   npm run sync-prices -- --limit 1305 --delay 2500
 *   npm run sync-prices -- --dry --limit 5            # проверка без записи
 *   npm run sync-prices -- --source http://127.0.0.1:4012   # локальный стенд
 *
 * Ключи не нужны: priceoverview — публичный эндпоинт витрины Steam.
 * Скрипт уважает лимиты: последовательные запросы с паузой, backoff на 429 и частичное сохранение.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { WEAR_FACTOR, getCase, listCases, wearFromFloat } from '../src/shared/catalog.ts';
import { stableUnit } from '../src/shared/rng.ts';
import { parsePrice } from '../src/shared/steam-price.ts';
import type { Skin, Wear } from '../src/shared/types.ts';

export {};

const args = new Map<string, string | true>();
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index += 1) {
  const raw = argv[index];
  if (!raw.startsWith('--')) continue;
  const [key, ...rest] = raw.slice(2).split('=');
  if (rest.length) {
    args.set(key, rest.join('='));
    continue;
  }
  const next = argv[index + 1];
  if (next !== undefined && !next.startsWith('--')) {
    args.set(key, next);
    index += 1;
  } else {
    args.set(key, true);
  }
}

const num = (key: string, fallback: number) => {
  const value = args.get(key);
  return typeof value === 'string' && Number.isFinite(Number(value)) ? Number(value) : fallback;
};

const OUT = String(args.get('out') ?? 'data/prices.json');
const BASE = String(args.get('source') ?? process.env.PRICE_SOURCE_URL ?? 'https://steamcommunity.com');
const CURRENCY = String(args.get('currency') ?? process.env.STEAM_CURRENCY ?? '5');
const DELAY = Math.max(300, num('delay', 2500));
const LIMIT = Math.max(1, num('limit', 2000));
const RETRIES = Math.max(0, num('retries', 3));
const DRY = args.has('dry');
const FORCE = args.has('force');
const MAX_FAIL_RATIO = 0.2;

interface Snapshot {
  updatedAt: string;
  source: string;
  currency: string;
  prices: Record<string, number>;
  failed?: string[];
}

function readSnapshot(): Snapshot {
  if (!existsSync(OUT)) {
    return { updatedAt: '', source: 'steam-market', currency: 'RUB', prices: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(OUT, 'utf8')) as Partial<Snapshot>;
    return {
      updatedAt: parsed.updatedAt ?? '',
      source: parsed.source ?? 'steam-market',
      currency: parsed.currency ?? 'RUB',
      prices: parsed.prices ?? {},
      failed: parsed.failed ?? [],
    };
  } catch {
    return { updatedAt: '', source: 'steam-market', currency: 'RUB', prices: {} };
  }
}

const marketHash = (skin: Skin, wear: Wear) => `${skin.name} (${wear})`;

interface Target {
  skin: Skin;
  wear: Wear;
  name: string;
}

function targets(): Target[] {
  const seen = new Map<string, Target>();
  for (const summary of listCases()) {
    const details = getCase(summary.id);
    if (!details) continue;
    for (const entry of details.contents) {
      if (seen.has(entry.skin.id)) continue;
      const wear = wearFromFloat(stableUnit(`${entry.skin.id}:float`));
      seen.set(entry.skin.id, { skin: entry.skin, wear, name: marketHash(entry.skin, wear) });
    }
  }
  return [...seen.values()];
}

async function priceOf(name: string): Promise<{ price: number | null; rateLimited: boolean }> {
  const url = `${BASE}/market/priceoverview/?appid=730&currency=${CURRENCY}&market_hash_name=${encodeURIComponent(name)}`;
  const response = await fetch(url, {
    headers: {
      'accept-language': 'ru-RU,ru;q=0.9',
      'user-agent': 'BUBS-DROP price sync (https://github.com/ttklon/Bukashka)',
    },
  });
  if (response.status === 429 || response.status === 503) return { price: null, rateLimited: true };
  if (!response.ok) return { price: null, rateLimited: false };
  let payload: { success?: boolean; lowest_price?: string; median_price?: string };
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    return { price: null, rateLimited: false };
  }
  if (!payload.success) return { price: null, rateLimited: false };
  return { price: parsePrice(payload.lowest_price ?? payload.median_price), rateLimited: false };
}

function save(snapshot: Snapshot) {
  if (DRY) return;
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(snapshot, null, 2)}\n`);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const snapshot = readSnapshot();
const all = targets();
const pending = FORCE ? all : all.filter((target) => !(snapshot.prices[target.skin.id] > 0));
const list = pending.slice(0, LIMIT);
const failed: string[] = [];
let updated = 0;
const skipped = all.length - pending.length;

console.log(
  `Цены Steam → ${OUT}${DRY ? ' (dry-run)' : ''}: ${list.length} предметов, пауза ${DELAY} мс, валюта ${CURRENCY}`,
);

for (const [index, target] of list.entries()) {
  const prefix = `[${index + 1}/${list.length}] ${target.name}`;

  let result: { price: number | null; rateLimited: boolean } = { price: null, rateLimited: false };
  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    try {
      result = await priceOf(target.name);
    } catch (error) {
      console.warn(`${prefix}: сеть — ${(error as Error).message}`);
      result = { price: null, rateLimited: false };
    }
    if (result.price) break;
    if (result.rateLimited) {
      const wait = Math.min(120_000, 15_000 * 2 ** attempt);
      console.warn(`${prefix}: Steam ограничил частоту, пауза ${Math.round(wait / 1000)} с`);
      await sleep(wait);
      continue;
    }
    if (attempt < RETRIES) await sleep(2000 * (attempt + 1));
  }

  if (result.price) {
    // В снимке храним базовую цену скина (FN), а износ применяется в каталоге.
    const base = Math.max(1, Math.round(result.price / (WEAR_FACTOR[target.wear] ?? 1)));
    snapshot.prices[target.skin.id] = base;
    updated += 1;
    console.log(`${prefix}: ${result.price} ₽ → база ${base} ₽`);
  } else {
    failed.push(target.name);
    console.warn(`${prefix}: цены нет — оставляем прежнюю`);
  }

  if ((updated + failed.length) % 25 === 0) {
    snapshot.updatedAt = new Date().toISOString();
    snapshot.failed = failed.slice(-50);
    save(snapshot);
  }

  await sleep(DELAY);
}

snapshot.updatedAt = new Date().toISOString();
snapshot.source = 'steam-market';
snapshot.failed = failed.slice(-50);
save(snapshot);

console.log(
  `Готово: обновлено ${updated}, пропущено ${skipped}, без цены ${failed.length} из ${list.length}. ` +
    (DRY ? 'Файл не записан (--dry).' : `Записано в ${OUT}.`),
);
if (list.length > 0 && failed.length / list.length > MAX_FAIL_RATIO) {
  console.error(`Слишком много ошибок (${failed.length}/${list.length}) — проверьте доступ к Steam.`);
  process.exit(1);
}
