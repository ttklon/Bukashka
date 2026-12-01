import type { Item } from './types.ts';
import type { VipView } from './vip.ts';

/**
 * Публичная витрина профиля. Опт-ин по умолчанию выключен; в ответе нет ни
 * баланса, ни депозитов, ни KYC, ни истории операций, ни IP. Только то, что
 * игрок сам решил показать: имя, аватар, уровень, статистика и лучшие дропы.
 */
export interface PublicDrop {
  uid: string;
  caseName: string;
  obtainedAt: string;
  item: Item;
}

export interface PublicProfileView {
  id: string;
  name: string;
  avatar: string;
  createdAt: string | null;
  level: number;
  vip: VipView | null;
  stats: {
    opened: number;
    won: number;
    best: number;
    upgrades: number;
    contracts: number;
    inventoryCount: number;
    inventoryValue: number;
  };
  achievements: {
    unlocked: number;
    total: number;
    next: { title: string; description: string; progress: number } | null;
  };
  drops: PublicDrop[];
}

export const publicProfilePath = (id: string) => `/u/${encodeURIComponent(id)}`;
