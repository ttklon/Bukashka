/**
 * Отчёт по экономике: сколько в среднем возвращается игроку в каждом режиме.
 * Считает по тем же данным каталога, что видит сайт, и по фактическим настройкам
 * из `var/state.json` (если сервер уже запускался) или переменных окружения.
 *
 *   npm run economy
 *
 * Для Postgres-инсталляции настройки смотрите в админке: GET /api/admin/economy.
 */
import { existsSync, readFileSync } from 'node:fs';
import { listCases, rawCase } from '../src/shared/catalog.ts';
import {
  DEFAULT_ECONOMY,
  caseMargin,
  casePriceOf,
  contractRtp,
  normalizeEconomyConfig,
  type EconomyConfig,
} from '../src/shared/economy-config.ts';
import { xpForLevel } from '../src/shared/rewards.ts';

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

const env = process.env;
const fromEnv: Partial<EconomyConfig> = {
  ...(env.ECONOMY_CASE_MODE === 'catalog' || env.ECONOMY_CASE_MODE === 'target-rtp'
    ? { casePriceMode: env.ECONOMY_CASE_MODE }
    : {}),
  ...(env.ECONOMY_TARGET_RTP ? { targetRtp: Number(env.ECONOMY_TARGET_RTP) } : {}),
  ...(env.SELLBACK_RATE ? { sellbackRate: Number(env.SELLBACK_RATE) } : {}),
  ...(env.UPGRADE_EDGE ? { upgradeEdge: Number(env.UPGRADE_EDGE) } : {}),
  ...(env.PLINKO_EDGE ? { plinkoEdge: Number(env.PLINKO_EDGE) } : {}),
  ...(env.DICE_EDGE ? { diceEdge: Number(env.DICE_EDGE) } : {}),
  ...(env.CRASH_EDGE ? { crashEdge: Number(env.CRASH_EDGE) } : {}),
  ...(env.WHEEL_EDGE ? { wheelEdge: Number(env.WHEEL_EDGE) } : {}),
  ...(env.RAKEBACK_PERCENT ? { rakebackPercent: Number(env.RAKEBACK_PERCENT) } : {}),
};

const stored = settingsFromState();
const { config } = normalizeEconomyConfig({ ...DEFAULT_ECONOMY, ...fromEnv, ...(stored ?? {}) });
const source = stored ? 'из настроек сервера (var/state.json)' : 'значения по умолчанию + env';

const cases = listCases().map((summary) => {
  const record = rawCase(summary.id);
  const ev = record ? record.contents.reduce((sum, item) => sum + item.chance * item.price, 0) : 0;
  const price = casePriceOf(summary.id, summary.price, ev, config);
  return {
    name: summary.name,
    basePrice: summary.price,
    price,
    ev,
    rtp: price > 0 ? ev / price : 0,
    margin: caseMargin(ev, price),
  };
});

cases.sort((a, b) => a.rtp - b.rtp);
const avg = (pick: (row: (typeof cases)[number]) => number) =>
  cases.reduce((sum, row) => sum + pick(row), 0) / Math.max(1, cases.length);

const openRtp = avg((row) => row.rtp);
const saleRtp = avg((row) => row.rtp * config.sellbackRate);
const upgradeRtp = 1 - config.upgradeEdge;
const contract = contractRtp(config);

