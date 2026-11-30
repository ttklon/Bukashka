import type { Rarity } from '../../shared/types.ts';

export const money = (value: number) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Math.round(value));

export const percent = (chance: number) => {
  const value = chance * 100;
  const digits = value >= 10 ? 1 : value >= 1 ? 2 : 3;
  return `${value.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
};

export const floatText = (value: number) => value.toFixed(6);

export const shortName = (name: string) => name.replace(/^★\s*/, '');

export const RARITY_TINT: Record<Rarity, string> = {
  'Consumer Grade': '#b0c3d9',
  'Industrial Grade': '#5e98d9',
  'Mil-Spec Grade': '#4b69ff',
  Restricted: '#8847ff',
  Classified: '#d32ce6',
  Covert: '#eb4b4b',
  Extraordinary: '#ffc24b',
  Contraband: '#e4ae39',
};

export const RARITY_RU: Record<Rarity, string> = {
  'Consumer Grade': 'Ширпотреб',
  'Industrial Grade': 'Промышленное',
  'Mil-Spec Grade': 'Армейское',
  Restricted: 'Запрещённое',
  Classified: 'Засекреченное',
  Covert: 'Тайное',
  Extraordinary: '★ Редкий предмет',
  Contraband: 'Контрабанда',
};

export const WEAR_RU: Record<string, string> = {
  'Factory New': 'Прямо с завода',
  'Minimal Wear': 'Немного поношенное',
  'Field-Tested': 'После полевых',
  'Well-Worn': 'Поношенное',
  'Battle-Scarred': 'Закалённое в боях',
};

export const dateRu = (iso: string) =>
  new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
