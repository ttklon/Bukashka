import { caseTagIds } from './case-tags.ts';
import type { CaseRevision } from './case-versions.ts';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CaseDetails, CaseItem, CaseSummary, Item, Rarity, Skin, Wear } from './types.ts';
import { stableUnit } from './rng.ts';
import { pickCaseItem, TIER_WEIGHTS, wearFromFloat } from './provable.ts';
import { projectTicketRanges } from './round-math.ts';
import { wilsonInterval } from './stats.ts';
import { evaluateSkinWearValuation } from './wear-ev.ts';

export { TIER_WEIGHTS, WEARS, wearFromFloat } from './provable.ts';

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
  source: priceSnapshot.source ?? 'алгоритмическая матрица Wear-EV CS2',
};

/**
 * Свои обложки для ключевых кейсов. Steam-рендеры остаются запасным вариантом:
 * если картинки нет или она не загрузилась, каталог продолжает работать.
 * Файлы — 900×900, сжаты в JPEG q86, без текста и чужих логотипов.
 */
/**
 * Свои обложки вместо общих Steam-рендеров. Названия файлов — темы кейсов,
 * а не копии брендов: каждый образ сгенерирован под палитру площадки.
 */
export const CASE_ART_OVERRIDES: Record<string, string> = {
  'crate-4089': '/art/cases/chroma-2.jpg',
  'crate-4288': '/art/cases/glove-case.jpg',
  'crate-4880': '/art/cases/revolution.jpg',
  'crate-4747': '/art/cases/snakebite.jpg',
  'crate-4002': '/art/cases/esports-2013.jpg',
  'crate-4352': '/art/cases/operation-hydra.jpg',
  'crate-4471': '/art/cases/clutch.jpg',
  'crate-4717': '/art/cases/broken-fang.jpg',
  'crate-4846': '/art/cases/recoil.jpg',
  'crate-4005': '/art/cases/esports-winter.jpg',
  'crate-4904': '/art/cases/kilowatt.jpg',
  'crate-4818': '/art/cases/dreams-nightmares.jpg',
  'crate-4403': '/art/cases/spectrum-2.jpg',
  'crate-7007': '/art/cases/fever.jpg',
  'crate-7003': '/art/cases/gallery.jpg',
  'crate-4018': '/art/cases/operation-breakout.jpg',
  'crate-4620': '/art/cases/shattered-web.jpg',
  'crate-4698': '/art/cases/fracture.jpg',
  'crate-4598': '/art/cases/prisma.jpg',
  'crate-4695': '/art/cases/prisma-2.jpg',
  'crate-4548': '/art/cases/danger-zone.jpg',
  'crate-4482': '/art/cases/horizon.jpg',
  'crate-4017': '/art/cases/huntsman.jpg',
  'crate-4187': '/art/cases/operation-wildfire.jpg',
  'crate-4010': '/art/cases/csgo-weapon-3.jpg',
  'crate-4186': '/art/cases/revolver.jpg',
  'crate-4790': '/art/cases/operation-riptide.jpg',
  'crate-4233': '/art/cases/chroma-3.jpg',
  'crate-4061': '/art/cases/chroma.jpg',
  'crate-4011': '/art/cases/operation-phoenix.jpg',
  'crate-4004': '/art/cases/csgo-weapon-2.jpg',
  'crate-4091': '/art/cases/falchion.jpg',
  'crate-4001': '/art/cases/csgo-weapon.jpg',
  'crate-4281': '/art/cases/gamma-2.jpg',
  'crate-4138': '/art/cases/shadow.jpg',
  'crate-4351': '/art/cases/spectrum.jpg',
  'crate-4669': '/art/cases/cs20.jpg',
  'crate-4236': '/art/cases/gamma.jpg',
  'crate-4029': '/art/cases/operation-vanguard.jpg',
  'crate-4003': '/art/cases/operation-bravo.jpg',
  'crate-4019': '/art/cases/esports-2014-summer.jpg',
  'crate-4009': '/art/cases/winter-offensive.jpg',
};

/** Риск кейса: кратность топ-дропа к цене, а не «на глаз». */
export function caseRiskOf(price: number, topPrice: number): { multiplier: number; level: 'low' | 'mid' | 'high' } {
  const multiplier = price > 0 ? Math.round((topPrice / price) * 10) / 10 : 0;
  const level = multiplier <= 60 ? 'low' : multiplier <= 120 ? 'mid' : 'high';
  return { multiplier, level };
}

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

