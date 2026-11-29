import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CaseDetails, CaseItem, CaseSummary, Item, Rarity, Skin, Wear } from './types.ts';
import { stableUnit } from './rng.ts';

const catalogPath = fileURLToPath(new URL('../../data/catalog.json', import.meta.url));

type RawSkin = [string, string, string, string, string, string[], string];
type RawCase = [string, string, string, string[], number, number, string, number];

interface RawCatalog {
  skins: RawSkin[];
  cases: RawCase[];
  seed: string[];
}

const raw: RawCatalog = JSON.parse(readFileSync(catalogPath, 'utf8'));

/**
 * Снимок цен Steam Market (data/prices.json), который обновляет tools/sync-prices.ts
 * на VPS. Пока файла нет — работает формула по редкости, честно помеченная как оценка.
 */
const pricesPath = fileURLToPath(new URL('../../data/prices.json', import.meta.url));
const priceSnapshot: { updatedAt?: string; source?: string; prices?: Record<string, number> } = existsSync(pricesPath)
  ? JSON.parse(readFileSync(pricesPath, 'utf8'))
  : {};
export const priceOverrides: Record<string, number> = priceSnapshot.prices ?? {};
export const priceSource = {
  kind: Object.keys(priceOverrides).length ? 'steam' : 'estimate',
  updatedAt: priceSnapshot.updatedAt ?? null,
  source: priceSnapshot.source ?? 'оценка по редкости',
};

export const RARITY_COLOR: Record<Rarity, string> = {
  'Consumer Grade': '#b0c3d9',
  'Industrial Grade': '#5e98d9',
  'Mil-Spec Grade': '#4b69ff',
  Restricted: '#8847ff',
  Classified: '#d32ce6',
  Covert: '#eb4b4b',
  Extraordinary: '#ffd166',
  Contraband: '#e4ae39',
};

export const RARITY_LABEL: Record<Rarity, string> = {
  'Consumer Grade': 'Ширпотреб',
  'Industrial Grade': 'Промышленное',
  'Mil-Spec Grade': 'Армейское',
  Restricted: 'Запрещённое',
  Classified: 'Засекреченное',
  Covert: 'Тайное',
  Extraordinary: '★ Редкое',
  Contraband: 'Контрабанда',
};

/** Официальные шансы Valve для кейсов CS2 (без учёта StatTrak). */
export const TIER_WEIGHTS: { tier: Rarity; weight: number }[] = [
  { tier: 'Mil-Spec Grade', weight: 0.7992 },
  { tier: 'Restricted', weight: 0.1598 },
  { tier: 'Classified', weight: 0.032 },
  { tier: 'Covert', weight: 0.0064 },
  { tier: 'Extraordinary', weight: 0.0026 },
];

const TIER_BASE: Record<string, [number, number]> = {
  'Consumer Grade': [4, 26],
  'Industrial Grade': [6, 48],
  'Mil-Spec Grade': [9, 140],
  Restricted: [38, 460],
  Classified: [140, 1400],
  Covert: [420, 3800],
  Extraordinary: [1600, 62_000],
  Contraband: [24_000, 96_000],
};

export const WEAR_FACTOR: Record<Wear, number> = {
  'Factory New': 1,
  'Minimal Wear': 0.84,
  'Field-Tested': 0.72,
  'Well-Worn': 0.65,
  'Battle-Scarred': 0.6,
};

const CATEGORY_FACTOR: Record<string, number> = {
  Knives: 1.45,
  Gloves: 1.3,
  Rifles: 1.1,
  Pistols: 0.92,
  SMGs: 0.82,
  Heavy: 0.8,
  Equipment: 0.7,
};

export const WEARS: Wear[] = ['Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'];

export function wearFromFloat(float: number): Wear {
  if (float < 0.07) return 'Factory New';
  if (float < 0.15) return 'Minimal Wear';
  if (float < 0.38) return 'Field-Tested';
  if (float < 0.45) return 'Well-Worn';
  return 'Battle-Scarred';
}

/** Демо-цена: детерминированная, лог-равномерная внутри полосы редкости. */
export function priceFor(skin: Skin, wear: Wear): number {
  const market = priceOverrides[skin.id];
  if (market && market > 0) {
    const wearFactor = WEAR_FACTOR[wear] ?? 1;
    return Math.max(1, Math.round(market * wearFactor));
  }
  const [min, max] = TIER_BASE[skin.rarity] ?? TIER_BASE['Mil-Spec Grade'];
  const u = stableUnit(`${skin.id}:price`);
  const value = min * Math.pow(max / min, u) * (CATEGORY_FACTOR[skin.category] ?? 1) * WEAR_FACTOR[wear];
  const step = value > 5000 ? 100 : value > 800 ? 10 : value > 90 ? 5 : 1;
  return Math.max(step, Math.round(value / step) * step);
}

