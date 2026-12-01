import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getCase,
  listCases,
  parseMarketHashName,
  priceFor,
  skinByMarketHashName,
} from '../src/shared/catalog.ts';

test('каталог не пустой, у кейсов положительная цена', () => {
  const cases = listCases();
  assert.ok(cases.length >= 40);
  for (const entry of cases) {
    assert.ok(entry.price >= 25, `${entry.name}: ${entry.price}`);
    assert.ok(entry.items > 0);
    assert.ok((entry.topChance ?? 0) > 0, `${entry.name}: нет шанса топ-дропа`);
  }
});

test('шансы кейса суммируются в единицу, EV и маржа конечны', () => {
  for (const summary of listCases().slice(0, 10)) {
    const details = getCase(summary.id);
    assert.ok(details);
    const sum = details.contents.reduce((total, item) => total + item.chance, 0);
    assert.ok(Math.abs(sum - 1) < 0.00001, `${details.name}: ${sum}`);
    assert.ok(details.ev > 0);
    assert.ok(details.houseEdge > -100 && details.houseEdge < 100, `${details.name}: ${details.houseEdge}`);
  }
});

test('market_hash_name сопоставляется с каталогом, wear извлекается', () => {
  const parsed = parseMarketHashName('AK-47 | Redline (Field-Tested)');
  assert.equal(parsed.base, 'AK-47 | Redline');
  assert.equal(parsed.wear, 'Field-Tested');

  const statTrak = parseMarketHashName('StatTrak™ AK-47 | Redline (Minimal Wear)');
  assert.equal(statTrak.base, 'AK-47 | Redline');
  assert.equal(statTrak.wear, 'Minimal Wear');

  const matched = skinByMarketHashName('AK-47 | Redline (Field-Tested)');
  assert.ok(matched);
  assert.equal(matched.skin.name, 'AK-47 | Redline');
  assert.equal(skinByMarketHashName('Sticker | Katowice 2014'), null);
});

test('износ влияет на цену предсказуемо', () => {
  const matched = skinByMarketHashName('AK-47 | Redline (Field-Tested)');
  assert.ok(matched);
  const fn = priceFor(matched.skin, 'Factory New');
  const bs = priceFor(matched.skin, 'Battle-Scarred');
  assert.ok(fn > bs);
});