const TIER_BASE: Record<string, [number, number]> = {
  'Consumer Grade': [4, 26],
  'Industrial Grade': [6, 48],
  'Mil-Spec Grade': [9, 140],
  Restricted: [38, 460],
  Classified: [140, 1400],
  Covert: [420, 3800],
  Extraordinary: [12_200, 50_500],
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
  Knives: 1.15,
  Gloves: 1.12,
  Rifles: 1.1,
  Pistols: 0.92,
  SMGs: 0.82,
  Heavy: 0.8,
  Equipment: 0.7,
};

/** ★-предметы в каталоге помечены как Covert — для экономики и прайсера это редкий спецпредмет Extraordinary. */
function economyTier(skin: Skin): Rarity {
  if (skin.name.startsWith('★')) return 'Extraordinary';
  return skin.rarity;
}

/** Аутентичный рыночный коэффициент модели ножа/перчаток и паттерна CS2 (без дешёвых бабочек по 3 000 ₽). */
function cs2FinishAndModelMultiplier(skin: Skin, effectiveTier: Rarity): number {
  const n = skin.name.toLowerCase();
  if (effectiveTier === 'Extraordinary') {
    let modelMult = 1.0;
    if (/karambit|butterfly knife|m9 bayonet|skeleton knife|talon knife/.test(n)) {
      modelMult = 1.42;
    } else if (/sport gloves|specialist gloves|vice|pandora|hedge maze|amphibious|spearmint/.test(n)) {
      modelMult = 1.35;
    } else if (/bayonet|stiletto|ursus|nomad|classic knife|kukri|huntsman|flip knife/.test(n)) {
      modelMult = 1.05;
    } else if (/navaja|gut knife|shadow daggers|falchion|bowie/.test(n)) {
      modelMult = 0.78;
    }

    let finishMult = 1.0;
    if (/gamma doppler|doppler|fade|marble fade|lore|crimson web|slaughter|autotronic|tiger tooth|emerald/.test(n)) {
      finishMult = 1.28;
    } else if (/case hardened|black laminate|night|blue steel|ultraviolet|damascus/.test(n)) {
      finishMult = 0.96;
    } else if (/safari mesh|boreal forest|forest ddpat|scorched|urban masked|rust coat|stained/.test(n)) {
      finishMult = 0.74;
    }
    return modelMult * finishMult;
  }

  // Множитель финиша применяется только к ножам и перчаткам (★): именно их
  // реалистичная оценка — цель P45. Обычные Covert-скины (Asiimov, Fire Serpent)
  // оцениваются базовой полосой редкости, чтобы фарм-кейсы оставались доступными.
  return 1.0;
}

/** Рыночная матрица цен CS2: учитывает истинный тир ★-предметов, модель ножа/перчаток, финиш и полосу износа. */
export function priceFor(skin: Skin, wear: Wear): number {
  const market = priceOverrides[skin.id];
  if (market && market > 0) {
    const wearFactor = WEAR_FACTOR[wear] ?? 1;
    return Math.max(1, Math.round(market * wearFactor));
  }
  const effectiveTier = economyTier(skin);
  const [min, max] = TIER_BASE[effectiveTier] ?? TIER_BASE['Mil-Spec Grade'];
  const u = stableUnit(`${skin.id}:price`);
  const finishMult = cs2FinishAndModelMultiplier(skin, effectiveTier);
  const value =
    min *
    Math.pow(max / min, u) *
    (CATEGORY_FACTOR[skin.category] ?? 1) *
    finishMult *
    WEAR_FACTOR[wear];
  const step = value > 5000 ? 100 : value > 800 ? 10 : value > 90 ? 5 : 1;
  return Math.max(step, Math.round(value / step) * step);
}

const skinsById = new Map<string, Skin>();
for (const [id, name, image, rarity, , , category] of raw.skins) {
  skinsById.set(id, { id, name, image, rarity: rarity as Rarity, category });
}

const accents = ['#ff3d6e', '#5ff2e0', '#f2c14e', '#c8ff2e', '#4b69ff', '#ff8a3d'];

/**
 * Коммерческая стратификация 42 коллекций CS2 (P43):
 * вместо 42 одинаковых сундуков по 90–150 ₽ выстраивается полноценная лестница чеков
 * от бюджетных фарм-коллекций (49–160 ₽) и про-сборок среднего чека (280–790 ₽, без ширпотреба)
 * до элитных ножевых/перчаточных VIP-синдикатов (1 200–3 600 ₽, шанс ★ до 6,7%).
 * Математика `pickTier` в `provable.ts` автоматически нормирует веса присутствующих редкостей,
 * поэтому Provably Fair на `/fair` и целевой RTP 85% совпадают бит-в-бит.
 */