/** ★-предметы в каталоге помечены как Covert — для экономики это редкий спецпредмет. */
function economyTier(skin: Skin): Rarity {
  if (skin.name.startsWith('★')) return 'Extraordinary';
  return skin.rarity;
}

const skinsById = new Map<string, Skin>();
for (const [id, name, image, rarity, , , category] of raw.skins) {
  skinsById.set(id, { id, name, image, rarity: rarity as Rarity, category });
}

const accents = ['#ff3d9a', '#5ff2e0', '#ffb347', '#a06bff', '#4b69ff', '#eb4b4b'];

interface CaseRecord {
  id: string;
  name: string;
  image: string;
  released: string;
  accent: string;
  contents: CaseItem[];
  odds: { tier: Rarity; chance: number; color: string }[];
  ev: number;
  price: number;
  topItem: { name: string; image: string; price: number };
}

function buildCase([id, name, image, itemIds, , , released]: RawCase, index: number): CaseRecord {
  const skins = itemIds.map((sid) => skinsById.get(sid)).filter((s): s is Skin => Boolean(s));
  const byTier = new Map<Rarity, Skin[]>();
  for (const skin of skins) {
    const tier = economyTier(skin);
    const list = byTier.get(tier) ?? [];
    list.push(skin);
    byTier.set(tier, list);
  }

  const contents: CaseItem[] = [];
  let ev = 0;
  const odds: { tier: Rarity; chance: number; color: string }[] = [];

  for (const { tier, weight } of TIER_WEIGHTS) {
    const list = byTier.get(tier);
    if (!list?.length) continue;
    odds.push({ tier, chance: weight, color: RARITY_COLOR[tier] });
    const perItem = weight / list.length;
    for (const skin of list) {
      const wear = wearFromFloat(stableUnit(`${skin.id}:float`));
      const price = priceFor(skin, wear);
      contents.push({ skin, price, chance: perItem, tier });
      ev += perItem * price;
    }
  }

  contents.sort((a, b) => b.price - a.price);
  const price = Math.max(25, Math.round((ev * 0.9) / 5) * 5);
  const top = contents.reduce((best, item) => (item.price > best.price ? item : best), contents[0]);

  return {
    id,
    name,
    image,
    released,
    accent: accents[index % accents.length],
    contents,
    odds,
    ev,
    price,
    topItem: { name: top.skin.name, image: top.skin.image, price: top.price },
  };
}

const cases: CaseRecord[] = raw.cases
  .map((rawCase, index) => buildCase(rawCase, index))
  .filter((c) => c.contents.length > 0)
  .sort((a, b) => b.price - a.price);

const caseMap = new Map(cases.map((c) => [c.id, c]));

export function toSummary(c: CaseRecord): CaseSummary {
  return {
    id: c.id,
    name: c.name,
    image: c.image,
    price: c.price,
    items: c.contents.length,
    released: c.released,
    accent: c.accent,
    topItem: c.topItem,
  };
}

export function listCases(): CaseSummary[] {
  return cases.map(toSummary);
}

export function getCase(id: string): CaseDetails | null {
  const found = caseMap.get(id);
  if (!found) return null;
  return {
    ...toSummary(found),
    contents: found.contents,
    odds: found.odds,
    ev: Math.round(found.ev),
    houseEdge: Math.round((1 - found.price / found.ev) * 1000) / 10,
  };
}

export function rawCase(id: string) {
  return caseMap.get(id) ?? null;
}

/** Розыгрыш по провably-fair хешу: сначала полоса редкости, затем предмет внутри неё. */
export function drawItem(c: CaseRecord, rollHex: string, floatUnit: number): Item {
  const u = parseInt(rollHex.slice(0, 8), 16) / 0x1_0000_0000;
  let cursor = 0;
  let tier = c.contents[0].tier;
  for (const { tier: t, weight } of TIER_WEIGHTS) {
    if (!c.contents.some((item) => item.tier === t)) continue;
    cursor += weight;
    if (u < cursor) {
      tier = t;
      break;
    }
  }
  const pool = c.contents.filter((item) => item.tier === tier);
  const pick = pool[Math.floor(parseInt(rollHex.slice(8, 16), 16) / 0x1_0000_0000 * pool.length) % pool.length];
  const float = Math.min(0.9999, Math.max(0.0001, floatUnit));
  const wear = wearFromFloat(float);
  return {
    id: pick.skin.id,
    name: pick.skin.name,
    image: pick.skin.image,
    rarity: pick.tier,
    category: pick.skin.category,
    wear,
    float: Math.round(float * 1_000_000) / 1_000_000,
    price: priceFor(pick.skin, wear),
  };
}

