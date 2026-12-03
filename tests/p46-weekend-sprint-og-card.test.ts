import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  weekendSprintWindow,
  calculateSprintPoints,
  sprintPrizePool,
  splitSprintPrize,
  DEFAULT_WEEKEND_SPRINT,
} from '../src/shared/weekend-sprint.ts';
import {
  isOgCardEligible,
  buildKnifeOgCardData,
  renderKnifeOgCard,
  OG_CARD_WIDTH,
  OG_CARD_HEIGHT,
} from '../src/shared/knife-og-card.ts';
import type { HistoryEntry, Item, Rarity } from '../src/shared/types.ts';

function makeItem(name: string, price: number, rarity: Rarity): Item {
  return {
    id: `skin-${name}`,
    name,
    price,
    image: 'https://example.com/skin.png',
    rarity,
    category: 'Knives',
    wear: 'Factory New',
    float: 0.05,
  } as Item;
}

function makeHistory(entries: { kind: HistoryEntry['kind']; item?: Item; at: string; title?: string }[]): HistoryEntry[] {
  return entries.map((e, i) => ({
    id: `h-${i}`,
    kind: e.kind,
    title: e.title ?? 'Кейс',
    item: e.item,
    value: e.item?.price ?? 0,
    at: e.at,
  }));
}

describe('P46-05 weekend sprint', () => {
  it('weekendSprintWindow active on Friday', () => {
    const fri = new Date(Date.UTC(2026, 11, 4, 12, 0, 0)); // Fri Dec 4 2026
    const w = weekendSprintWindow(fri);
    assert.equal(w.active, true);
    assert.equal(w.startsAt.getUTCDay(), 5); // Friday
    assert.equal(w.endsAt.getUTCDay(), 1); // Monday
  });

  it('weekendSprintWindow active on Saturday', () => {
    const sat = new Date(Date.UTC(2026, 11, 5, 12, 0, 0)); // Sat Dec 5 2026
    const w = weekendSprintWindow(sat);
    assert.equal(w.active, true);
  });

  it('weekendSprintWindow active on Sunday', () => {
    const sun = new Date(Date.UTC(2026, 11, 6, 12, 0, 0)); // Sun Dec 6 2026
    const w = weekendSprintWindow(sun);
    assert.equal(w.active, true);
    assert.equal(w.startsAt.getUTCDay(), 5); // Friday
  });

  it('weekendSprintWindow inactive on Wednesday', () => {
    const wed = new Date(Date.UTC(2026, 11, 2, 12, 0, 0)); // Wed Dec 2 2026
    const w = weekendSprintWindow(wed);
    assert.equal(w.active, false);
  });

  it('calculateSprintPoints counts only Covert+ drops in window', () => {
    const start = new Date(Date.UTC(2026, 11, 4, 0, 0, 0)); // Fri
    const end = new Date(Date.UTC(2026, 11, 7, 0, 0, 0)); // Mon
    const now = new Date(Date.UTC(2026, 11, 5, 14, 0, 0)); // Sat afternoon
    const history = makeHistory([
      { kind: 'open', item: makeItem('Karambit Fade', 50000, 'Extraordinary'), at: new Date(Date.UTC(2026, 11, 5, 10)).toISOString() },
      { kind: 'open', item: makeItem('AWP Asiimov', 2000, 'Covert'), at: new Date(Date.UTC(2026, 11, 5, 11)).toISOString() },
      { kind: 'open', item: makeItem('P250 Sand Dune', 30, 'Mil-Spec Grade'), at: new Date(Date.UTC(2026, 11, 5, 12)).toISOString() },
      { kind: 'sale', item: makeItem('AK Redline', 500, 'Classified'), at: new Date(Date.UTC(2026, 11, 5, 13)).toISOString() },
    ]);
    const result = calculateSprintPoints(history, start, end, now);
    // Karambit ×3 = 150000, AWP ×2 = 4000, P250 ×0 = 0, sale skipped
    assert.equal(result.points, 154000);
    assert.equal(result.knifeCount, 1);
    assert.equal(result.bestDropName, 'Karambit Fade');
    assert.equal(result.bestDropRarity, 'Extraordinary');
  });

  it('calculateSprintPoints ignores drops outside window', () => {
    const start = new Date(Date.UTC(2026, 11, 4, 0, 0, 0));
    const end = new Date(Date.UTC(2026, 11, 7, 0, 0, 0));
    const history = makeHistory([
      { kind: 'open', item: makeItem('Karambit', 50000, 'Extraordinary'), at: new Date(Date.UTC(2026, 11, 3, 10)).toISOString() }, // before window
      { kind: 'open', item: makeItem('AWP Dragon Lore', 80000, 'Covert'), at: new Date(Date.UTC(2026, 11, 8, 10)).toISOString() }, // after window
    ]);
    const result = calculateSprintPoints(history, start, end);
    assert.equal(result.points, 0);
  });

  it('sprintPrizePool caps at maxPool', () => {
    const pool = sprintPrizePool(10_000_000, DEFAULT_WEEKEND_SPRINT);
    assert.equal(pool, DEFAULT_WEEKEND_SPRINT.maxPoolRub);
  });

  it('sprintPrizePool returns 0 below minPool', () => {
    const pool = sprintPrizePool(100, DEFAULT_WEEKEND_SPRINT);
    assert.equal(pool, 0);
  });

  it('sprintPrizePool calculates correctly', () => {
    const pool = sprintPrizePool(1_000_000, DEFAULT_WEEKEND_SPRINT);
    // 1.5% of 1M = 15000, within range
    assert.equal(pool, 15000);
  });

  it('splitSprintPrize distributes with remainder to first', () => {
    const amounts = splitSprintPrize(10000, [0.25, 0.18, 0.13]);
    const sum = amounts.reduce((a, b) => a + b, 0);
    assert.equal(sum, 10000);
    assert.ok(amounts[0]! > amounts[1]!);
  });
});

