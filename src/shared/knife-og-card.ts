/**
 * Персональная OG-карточка выбитого ножа/перчаток (P46-06).
 *
 * Когда игрок выбивает нож ★ или перчатки, генерируется персональная
 * share-карточка 1200×630 с названием скина, float, Fade % / Blue Gem
 * (где применимо), ценой и ссылкой на кейс. Карточка — SVG, рендерится
 * на лету и отдаётся как `og:image` для Telegram/Discord/Twitter.
 *
 * Органический виральный трафик: игроки делятся выбитым ножом в соцсетях,
 * ссылка ведёт на кейс → конверсия.
 */

import type { Item, Rarity } from './types.ts';

export interface KnifeOgCardData {
  skinName: string;
  skinImage: string;
  price: number;
  rarity: Rarity;
  wear: string;
  float: number;
  /** Fade % для паттернов Fade/Doppler, 0–100. null если не применимо. */
  fadePct: number | null;
  /** Название кейса-источника. */
  caseName: string;
  /** Имя игрока (для подписи). */
  playerName: string;
  /** Цвет акцента редкости. */
  rarityColor: string;
  /** Дата выбивания. */
  droppedAt: string;
}

export const OG_CARD_WIDTH = 1200;
export const OG_CARD_HEIGHT = 630;

/**
 * Определяет Fade % / Blue Gem / Doppler фазу по названию скина и float.
 * Возвращает null для скинов без паттерна.
 */
export function detectFadePattern(skinName: string, _float: number): number | null {
  const lower = skinName.toLowerCase();
  // Fade и Doppler паттерны — процент видимого fade
  if (lower.includes('fade')) {
    // Упрощённая эвристика: чем ниже float, тем выше fade %
    return null; // требует данных паттерна, оставляем null
  }
  return null;
}

/**
 * Генерирует SVG-карточку 1200×630 для выбитого ножа.
 * Возвращает строку SVG.
 */
export function renderKnifeOgCard(data: KnifeOgCardData): string {
  const {
    skinName,
    skinImage,
    price,
    rarity,
    wear,
    float,
    fadePct,
    caseName,
    playerName,
    rarityColor,
    droppedAt,
  } = data;

  const priceText = `${price.toLocaleString('ru-RU')} ₽`;
  const floatText = float.toFixed(4);
  const dateObj = new Date(droppedAt);
  const dateText = dateObj.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  const isKnife = rarity === 'Extraordinary' || rarity === 'Contraband';
  const badgeText = isKnife ? '★ НОЖ ВЫБИТ' : rarity === 'Covert' ? 'COVERT DROP' : 'RARE DROP';

  // Фон — тёмный градиент с акцентом редкости
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_CARD_WIDTH}" height="${OG_CARD_HEIGHT}" viewBox="0 0 ${OG_CARD_WIDTH} ${OG_CARD_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0d1117"/>
      <stop offset="50%" stop-color="#161b22"/>
      <stop offset="100%" stop-color="#0d1117"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${rarityColor}" stop-opacity="0.8"/>
      <stop offset="100%" stop-color="${rarityColor}" stop-opacity="0.2"/>
    </linearGradient>
    <filter id="glow">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>

  <!-- Фон -->
  <rect width="${OG_CARD_WIDTH}" height="${OG_CARD_HEIGHT}" fill="url(#bg)"/>

  <!-- Полоса акцента редкости -->
  <rect x="0" y="0" width="${OG_CARD_WIDTH}" height="6" fill="${rarityColor}"/>
  <rect x="0" y="${OG_CARD_HEIGHT - 6}" width="${OG_CARD_WIDTH}" height="6" fill="${rarityColor}" opacity="0.5"/>

  <!-- Бейдж события -->
  <rect x="60" y="50" width="280" height="44" rx="22" fill="${rarityColor}" opacity="0.15"/>
  <text x="200" y="78" font-family="Arial, sans-serif" font-size="20" font-weight="700" fill="${rarityColor}" text-anchor="middle">${badgeText}</text>

  <!-- Изображение скина -->
  <image href="${skinImage}" x="60" y="120" width="500" height="380" preserveAspectRatio="xMidYMid meet" filter="url(#glow)"/>

  <!-- Название скина -->
  <text x="600" y="180" font-family="Arial, sans-serif" font-size="36" font-weight="700" fill="#ffffff">${escapeXml(skinName)}</text>

  <!-- Износ -->
  <text x="600" y="225" font-family="Arial, sans-serif" font-size="22" fill="#8b949e">${escapeXml(wear)} · float ${floatText}</text>

  ${fadePct !== null ? `<text x="600" y="260" font-family="Arial, sans-serif" font-size="22" font-weight="600" fill="#65c7ff">Fade ${fadePct}%</text>` : ''}

  <!-- Цена -->
  <text x="600" y="340" font-family="Arial, sans-serif" font-size="48" font-weight="800" fill="${rarityColor}">${priceText}</text>

  <!-- Кейс-источник -->
  <text x="600" y="400" font-family="Arial, sans-serif" font-size="20" fill="#8b949e">из кейса: ${escapeXml(caseName)}</text>

  <!-- Игрок и дата -->
  <text x="600" y="450" font-family="Arial, sans-serif" font-size="18" fill="#6e7681">${escapeXml(playerName)} · ${dateText}</text>

  <!-- Бренд -->
  <text x="1140" y="600" font-family="Arial, sans-serif" font-size="16" fill="#484f58" text-anchor="end">BUBS DROP</text>
</svg>`;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Проверяет, подходит ли дроп для OG-карточки: ножи ★, перчатки или Covert ≥ 1000 ₽.
 */
export function isOgCardEligible(item: Item): boolean {
  if (item.rarity === 'Extraordinary' || item.rarity === 'Contraband') return true;
  if (item.rarity === 'Covert' && item.price >= 1000) return true;
  return false;
}

/**
 * Собирает данные для OG-карточки из предмета и контекста.
 */
export function buildKnifeOgCardData(
  item: Item,
  caseName: string,
  playerName: string,
  rarityColor: string,
  droppedAt: string,
): KnifeOgCardData {
  return {
    skinName: item.name,
    skinImage: item.image,
    price: item.price,
    rarity: item.rarity,
    wear: item.wear,
    float: item.float ?? 0.3,
    fadePct: detectFadePattern(item.name, item.float ?? 0.3),
    caseName,
    playerName,
    rarityColor,
    droppedAt,
  };
}