const SIGNATURE_CASE_PROFILES: Record<
  string,
  { title: string; minTier?: 'Restricted' | 'Classified'; maxTier?: 'Covert'; priceFloor?: number }
> = {
  // Элитные VIP & Ножевые / Перчаточные Синдикаты (1 450 – 3 600 ₽)
  'crate-4288': { title: '★ Перчаточный Синдикат VIP', minTier: 'Classified' },
  'crate-4018': { title: '★ Охота на Бабочку VIP', minTier: 'Classified' },
  'crate-4352': { title: '★ Гидра Хайролл · Изумруд', minTier: 'Classified' },
  'crate-4003': { title: '★ Операция Браво · Огненный Змей', minTier: 'Classified' },
  'crate-4880': { title: '★ Революция VIP · Порок & Амфибия', minTier: 'Classified' },
  // Про-сборки среднего чека без армейского филлера (270 – 950 ₽)
  'crate-4904': { title: 'Киловатт Про · Кукри & Поток', minTier: 'Restricted' },
  'crate-4818': { title: 'Грёзы и Кошмары · Изумруд ★', minTier: 'Restricted' },
  'crate-7007': { title: 'Лихорадка Про · AWP & AK-47', minTier: 'Restricted' },
  'crate-7003': { title: 'Галерея Неон · Градиент ★', minTier: 'Restricted' },
  'crate-4471': { title: 'Клатч Про · Перчатки Короля ★', minTier: 'Restricted' },
  'crate-4717': { title: 'Сломанный Клык · Киберспорт', minTier: 'Restricted' },
  'crate-4236': { title: 'Гамма Про · Керамбит Изумруд ★', minTier: 'Restricted' },
  'crate-4403': { title: 'Спектр 2 Про · Бабочка Волны ★', minTier: 'Restricted' },
  'crate-4598': { title: 'Призма Неон · Коготь ★', minTier: 'Restricted' },
  // Узнаваемые русскоязычные коллекции CS2 с ★ ножами и перчатками (95 – 240 ₽)
  'crate-4747': { title: 'Змеиный Укус · Перчатки ★', minTier: 'Restricted' },
  'crate-4846': { title: 'Отдача CS2 Про · Поток Информации', minTier: 'Restricted', maxTier: 'Covert', priceFloor: 80 },
  'crate-4089': { title: 'Хрома 2 · Керамбит Допплер', minTier: 'Restricted' },
  'crate-4011': { title: 'Феникс Про · AWP Азимов', maxTier: 'Covert', priceFloor: 80 },
  'crate-4548': { title: 'Опасная Зона · AK-47 Азимов', minTier: 'Restricted', maxTier: 'Covert' },
  'crate-4482': { title: 'Горизонт · Коготь & Стилет', minTier: 'Restricted' },
  'crate-4017': { title: 'Охотничий Арсенал · Вулкан', minTier: 'Restricted', maxTier: 'Covert' },
  'crate-4698': { title: 'Разлом Про · Пустынный Повстанец', minTier: 'Restricted', maxTier: 'Covert', priceFloor: 80 },
  'crate-4620': { title: 'Расколотая Сеть · Скелетный Нож', minTier: 'Restricted' },
  'crate-4790': { title: 'Хищные Воды Про · Океанский Драйв', minTier: 'Restricted', maxTier: 'Covert', priceFloor: 80 },
  'crate-4669': { title: 'Юбилейный CS20 · Классический Нож', minTier: 'Restricted' },
  'crate-4695': { title: 'Призма 2 Про · Императрица & Маг-7', minTier: 'Restricted', maxTier: 'Covert', priceFloor: 80 },
  'crate-4281': { title: 'Гамма 2 · Автотроника', minTier: 'Restricted', maxTier: 'Covert' },
  'crate-4351': { title: 'Спектр Про · Кровавый Спорт', minTier: 'Restricted', maxTier: 'Covert', priceFloor: 80 },
  'crate-4138': { title: 'Теневой Кейс · Тычковые Ножи', minTier: 'Restricted' },
  'crate-4091': { title: 'Фальшион · Аквамариновая Месть', minTier: 'Restricted' },
  'crate-4233': { title: 'Хрома 3 Про · Судный День', minTier: 'Restricted', maxTier: 'Covert', priceFloor: 80 },
  'crate-4061': { title: 'Хрома · Мраморный Градиент', minTier: 'Restricted', maxTier: 'Covert' },
  'crate-4187': { title: 'Дикое Пламя · Топливный Инжектор', minTier: 'Restricted', maxTier: 'Covert' },
  'crate-4186': { title: 'Револьверный Арсенал · Градиент', minTier: 'Restricted', maxTier: 'Covert' },
  'crate-4001': { title: 'Оружейный Кейс CS · Поверхностная Закалка', minTier: 'Restricted', maxTier: 'Covert' },
  'crate-4004': { title: 'Оружейный Кейс #2 · Кровавая Паутина', minTier: 'Restricted' },
  // Стартовые оружейные фарм-коллекции (40 – 110 ₽, быстрый первый спин)
  'crate-4010': { title: 'Оружейный Фарм #3 · USP-S Нержавейка', maxTier: 'Covert' },
  'crate-4029': { title: 'Авангард Про · Пустынный Повстанец', priceFloor: 80 },
  'crate-4009': { title: 'Зимний Фарм Про · M4A4 Азимов', maxTier: 'Covert', priceFloor: 80 },
  'crate-4002': { title: 'Киберспорт Фарм · AWP БАХ', maxTier: 'Covert' },
  'crate-4005': { title: 'Киберспорт Зима Про · AK-47 Ламинат', maxTier: 'Covert', priceFloor: 80 },
  'crate-4019': { title: 'Киберспорт Лето · AK-47 Ягуар', maxTier: 'Covert' },
};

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
  custom?: boolean;
}

