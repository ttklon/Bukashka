import type { InventoryItem, WithdrawalRequest } from './types.ts';

/**
 * Набор на вывод. Старые заявки хранят один `item`; новые — `items`, где
 * самый ценный предмет продублирован в `item` для админки и CSV.
 */
export function withdrawalItems(
  request: Pick<WithdrawalRequest, 'item' | 'items'>,
): InventoryItem[] {
  const list = Array.isArray(request.items) ? request.items.filter(Boolean) : [];
  return list.length > 0 ? list : request.item ? [request.item] : [];
}

export function withdrawalValue(request: Pick<WithdrawalRequest, 'item' | 'items'>): number {
  return withdrawalItems(request).reduce((sum, entry) => sum + Math.max(0, entry.item.price), 0);
}

export function withdrawalItemCount(request: Pick<WithdrawalRequest, 'item' | 'items'>): number {
  return withdrawalItems(request).length;
}

/** Человеческая подпись для истории, уведомлений и админки. */
export function withdrawalTitle(request: Pick<WithdrawalRequest, 'item' | 'items'>): string {
  const items = withdrawalItems(request);
  if (items.length <= 1) return items[0]?.item.name ?? 'Предмет';
  return `${items.length} предмета · ${items[0]!.item.name} и ещё ${items.length - 1}`;
}

export interface BundleSummary {
  count: number;
  value: number;
  /** Сколько капель не хватает до минимума; 0 — набор проходит. */
  gap: number;
  enough: boolean;
  /** Оценка продажи на баланс — альтернатива, если набор не дотягивает. */
  saleValue: number;
}

export function summarizeBundle(
  items: { item: { price: number } }[],
  minValue: number,
  sellbackRate: number,
): BundleSummary {
  const value = items.reduce((sum, entry) => sum + Math.max(0, entry.item.price), 0);
  const safeMin = Math.max(0, minValue);
  return {
    count: items.length,
    value,
    gap: Math.max(0, safeMin - value),
    enough: items.length > 0 && value >= safeMin,
    saleValue: items.reduce(
      (sum, entry) => sum + Math.max(0, Math.floor(entry.item.price * sellbackRate)),
      0,
    ),
  };
}
