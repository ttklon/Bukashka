import type { Rarity } from './types.ts';

/** Быстрые подборки каталога: по оружию, а не только по цене. */
export interface CaseTag {
  id: string;
  label: string;
  test: RegExp;
}

export const CASE_TAGS: CaseTag[] = [
  { id: 'knife', label: 'С ножами', test: /^★\s*(?!.*(?:Gloves|Wraps))/ },
  { id: 'gloves', label: 'С перчатками', test: /^★\s*.*(?:Gloves|Wraps)/ },
  { id: 'ak', label: 'AK-47', test: /AK-47/ },
  { id: 'awp', label: 'AWP', test: /AWP/ },
  { id: 'm4', label: 'M4', test: /M4A4|M4A1-S/ },
  { id: 'deagle', label: 'Desert Eagle', test: /Desert Eagle/ },
  { id: 'usp', label: 'USP-S', test: /USP-S/ },
];

/**
 * Теги считаются по фактическому содержимому кейса, а не по названию.
 * Один предмет может дать кейсу несколько тегов — это нормально.
 */
export function caseTagIds(contents: { skin: { name: string }; tier?: Rarity }[]): string[] {
  return CASE_TAGS.filter((tag) => contents.some((entry) => tag.test.test(entry.skin.name))).map((tag) => tag.id);
}