/** Черновик/опубликованный кейс, собранный владельцем из предметов каталога. */
export interface CustomCaseSpec {
  id: string;
  name: string;
  itemIds: string[];
  /** Цена кейса. 0 — посчитать от EV и целевого RTP 94 %. */
  price: number;
  published: boolean;
  createdAt: string;
  updatedAt: string;
  revisions?: CaseRevision[];
}

export const CUSTOM_CASE_LIMIT = 24;
export const CUSTOM_CASE_ITEMS_MIN = 3;
export const CUSTOM_CASE_ITEMS_MAX = 40;
export const CUSTOM_CASE_NAME_MAX = 48;

function assembleCase(
  meta: { id: string; name: string; image: string; released: string; accent: string; custom?: boolean },
  skins: Skin[],
  requestedPrice: number,
  defaultRtp = 0.9,
  tierFor: (skin: Skin) => Rarity = economyTier,
  priceStep = 5,
): CaseRecord {
  const byTier = new Map<Rarity, Skin[]>();
  for (const skin of skins) {
    const tier = tierFor(skin);
    const list = byTier.get(tier) ?? [];
    list.push(skin);
    byTier.set(tier, list);
  }

  const contents: CaseItem[] = [];
  let ev = 0;
  const odds: { tier: Rarity; chance: number; color: string }[] = [];

  // Если в кейсе нет части полос, их вес нельзя терять: иначе RNG выше суммы
  // весов не находил бы редкость и открытие возвращало null. Нормируем на 1.
  const present = TIER_WEIGHTS.filter(({ tier }) => (byTier.get(tier)?.length ?? 0) > 0);
  const totalWeight = present.reduce((sum, entry) => sum + entry.weight, 0) || 1;

  for (const { tier, weight } of present) {
    const list = byTier.get(tier)!;
    const normalized = weight / totalWeight;
    odds.push({ tier, chance: normalized, color: RARITY_COLOR[tier] });
    const perItem = normalized / list.length;
    for (const skin of list) {
      const valuation = evaluateSkinWearValuation(skin, priceFor);
      const price = Math.max(1, Math.round(valuation.expectedRub));
      contents.push({
        skin,
        price,
        minPrice: valuation.minRub,
        maxPrice: valuation.maxRub,
        chance: perItem,
        tier,
      });
      ev += perItem * valuation.expectedRub;
    }
  }

  contents.sort((a, b) => b.price - a.price);
  const tickets = projectTicketRanges(contents.map((entry) => entry.chance));
  contents.forEach((entry, index) => {
    const span = tickets[index];
    if (span) {
      entry.ticketFrom = span.ticketFrom;
      entry.ticketTo = span.ticketTo;
    }
  });
  const price =
    requestedPrice > 0
      ? Math.max(25, Math.round(requestedPrice))
      : defaultRtp < 0.95
        ? Math.max(25, Math.round(ev / defaultRtp / priceStep) * priceStep)
        : Math.max(25, Math.round(ev / defaultRtp));
  const top = contents.reduce((best, item) => (item.price > best.price ? item : best), contents[0]);

  return {
    ...meta,
    contents,
    odds,
    ev,
    price,
    topItem: { name: top.skin.name, image: top.skin.image, price: top.price },
  };
}