export function randomItemOf(c: CaseRecord): Item {
  const index = Math.floor(Math.random() * c.contents.length);
  const skin = c.contents[index].skin;
  const wear = wearFromFloat(Math.random());
  return {
    id: skin.id,
    name: skin.name,
    image: skin.image,
    rarity: c.contents[index].tier,
    category: skin.category,
    wear,
    float: Math.round(Math.random() * 1_000_000) / 1_000_000,
    price: priceFor(skin, wear),
  };
}

/** Канонический вид предмета для апгрейда: тот же float, что в кейсе. */
export function canonicalItem(skin: Skin): Item {
  const float = Math.round(stableUnit(`${skin.id}:float`) * 1_000_000) / 1_000_000;
  const wear = wearFromFloat(float);
  return {
    id: skin.id,
    name: skin.name,
    image: skin.image,
    rarity: skin.name.startsWith('★') ? 'Extraordinary' : skin.rarity,
    category: skin.category,
    wear,
    float: Math.min(0.9999, Math.max(0.0001, float)),
    price: priceFor(skin, wear),
  };
}

let targetsCache: Item[] | null = null;

/** Все предметы каталога для витрины апгрейда (без дублей по id). */
export function allTargets(): Item[] {
  if (!targetsCache) {
    const seen = new Set<string>();
    const items: Item[] = [];
    for (const skin of skinsById.values()) {
      if (seen.has(skin.id)) continue;
      seen.add(skin.id);
      items.push(canonicalItem(skin));
    }
    items.sort((a, b) => a.price - b.price);
    targetsCache = items;
  }
  return targetsCache;
}

export function findTarget(id: string): Item | null {
  const skin = skinsById.get(id);
  return skin ? canonicalItem(skin) : null;
}

export function searchTargets(options: { q?: string; min?: number; max?: number; limit?: number; offset?: number }) {
  const needle = (options.q ?? '').trim().toLowerCase();
  const min = options.min ?? 0;
  const max = options.max ?? Number.POSITIVE_INFINITY;
  let list = allTargets().filter((item) => item.price >= min && item.price <= max);
  if (needle) list = list.filter((item) => item.name.toLowerCase().includes(needle));
  const offset = Math.max(0, options.offset ?? 0);
  const limit = Math.min(120, Math.max(1, options.limit ?? 60));
  return { total: list.length, items: list.slice(offset, offset + limit) };
}

const WEAR_SUFFIX: Record<string, Wear> = {
  'Factory New': 'Factory New',
  'Minimal Wear': 'Minimal Wear',
  'Field-Tested': 'Field-Tested',
  'Well-Worn': 'Well-Worn',
  'Battle-Scarred': 'Battle-Scarred',
};

/** Нормализует market_hash_name Steam к имени скина из каталога. */
export function parseMarketHashName(marketHashName: string): { base: string; wear: Wear | null } {
  let name = marketHashName.trim();
  const wearMatch = name.match(/\s\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/);
  const wear = wearMatch ? WEAR_SUFFIX[wearMatch[1]] ?? null : null;
  if (wearMatch) name = name.slice(0, wearMatch.index).trim();
  name = name.replace(/^StatTrak™\s+/i, '').replace(/^StatTrak\s+/i, '').replace(/^★\s+StatTrak™\s+/i, '★ ');
  return { base: name, wear };
}

let marketIndex: Map<string, Skin> | null = null;

export function skinByMarketHashName(marketHashName: string): { skin: Skin; wear: Wear | null } | null {
  if (!marketIndex) {
    marketIndex = new Map();
    for (const skin of skinsById.values()) {
      marketIndex.set(skin.name.toLowerCase(), skin);
    }
  }
  const { base, wear } = parseMarketHashName(marketHashName);
  const skin = marketIndex.get(base.toLowerCase());
  return skin ? { skin, wear } : null;
}

export function nearestTarget(price: number): Item | null {
  const list = allTargets();
  if (list.length === 0) return null;
  let best = list[0];
  let bestDistance = Math.abs(best.price - price);
  for (const item of list) {
    const distance = Math.abs(item.price - price);
    if (distance < bestDistance) {
      best = item;
      bestDistance = distance;
    }
  }
  return best;
}

export function caseCount() {
  return cases.length;
}

export function itemCount() {
  return cases.reduce((n, c) => n + c.contents.length, 0);
}
