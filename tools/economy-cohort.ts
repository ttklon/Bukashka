/**
 * Экономика новичка и точка окупаемости.
 *
 * Считает по тем же кейсам и весам, что реальное открытие:
 *  1) сколько в среднем стоит гарантия первого кейса (добор до 110 % цены, не больше 160);
 *  2) сколько стоит приветственный бонус и подарки за активный день;
 *  3) при каком обороте маржа покрывает CAC и подарки.
 *
 *   npm run economy:cohort
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { listCases, rawCase } from '../src/shared/catalog.ts';
import { pickCaseItem } from '../src/shared/provable.ts';
import {
  DEFAULT_ECONOMY,
  caseMargin,
  casePriceOf,
  normalizeEconomyConfig,
  type EconomyConfig,
} from '../src/shared/economy-config.ts';
import { FIRST_CASE_GUARANTEE_MAX, firstCaseGuarantee } from '../src/shared/first-case.ts';
import { questsOfDay, utcDateKey } from '../src/shared/rewards.ts';

const DRAWS = 4000;
const cases = listCases();
const drawsByCase = cases.map((summary) => {
  const record = rawCase(summary.id);
  const contents = record?.contents ?? [];
  let topUp = 0;
  for (let i = 0; i < DRAWS; i += 1) {
    const prize = pickCaseItem(contents, randomBytes(32).toString('hex'));
    const guarantee = firstCaseGuarantee(summary.price, prize?.price ?? 0, false);
    topUp += guarantee?.amount ?? 0;
  }
  const ev = contents.reduce((sum, item) => sum + item.chance * item.price, 0);
  return {
    name: summary.name,
    price: summary.price,
    ev,
    margin: caseMargin(ev, summary.price),
    topUp: topUp / DRAWS,
  };
});

const avg = (pick: (row: (typeof drawsByCase)[number]) => number) =>
  drawsByCase.reduce((sum, row) => sum + pick(row), 0) / Math.max(1, drawsByCase.length);

const avgPrice = avg((row) => row.price);
const avgMargin = avg((row) => row.margin);
const avgTopUp = avg((row) => row.topUp);

// Средняя стоимость трёх квестов дня по году: набор детерминирован датой.
let questReward = 0;
const start = new Date('2026-01-01T00:00:00Z').getTime();
for (let day = 0; day < 365; day += 1) {
  const key = utcDateKey(new Date(start + day * 86_400_000));
  questReward += questsOfDay(key).reduce((sum, quest) => sum + quest.reward, 0);
}
questReward /= 365;

function settingsFromState(): Partial<EconomyConfig> | null {
  const path = process.env.STATE_PATH ?? 'var/state.json';
  if (!existsSync(path)) return null;
  try {
    const state = JSON.parse(readFileSync(path, 'utf8')) as { settings?: { economy?: Partial<EconomyConfig> } };
    return state.settings?.economy ?? null;
  } catch {
    return null;
  }
}

const stored = settingsFromState();
const config: EconomyConfig = normalizeEconomyConfig({ ...DEFAULT_ECONOMY, ...(stored ?? {}) }).config;
const welcome = config.welcomeBonus;
const daily = config.dailyBonus;
const giftsPerActiveDay = daily + questReward;
const cac = welcome + avgTopUp;

console.log('BUBS DROP · экономика новичка\n');
console.log(`  средний кейс            ${avgPrice.toFixed(1)} капель`);
console.log(`  средняя маржа кейса     ${avgMargin.toFixed(1)}%`);
console.log(`  гарантия первого кейса  в среднем ${avgTopUp.toFixed(1)} (потолок ${FIRST_CASE_GUARANTEE_MAX})`);
console.log(`  приветственный бонус    ${welcome}`);
console.log(`  CAC (бонус + гарантия)  ${cac.toFixed(1)} капель\n`);
console.log(`  подарки за активный день: капля ${daily} + квесты ${questReward.toFixed(1)} = ${giftsPerActiveDay.toFixed(1)}`);

const marginRate = avgMargin / 100;
const perTurnover = (turnover: number) => {
  const gross = turnover * marginRate;
  const net = gross - giftsPerActiveDay;
  return { gross, net };
};

console.log('\n  Оборот   маржа   подарки  доля   вклад    после CAC');
for (const turnover of [500, 1000, 2000, 3000, 5000, 10_000]) {
  const { gross, net } = perTurnover(turnover);
  const afterCac = net - cac;
  const share = (giftsPerActiveDay / turnover) * 100;
  console.log(
    `  ${String(turnover).padStart(6)}  ${gross.toFixed(0).padStart(6)}  ${giftsPerActiveDay.toFixed(0).padStart(7)}  ${`${share.toFixed(1)}%`.padStart(6)}  ${net.toFixed(0).padStart(6)}  ${afterCac.toFixed(0).padStart(9)}`,
  );
}

const breakEvenGifts = giftsPerActiveDay / marginRate;
const breakEvenFirstDay = (cac + giftsPerActiveDay) / marginRate;
console.log(
  `\n  Оборот без убытка на подарках: ${Math.ceil(breakEvenGifts)} за активный день`,
);
console.log(
  `  Оборот, после которого покрыт CAC: ${Math.ceil(breakEvenFirstDay)} (один активный день с полным набором квестов)`,
);
const giftShareAt2k = (giftsPerActiveDay / 2000) * 100;
console.log(
  `  Доля подарков при обороте 2 000: ${giftShareAt2k.toFixed(1)}% — ${giftShareAt2k > 15 ? 'ВЫШЕ порога 15%, поднять алерт' : 'ниже порога 15%'}.`,
);
console.log('  Дальше каждый день: маржа × оборот − подарки. RTP кейсов при этом не меняется.');