function buildCase([id, name, image, itemIds, , , released]: RawCase, index: number): CaseRecord {
  const allSkins = itemIds.map((sid) => skinsById.get(sid)).filter((s): s is Skin => Boolean(s));
  const profile = SIGNATURE_CASE_PROFILES[id];
  let skins = allSkins;
  const minTier = profile?.minTier;
  const maxTier = profile?.maxTier;

  // Когда заданы оба порога (minTier + maxTier), берём скины строго в коридоре:
  // например, Restricted..Covert — это про-сборки с дорогими Covert-стволами
  // (Asiimov, Fire Serpent), но без ножей ★. Заполняет средний чек 120–450 ₽.
  if (minTier && maxTier === 'Covert') {
    const mid = allSkins.filter((s) => {
      const t = economyTier(s);
      return t !== 'Extraordinary' && t !== 'Contraband';
    });
    if (mid.length >= 6) skins = mid;
  } else if (minTier === 'Classified') {
    const elite = allSkins.filter((s) => {
      const t = economyTier(s);
      return t === 'Classified' || t === 'Covert' || t === 'Extraordinary' || t === 'Contraband';
    });
    if (elite.length >= 4) skins = elite;
  } else if (minTier === 'Restricted') {
    const pro = allSkins.filter((s) => {
      const t = economyTier(s);
      return t === 'Restricted' || t === 'Classified' || t === 'Covert' || t === 'Extraordinary' || t === 'Contraband';
    });
    if (pro.length >= 5) skins = pro;
  } else if (maxTier === 'Covert') {
    const farm = allSkins.filter((s) => economyTier(s) !== 'Extraordinary');
    if (farm.length >= 6) skins = farm;
  } else {
    // По умолчанию стандартные кейсы — без ножей ★: реалистичные ножи
    // (от 12 200 ₽) остались только в VIP-синдикатах с minTier, а фарм-кейсы
    // держат доступную лестницу 45–180 ₽ как на топ-сайтах CS2.
    const farm = allSkins.filter((s) => economyTier(s) !== 'Extraordinary');
    if (farm.length >= 6) skins = farm;
  }
  // Ценовой пол: отсеиваем дешёвые скины, чтобы поднять EV в средний чек
  // (150–400 ₽). Заполняет пробел между фарм-кейсами (≤100 ₽) и VIP-синдикатами.
  if (profile?.priceFloor) {
    const floor = profile.priceFloor;
    const premium = skins.filter(
      (s) => evaluateSkinWearValuation(s, priceFor).expectedRub >= floor,
    );
    if (premium.length >= 6) skins = premium;
  }
  return assembleCase(
    {
      id,
      name: profile?.title ?? name,
      image,
      released,
      accent: accents[index % accents.length],
    },
    skins,
    0,
  );
}

const cases: CaseRecord[] = raw.cases
  .map((rawCase, index) => buildCase(rawCase, index))
  .filter((c) => c.contents.length > 0)
  .sort((a, b) => b.price - a.price);

const caseMap = new Map(cases.map((c) => [c.id, c]));

/* ─────────────────── кейсы, собранные владельцем ─────────────────── */

const customSpecs = new Map<string, CustomCaseSpec>();
const customRecords = new Map<string, CaseRecord>();
const CUSTOM_ACCENTS = ['#ff3d6e', '#86df5a', '#f2c14e', '#ff8a3d', '#65c7ff'];
const SUPPORTED_TIERS = new Set(TIER_WEIGHTS.map((entry) => entry.tier));
/**
 * В движке пять полос редкости (Mil-Spec и выше). Дешёвые Consumer/Industrial
 * предметы в пользовательском кейсе поднимаем в «армейское» — иначе у них нет
 * веса и они молча выпали бы из кейса. Цена при этом остаётся настоящей.
 */
function customTier(skin: Skin): Rarity {
  const tier = economyTier(skin);
  return SUPPORTED_TIERS.has(tier) ? tier : 'Mil-Spec Grade';
}

function buildCustomRecord(spec: CustomCaseSpec, index: number): CaseRecord | null {
  const skins: Skin[] = [];
  const seen = new Set<string>();
  for (const itemId of spec.itemIds) {
    const skin = skinsById.get(itemId);
    if (!skin || seen.has(skin.id)) continue;
    seen.add(skin.id);
    skins.push(skin);
  }
  if (skins.length < CUSTOM_CASE_ITEMS_MIN) return null;
  const base = assembleCase(
    {
      id: spec.id,
      name: spec.name,
      image: '',
      released: spec.createdAt.slice(0, 10),
      accent: CUSTOM_ACCENTS[index % CUSTOM_ACCENTS.length],
      custom: true,
    },
    skins,
    spec.price,
    0.94,
    customTier,
    1,
  );
  // Своя обложка вместо Steam CDN: пользовательский кейс не должен зависеть
  // от чужого хотлинка и выглядеть как пустая карточка при блокировке CDN.
  base.image = '/art/cases/custom-case.jpg';
  return base;
}