console.log(`BUBS DROP · экономика (${source})\n`);
console.log('Кейсы (42)');
for (const row of cases.slice(0, 4)) {
  console.log(
    `  низкий  ${row.name.padEnd(30)} цена ${String(row.price).padStart(5)}  EV ${row.ev.toFixed(1).padStart(7)}  RTP ${(row.rtp * 100).toFixed(1)}%`,
  );
}
for (const row of cases.slice(-3)) {
  console.log(
    `  высокий ${row.name.padEnd(30)} цена ${String(row.price).padStart(5)}  EV ${row.ev.toFixed(1).padStart(7)}  RTP ${(row.rtp * 100).toFixed(1)}%`,
  );
}
console.log(`\n  режим цены: ${config.casePriceMode}, цель RTP ${(config.targetRtp * 100).toFixed(1)}%`);
console.log(`  средний RTP при открытии: ${(openRtp * 100).toFixed(1)}%`);
console.log(`  средний RTP после продажи за ${(config.sellbackRate * 100).toFixed(0)}%: ${(saleRtp * 100).toFixed(1)}%`);
console.log(`  средняя маржа площадки до бонусов: ${(100 - openRtp * 100).toFixed(1)}%`);

console.log('\nДругие режимы');
console.log(`  апгрейд: ${(upgradeRtp * 100).toFixed(1)}% (комиссия ${(config.upgradeEdge * 100).toFixed(1)}%)`);
console.log(`  мины: ${((1 - config.minesEdge) * 100).toFixed(1)}% (маржа ${(config.minesEdge * 100).toFixed(1)}%)`);
console.log(`  плинко: ${((1 - config.plinkoEdge) * 100).toFixed(1)}% (маржа ${(config.plinkoEdge * 100).toFixed(1)}%)`);
console.log(`  кости: ${((1 - config.diceEdge) * 100).toFixed(1)}% (маржа ${(config.diceEdge * 100).toFixed(1)}%)`);
console.log(`  колесо: ${((1 - config.wheelEdge) * 100).toFixed(1)}% (маржа ${(config.wheelEdge * 100).toFixed(1)}%)`);
console.log(`  краш: ${((1 - config.crashEdge) * 100).toFixed(1)}% (маржа ${(config.crashEdge * 100).toFixed(1)}%)`);
console.log(
  `  раскладка: ${(contract * 100).toFixed(1)}% (вилка ${(config.contractBandLow * 100).toFixed(0)}–${(config.contractBandHigh * 100).toFixed(0)}%)`,
);
console.log(
  `  рейкбек: ${config.rakebackPercent}% оборота, капля дня ${config.dailyBonus}, приветственный ${config.welcomeBonus}`,
);
console.log(`  уровень 2 наступает на ${xpForLevel(2)} XP, награда за уровень ${config.levelReward}`);

const mix = [
  { mode: 'кейсы', share: 0.6, rtp: saleRtp },
  { mode: 'апгрейд', share: 0.25, rtp: upgradeRtp },
  { mode: 'раскладки', share: 0.15, rtp: contract },
];
const blended = mix.reduce((sum, entry) => sum + entry.share * entry.rtp, 0);
console.log('\nСценарий 60/25/15 (кейсы/апгрейд/раскладки)');
for (const entry of mix) console.log(`  ${entry.mode.padEnd(10)} доля ${(entry.share * 100).toFixed(0)}%  возврат ${(entry.rtp * 100).toFixed(1)}%`);
console.log(`  итого RTP ${(blended * 100).toFixed(1)}%, маржа ${((1 - blended) * 100).toFixed(1)}% до бонусов`);

// Рейкбек и уровни — подарки сверху: они повышают возврат, а не маржу.
const giftRtp = (config.rakebackPercent / 100) * 0.6;
console.log(
  `  рейкбек ${config.rakebackPercent}% на долю кейсов добавляет ${(giftRtp * 100).toFixed(2)} п.п. RTP → маржа ${((1 - blended - giftRtp) * 100).toFixed(1)}%`,
);
console.log('\nЧто менять, если маржа мала:');
console.log('  1) targetRtp в админке → ниже (например 0,90);');
console.log('  2) sellbackRate → ниже (0,85);');
console.log('  3) upgradeEdge / вилка раскладки;');
console.log('  4) урезать бонусы: welcomeBonus, dailyBonus, rakebackPercent.');
console.log('\nИзменить можно без пересборки: /admin → «Экономика площадки».');
