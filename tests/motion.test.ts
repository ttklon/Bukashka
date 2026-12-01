import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const styles = readFileSync(new URL('../src/web/styles.css', import.meta.url), 'utf8');
const home = readFileSync(new URL('../src/web/pages/Home.tsx', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const state = readFileSync(new URL('../src/web/state.tsx', import.meta.url), 'utf8');
const casePage = readFileSync(new URL('../src/web/pages/CasePage.tsx', import.meta.url), 'utf8');

test('движение: системная настройка не отключает анимации молча', () => {
  assert.equal(
    styles.includes('@media (prefers-reduced-motion'),
    false,
    'глобальный reduce-блок возвращает «мёртвый» интерфейс — используйте data-motion',
  );
  assert.ok(styles.includes("html[data-motion='reduced']"), 'должен быть ручной режим «меньше движения»');
  assert.ok(styles.includes("animation-duration: 0.001ms !important"), 'ручной режим должен гасить анимации');
});

test('движение: главная использует переключатель из настроек, а не системный флаг', () => {
  assert.equal(home.includes('useReducedMotion'), false);
  assert.ok(home.includes('const { reduceMotion } = useApp()'));
  assert.ok(index.includes('data-motion="auto"'), 'до монтирования React движение включено');
  assert.ok(state.includes('window.top !== window.self'), 'встроенное превью не наследует reduce от песочницы');
  assert.ok(state.includes("readLocal('bubs:motion')"), 'сохранённый выбор игрока главнее системного');
  assert.equal(casePage.includes('prefers-reduced-motion'), false, 'рулетка должна читать тумблер, а не media');
  assert.ok(casePage.includes('reduceMotion={reduceMotion}'));
});

test('движение: у ключевых поверхностей есть анимации входа и реакции', () => {
  for (const token of [
    '@keyframes section-in',
    '@keyframes card-in',
    '@keyframes hero-float',
    '@keyframes ambient-drift',
    '@keyframes result-pop',
    '.page > :where(section, nav, article, aside, header, div)',
    '.caseGrid > .caseCardWrap',
    '.caseCard:hover',
    '.heroCaseArt::after',
    '.playMode:hover::after',
    '.toast::after',
  ]) {
    assert.ok(styles.includes(token), `нет ${token}`);
  }
});

test('движение: ленивые страницы показывают скелет, а не пустую строку', () => {
  const app = readFileSync(new URL('../src/web/App.tsx', import.meta.url), 'utf8');
  assert.ok(app.includes('routeLoadingSkeleton'));
  assert.equal(app.includes('Загружаем страницу…'), true);
});
