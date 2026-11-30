/**
 * Отчёт по экономике: сколько в среднем возвращается игроку в каждом режиме.
 * Считает по тем же данным каталога, что видит сайт. Запуск: `npm run economy`.
 */
import { listCases, rawCase } from '../src/shared/catalog.ts';
import { CONTRACT_BAND_HIGH, CONTRACT_BAND_LOW } from '../src/shared/economy.ts';

const SALE_SHARE = 0.9;
const UPGRADE_EDGE = Math.min(0.3, Math.max(0, Number(process.env.UPGRADE_EDGE ?? 0.05)));
const DAILY = 150;
const DEPOSIT_BONUS = 0.1;

const rows = listCases().map((summary) => {
  const record = rawCase(summary.id);
  const ev = record ? record.contents.reduce((sum, item) => sum + item.chance * item.price, 0) : 0;
  return {
    name: summary.name,
    price: summary.price,
    ev,
    openRtp: ev / summary.price,
    saleRtp: (ev * SALE_SHARE) / summary.price,
  };
});

rows.sort((a, b) => a.saleRtp - b.saleRtp);

const avg = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((sum, row) => sum + pick(row), 0) / rows.length;
const contractRtp = (CONTRACT_BAND_LOW + CONTRACT_BAND_HIGH) / 2;
const upgradeRtp = 1 - UPGRADE_EDGE;

console.log('Кейсы (42): возврат игроку, если он сразу продаёт дроп за 90%');
for (const row of rows.slice(0, 5)) {
  console.log(`  низкий  ${row.name.padEnd(32)} цена ${String(row.price).padStart(4)}  EV ${row.ev.toFixed(1).padStart(6)}  возврат ${(row.saleRtp * 100).toFixed(1)}%`);
}
for (const row of rows.slice(-3)) {
  console.log(`  высокий ${row.name.padEnd(32)} цена ${String(row.price).padStart(4)}  EV ${row.ev.toFixed(1).padStart(6)}  возврат ${(row.saleRtp * 100).toFixed(1)}%`);
}

const caseRtp = avg((row) => row.saleRtp);
console.log(`\nСредний возврат кейсов после продажи: ${(caseRtp * 100).toFixed(1)}%`);
console.log(`  до продажи (EV/цена): ${(avg((row) => row.openRtp) * 100).toFixed(1)}%, продажа забирает ${((1 - SALE_SHARE) * 100).toFixed(0)}%`);
console.log(`Апгрейд: ${(upgradeRtp * 100).toFixed(1)}% (комиссия ${(UPGRADE_EDGE * 100).toFixed(1)}%)`);
console.log(`Раскладка: ${(contractRtp * 100).toFixed(1)}% (вилка ${CONTRACT_BAND_LOW * 100}–${CONTRACT_BAND_HIGH * 100}%)`);
console.log(`\nБонусы сверху: капля дня ${DAILY} и +${(DEPOSIT_BONUS * 100).toFixed(0)}% к первому депозиту`);

const mix = [
  { mode: 'кейсы', share: 0.6, rtp: caseRtp },
  { mode: 'апгрейд', share: 0.25, rtp: upgradeRtp },
  { mode: 'раскладки', share: 0.15, rtp: contractRtp },
];
const rtp = mix.reduce((sum, entry) => sum + entry.share * entry.rtp, 0);
console.log('\nСценарий 60/25/15 (кейсы/апгрейд/раскладки):');
for (const entry of mix) console.log(`  ${entry.mode.padEnd(10)} доля ${(entry.share * 100).toFixed(0)}%  возврат ${(entry.rtp * 100).toFixed(1)}%`);
console.log(`  итого RTP ${(rtp * 100).toFixed(1)}%, маржа площадки ${((1 - rtp) * 100).toFixed(1)}% до бонусов`);

const targets = [0.92, 0.94, 0.96];
console.log('\nСколько поднять цены кейсов, чтобы выйти на целевой RTP (остальное без изменений):');
for (const target of targets) {
  const factor = caseRtp / target;
  console.log(`  RTP ${(target * 100).toFixed(0)}% → цены ×${factor.toFixed(3)} (+${((factor - 1) * 100).toFixed(1)}%)`);
}
console.log('\nИли снизить долю продажи:');
for (const share of [0.85, 0.8, 0.75]) {
  console.log(`  продажа ${(share * 100).toFixed(0)}% → возврат кейсов ${(avg((row) => (row.ev * share) / row.price) * 100).toFixed(1)}%`);
}