describe('P46-06 knife OG card', () => {
  it('isOgCardEligible true for knife', () => {
    assert.equal(isOgCardEligible(makeItem('Karambit', 50000, 'Extraordinary')), true);
  });

  it('isOgCardEligible true for expensive Covert', () => {
    assert.equal(isOgCardEligible(makeItem('AWP Dragon Lore', 80000, 'Covert')), true);
  });

  it('isOgCardEligible false for cheap Covert', () => {
    assert.equal(isOgCardEligible(makeItem('AWP Asiimov', 500, 'Covert')), false);
  });

  it('isOgCardEligible false for Mil-Spec', () => {
    assert.equal(isOgCardEligible(makeItem('P250', 30, 'Mil-Spec Grade')), false);
  });

  it('renderKnifeOgCard produces valid SVG', () => {
    const data = buildKnifeOgCardData(
      makeItem('★ Karambit | Fade', 50000, 'Extraordinary'),
      'Гамма Про',
      'Player1',
      '#ffd166',
      new Date().toISOString(),
    );
    const svg = renderKnifeOgCard(data);
    assert.ok(svg.includes('<svg'));
    assert.ok(svg.includes('Karambit'));
    assert.ok(svg.includes('50')); // price 50000
    assert.ok(svg.includes('НОЖ ВЫБИТ'));
    assert.ok(svg.includes(`width="${OG_CARD_WIDTH}"`));
    assert.ok(svg.includes(`height="${OG_CARD_HEIGHT}"`));
  });

  it('renderKnifeOgCard escapes XML special chars', () => {
    const data = buildKnifeOgCardData(
      makeItem('Skin <test> & "quotes"', 1000, 'Covert'),
      'Кейс',
      'Player&Co',
      '#eb4b4b',
      new Date().toISOString(),
    );
    const svg = renderKnifeOgCard(data);
    assert.ok(!svg.includes('<test>'));
    assert.ok(svg.includes('&lt;test&gt;'));
    assert.ok(svg.includes('&amp;'));
  });
});
