/** Сохраняемые сравнения наборов: владелец не собирает те же два состава руками. */
export interface ComparePreset {
  id: string;
  name: string;
  leftName: string;
  rightName: string;
  leftItemIds: string[];
  rightItemIds: string[];
  price: number;
  rolls: number;
  seed: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface ComparePresetInput {
  id?: unknown;
  name?: unknown;
  leftName?: unknown;
  rightName?: unknown;
  leftItemIds?: unknown;
  rightItemIds?: unknown;
  price?: unknown;
  rolls?: unknown;
  seed?: unknown;
}

const clean = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();

const normalizeIds = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const entry of value) {
    const id = clean(entry).slice(0, 80);
    if (id) seen.add(id);
  }
  return [...seen].slice(0, 40);
};

export function planComparePreset(
  input: ComparePresetInput,
  at: string,
  actor: string,
  id: string,
): { ok: true; preset: ComparePreset } | { ok: false; code: string; error: string } {
  const name = clean(input.name).slice(0, 60);
  const leftItemIds = normalizeIds(input.leftItemIds);
  const rightItemIds = normalizeIds(input.rightItemIds);
  if (name.length < 3) return { ok: false, code: 'name_short', error: 'Название сравнения: минимум 3 символа' };
  if (leftItemIds.length < 3 || rightItemIds.length < 3) {
    return { ok: false, code: 'items_required', error: 'В каждом наборе нужно минимум 3 предмета' };
  }
  const price = Math.min(1_000_000, Math.max(0, Math.round(Number(input.price) || 0)));
  const rolls = Math.min(20_000, Math.max(1_000, Math.round(Number(input.rolls) || 4_000)));
  return {
    ok: true,
    preset: {
      id,
      name,
      leftName: clean(input.leftName).slice(0, 60) || 'Текущий набор',
      rightName: clean(input.rightName).slice(0, 60) || 'Шаблон',
      leftItemIds,
      rightItemIds,
      price,
      rolls,
      seed: clean(input.seed).slice(0, 40) || 'compare-saved',
      createdAt: at,
      updatedAt: at,
      createdBy: actor.slice(0, 60),
    },
  };
}
