import assert from 'node:assert/strict';
import test from 'node:test';
import { lowMarginStreak } from '../src/shared/margin-alert.ts';

const day = (date: string, turnover: number, net: number) => ({ date, turnover, net });

test('маржа: три полных дня ниже 5 % дают один алерт', () => {
  const result = lowMarginStreak([
    day('2026-11-26', 10_000, 400),
    day('2026-11-27', 12_000, 300),
    day('2026-11-28', 9_000, 350),
  ]);
  assert.ok(result);
  assert.equal(result?.days.length, 3);
  assert.equal(result?.margin.toFixed(3), '0.035');
  assert.match(result?.text ?? '', /Маржа ниже 5,0% 3 дн\. подряд/);
  assert.match(result?.text ?? '', /4,0% \/ 2,5% \/ 3,9%/);
});

test('маржа: один день выше 5 % сбрасывает серию', () => {
  const result = lowMarginStreak([
    day('2026-11-26', 10_000, 400),
    day('2026-11-27', 12_000, 800),
    day('2026-11-28', 9_000, 350),
  ]);
  assert.equal(result, null);
});

test('маржа: разрыв в датах и низкий оборот не считаются трендом', () => {
  assert.equal(
    lowMarginStreak([day('2026-11-25', 10_000, 100), day('2026-11-27', 10_000, 100), day('2026-11-28', 10_000, 100)]),
    null,
  );
  assert.equal(
    lowMarginStreak([day('2026-11-26', 999, 10), day('2026-11-27', 12_000, 300), day('2026-11-28', 9_000, 350)]),
    null,
  );
});

test('маржа: отрицательная маржа тоже попадает в алерт', () => {
  const result = lowMarginStreak([
    day('2026-11-26', 5_000, -500),
    day('2026-11-27', 5_000, -250),
    day('2026-11-28', 5_000, -100),
  ]);
  assert.ok(result);
  assert.match(result?.text ?? '', /−10,0% \/ −5,0% \/ −2,0%/);
});
