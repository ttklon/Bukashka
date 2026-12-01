import type { DropEvent } from './types.ts';

/**
 * Настройки OBS-оверлея из query-строки. Намеренно минимум: цена, количество,
 * подпись, формат кадра и звук. Всё остальное — оформление страницы, а не пульт.
 */
export type OverlayLayout = 'wide' | 'vertical';

export interface OverlayOptions {
  min: number;
  limit: number;
  label: string;
  title: boolean;
  layout: OverlayLayout;
  /** Звук нового дропа выключен по умолчанию: OBS-сцена не должна пугать зрителя. */
  sound: boolean;
}

export const OVERLAY_FORMATS: Record<OverlayLayout, { width: number; height: number; label: string; hint: string }> = {
  wide: { width: 1920, height: 1080, label: '16:9', hint: 'нижняя плашка для игры' },
  vertical: { width: 1080, height: 1920, label: '9:16', hint: 'Shorts, Reels, вертикальный экран' },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function cleanLabel(value: unknown, fallback: string) {
  const raw = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return raw ? raw.slice(0, 28) : fallback;
}

export function parseOverlayOptions(search: string): OverlayOptions {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const min = Math.round(Number(params.get('min') ?? 0) || 0);
  const limit = Math.round(Number(params.get('limit') ?? 3) || 3);
  const layoutRaw = String(params.get('layout') ?? params.get('format') ?? '').toLowerCase();
  const vertical = ['vertical', '9:16', '9x16', 'shorts', 'reels'].includes(layoutRaw);
  const soundRaw = String(params.get('sound') ?? '').toLowerCase();
  return {
    min: clamp(min, 0, 1_000_000),
    limit: clamp(limit, 1, 6),
    label: cleanLabel(params.get('label'), 'BUBS DROP'),
    title: params.get('title') !== '0',
    layout: vertical ? 'vertical' : 'wide',
    sound: ['1', 'true', 'on'].includes(soundRaw),
  };
}

/** Лента уже отсортирована от новых к старым; фильтр не меняет порядок. */
export function overlayDrops(drops: DropEvent[], options: Pick<OverlayOptions, 'min' | 'limit'>): DropEvent[] {
  const min = clamp(Math.round(Number(options.min) || 0), 0, 1_000_000);
  const limit = clamp(Math.round(Number(options.limit) || 3), 1, 6);
  return drops.filter((drop) => Math.max(0, Number(drop.item?.price) || 0) >= min).slice(0, limit);
}