/** Заменяет реестр пользовательских кейсов; невалидные записи молча пропускает. */
export function syncCustomCases(specs: CustomCaseSpec[]): void {
  customSpecs.clear();
  customRecords.clear();
  specs.slice(0, CUSTOM_CASE_LIMIT).forEach((spec, index) => {
    if (!spec || typeof spec.id !== 'string' || !spec.id.startsWith('custom-')) return;
    const record = buildCustomRecord(spec, index);
    if (!record) return;
    customSpecs.set(spec.id, { ...spec, itemIds: record.contents.map((entry) => entry.skin.id) });
    customRecords.set(spec.id, record);
  });
}

export function customCaseSnapshot(): {
  id: string;
  name: string;
  itemIds: string[];
  price: number;
  published: boolean;
  ev: number;
  rtp: number;
  marginPercent: number;
  items: number;
  topPrice: number;
  image: string;
  createdAt: string;
  updatedAt: string;
  revisionCount: number;
  contents: { id: string; name: string; image: string; price: number; tier: Rarity }[];
}[] {
  const rows = [];
  for (const spec of customSpecs.values()) {
    const record = customRecords.get(spec.id);
    if (!record) continue;
    rows.push({
      id: spec.id,
      name: spec.name,
      itemIds: [...spec.itemIds],
      price: record.price,
      published: spec.published,
      ev: Math.round(record.ev * 100) / 100,
      rtp: record.price > 0 ? Math.round((record.ev / record.price) * 1000) / 10 : 0,
      marginPercent: record.price > 0 ? Math.round((1 - record.ev / record.price) * 1000) / 10 : 0,
      items: record.contents.length,
      topPrice: record.topItem.price,
      image: record.image,
      createdAt: spec.createdAt,
      updatedAt: spec.updatedAt,
      revisionCount: spec.revisions?.length ?? 0,
      contents: record.contents.map((entry) => ({
        id: entry.skin.id,
        name: entry.skin.name,
        image: entry.skin.image,
        price: entry.price,
        tier: entry.tier,
      })),
    });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Предпросмотр до сохранения: EV, цена по умолчанию и веса по редкостям. */
export function previewCustomCase(itemIds: string[], price = 0): {
  items: number;
  ev: number;
  price: number;
  rtp: number;
  marginPercent: number;
  topPrice: number;
  tiers: { tier: Rarity; count: number; chance: number }[];
  missing: string[];
} {
  const skins: Skin[] = [];
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const itemId of itemIds) {
    const skin = skinsById.get(itemId);
    if (!skin) {
      missing.push(itemId);
      continue;
    }
    if (seen.has(skin.id)) continue;
    seen.add(skin.id);
    skins.push(skin);
  }
  if (!skins.length) {
    return { items: 0, ev: 0, price: 0, rtp: 0, marginPercent: 0, topPrice: 0, tiers: [], missing };
  }
  const record = assembleCase(
    { id: 'preview', name: 'preview', image: '', released: '', accent: CUSTOM_ACCENTS[0], custom: true },
    skins,
    price,
    0.94,
    customTier,
    1,
  );
  const tiers = record.odds.map((entry) => ({
    tier: entry.tier,
    count: record.contents.filter((item) => item.tier === entry.tier).length,
    chance: Math.round(entry.chance * 1000) / 10,
  }));
  return {
    items: record.contents.length,
    ev: Math.round(record.ev * 100) / 100,
    price: record.price,
    rtp: record.price > 0 ? Math.round((record.ev / record.price) * 1000) / 10 : 0,
    marginPercent: record.price > 0 ? Math.round((1 - record.ev / record.price) * 1000) / 10 : 0,
    topPrice: record.topItem.price,
    tiers,
    missing,
  };
}

/** Карточки предметов по id — для шаблонов и импорта, без полного кейса. */
export function customCaseItems(itemIds: string[]): {
  id: string;
  name: string;
  image: string;
  price: number;
  tier: Rarity;
}[] {
  const seen = new Set<string>();
  const items = [];
  for (const itemId of itemIds) {
    if (seen.has(itemId)) continue;
    const skin = skinsById.get(itemId);
    if (!skin) continue;
    seen.add(itemId);
    const wear = wearFromFloat(stableUnit(`${skin.id}:float`));
    items.push({ id: skin.id, name: skin.name, image: skin.image, price: Math.round(priceFor(skin, wear)), tier: customTier(skin) });
  }
  return items;
}

/** CSV может содержать id или точное название — второе ищем по каталогу. */
export function findSkinByRef(ref: string): Skin | null {
  const value = String(ref ?? '').trim();
  if (!value) return null;
  const byId = skinsById.get(value);
  if (byId) return byId;
  const needle = value.toLowerCase();
  for (const skin of skinsById.values()) {
    if (skin.name.toLowerCase() === needle) return skin;
  }
  return null;
}

export interface CaseSimulationSample {
  id: string;
  name: string;
  image: string;
  price: number;
  tier: Rarity;
  multiple: number;
}

export interface CaseSimulation {
  rolls: number;
  price: number;
  topName: string;
  topPrice: number;
  topChance: number;
  topHits: number;
  topObserved: number;
  topChanceLow: number;
  topChanceHigh: number;
  topChanceMargin: number;
  averageDrop: number;
  medianMultiple: number;
  p90Multiple: number;
  lossRate: number;
  profitRate: number;
  best: CaseSimulationSample | null;
  worst: CaseSimulationSample | null;
  samples: CaseSimulationSample[];
}

/**
 * Детерминированный прогон рила: тот же сид — тот же результат, поэтому
 * владелец может сравнить два набора предметов, не ловя случайность.
 */
export function simulateCustomCase(
  itemIds: string[],
  price: number,
  rolls = 5000,
  seed = 'admin-preview',
): CaseSimulation {
  const skins = [...new Set(itemIds.map((id) => skinsById.get(id)).filter((skin): skin is Skin => Boolean(skin)))];
  if (!skins.length) {
    return {
      rolls: 0, price: 0, topName: '', topPrice: 0, topChance: 0, topHits: 0,
      topObserved: 0, topChanceLow: 0, topChanceHigh: 100, topChanceMargin: 100,
      averageDrop: 0, medianMultiple: 0, p90Multiple: 0, lossRate: 0, profitRate: 0,
      best: null, worst: null, samples: [],
    };
  }
  const record = assembleCase(
    { id: 'preview', name: 'preview', image: '', released: '', accent: CUSTOM_ACCENTS[0], custom: true },
    skins,
    Math.max(1, Math.round(price)),
    0.94,
    customTier,
    1,
  );
  const count = Math.max(100, Math.min(20_000, Math.round(rolls)));
  const top = record.contents.reduce((best, item) => (item.price > best.price ? item : best), record.contents[0]);
  let topHits = 0;
  let total = 0;
  let losses = 0;
  let profits = 0;
  const multiples: number[] = [];
  const samples: CaseSimulationSample[] = [];
  let bestSample: CaseSimulationSample | null = null;
  let worstSample: CaseSimulationSample | null = null;
  for (let index = 0; index < count; index += 1) {
    const tier = Math.floor(stableUnit(`${seed}:${index}:tier`) * 0xffff_ffff).toString(16).padStart(8, '0');
    const item = Math.floor(stableUnit(`${seed}:${index}:item`) * 0xffff_ffff).toString(16).padStart(8, '0');
    const pick = pickCaseItem(record.contents, `${tier}${item}`);
    if (!pick) continue;
    const multiple = record.price > 0 ? Math.round((pick.price / record.price) * 100) / 100 : 0;
    total += pick.price;
    multiples.push(multiple);
    if (pick.price < record.price) losses += 1;
    if (pick.price > record.price) profits += 1;
    if (pick.skin.id === top.skin.id) topHits += 1;
    if (!bestSample || pick.price > bestSample.price) {
      bestSample = { id: pick.skin.id, name: pick.skin.name, image: pick.skin.image, price: pick.price, tier: pick.tier, multiple };
    }
    if (!worstSample || pick.price < worstSample.price) {
      worstSample = { id: pick.skin.id, name: pick.skin.name, image: pick.skin.image, price: pick.price, tier: pick.tier, multiple };
    }
    if (samples.length < 24) {
      samples.push({ id: pick.skin.id, name: pick.skin.name, image: pick.skin.image, price: pick.price, tier: pick.tier, multiple });
    }
  }
  multiples.sort((a, b) => a - b);
  const median = multiples.length ? multiples[Math.floor(multiples.length / 2)] : 0;
  const p90 = multiples.length ? multiples[Math.min(multiples.length - 1, Math.floor(multiples.length * 0.9))] : 0;
  const achieved = multiples.length;
  const interval = wilsonInterval(topHits, achieved);
  return {
    rolls: achieved,
    price: record.price,
    topName: top.skin.name,
    topPrice: top.price,
    topChance: Math.round((top.chance ?? 0) * 10000) / 100,
    topHits,
    topObserved: achieved ? Math.round((topHits / achieved) * 1000) / 10 : 0,
    topChanceLow: interval.low,
    topChanceHigh: interval.high,
    topChanceMargin: interval.margin,
    averageDrop: achieved ? Math.round((total / achieved) * 100) / 100 : 0,
    medianMultiple: median,
    p90Multiple: p90,
    lossRate: achieved ? Math.round((losses / achieved) * 1000) / 10 : 0,
    profitRate: achieved ? Math.round((profits / achieved) * 1000) / 10 : 0,
    best: bestSample,
    worst: worstSample,
    samples,
  };
}

export function findCustomCase(id: string): CaseRecord | null {
  return customRecords.get(id) ?? null;
}

function publishedCustom(): CaseRecord[] {
  return [...customRecords.values()].filter((record) => customSpecs.get(record.id)?.published);
}

/**
 * Цену кейса можно переопределить на лету: экономика настраивается из админки,
 * а каталог остаётся неизменным снимком Steam. Резолвер получает базовую цену и EV.
 */
export type CasePriceResolver = (id: string, basePrice: number, ev: number) => number;

function priceWith(resolver: CasePriceResolver | undefined, c: CaseRecord): number {
  if (!resolver) return c.price;
  const price = Math.round(resolver(c.id, c.price, c.ev));
  return Number.isFinite(price) && price > 0 ? price : c.price;
}

export function toSummary(c: CaseRecord, resolver?: CasePriceResolver): CaseSummary {
  const topChance = c.contents.reduce((best, item) => (item.price > best.price ? item : best), c.contents[0])?.chance;
  const price = priceWith(resolver, c);
  return {
    id: c.id,
    name: c.name,
    image: CASE_ART_OVERRIDES[c.id] ?? c.image,
    price,
    items: c.contents.length,
    released: c.released,
    accent: c.accent,
    topItem: c.topItem,
    topChance,
    risk: caseRiskOf(price, c.topItem.price),
    tags: caseTagIds(c.contents),
  };
}

export function listCases(resolver?: CasePriceResolver, options: { includeDrafts?: boolean } = {}): CaseSummary[] {
  const all = [...cases, ...(options.includeDrafts ? [...customRecords.values()] : publishedCustom())];
  return all.sort((a, b) => b.price - a.price).map((c) => toSummary(c, resolver));
}

export function getCase(id: string, resolver?: CasePriceResolver, options: { includeDrafts?: boolean } = {}): CaseDetails | null {
  const found = caseMap.get(id) ?? (options.includeDrafts ? customRecords.get(id) : publishedCustom().find((c) => c.id === id));
  if (!found) return null;
  const price = priceWith(resolver, found);
  return {
    ...toSummary(found, resolver),
    contents: found.contents,
    odds: found.odds,
    ev: Math.round(found.ev),
    houseEdge: Math.round((1 - found.ev / price) * 1000) / 10,
  };
}

/** Экономика всех кейсов для админки: базовая цена, EV и содержимое. */
export function caseEconomy(options: { includeDrafts?: boolean } = {}): {
  id: string;
  name: string;
  basePrice: number;
  ev: number;
  items: number;
  topPrice: number;
  custom: boolean;
  published: boolean;
}[] {
  const all = [...cases, ...(options.includeDrafts ? [...customRecords.values()] : publishedCustom())];
  return all.map((c) => ({
    id: c.id,
    name: c.name,
    basePrice: c.price,
    ev: Math.round(c.ev * 100) / 100,
    items: c.contents.length,
    topPrice: c.topItem.price,
    custom: Boolean(c.custom),
    published: c.custom ? Boolean(customSpecs.get(c.id)?.published) : true,
  }));
}

export function rawCase(id: string) {
  return caseMap.get(id) ?? publishedCustom().find((c) => c.id === id) ?? null;
}

/** Админский доступ к черновику: открывать его игрок не может. */
export function rawCaseAny(id: string) {
  return caseMap.get(id) ?? customRecords.get(id) ?? null;
}

/** Розыгрыш по провably-fair хешу: сначала полоса редкости, затем предмет внутри неё. */
export function drawItem(c: CaseRecord, rollHex: string, floatUnit: number): Item {
  const pick = pickCaseItem(c.contents, rollHex);
  if (!pick) throw new Error('пустой кейс');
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

/** Верхний предел цены в каталоге: защищает раскладку от ставок выше самого дорогого скина. */
export function maxCatalogTargetPrice(): number {
  const list = allTargets();
  return list.length > 0 ? list[list.length - 1]!.price : 55_000;
}

export function caseCount() {
  return cases.length + publishedCustom().length;
}

export function itemCount() {
  return [...cases, ...publishedCustom()].reduce((n, c) => n + c.contents.length, 0);
}
