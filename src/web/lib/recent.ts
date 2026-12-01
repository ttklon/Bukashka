import type { Rarity } from '../../shared/types.ts';

/** Недавние открытия хранятся только в браузере: без профиля, сервера и чужих глаз. */
export interface RecentDrop {
  uid: string;
  name: string;
  image: string;
  price: number;
  rarity: Rarity;
  at: string;
}

const PREFIX = 'bubs:recent:';
const LIMIT = 6;

export function recentStorageKey(caseId: string): string {
  return `${PREFIX}${caseId}`;
}

export function parseRecent(raw: string | null): RecentDrop[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is RecentDrop =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof (entry as RecentDrop).uid === 'string' &&
          typeof (entry as RecentDrop).name === 'string' &&
          typeof (entry as RecentDrop).image === 'string' &&
          Number.isFinite((entry as RecentDrop).price) &&
          typeof (entry as RecentDrop).rarity === 'string' &&
          typeof (entry as RecentDrop).at === 'string',
      )
      .slice(0, LIMIT);
  } catch {
    return [];
  }
}

export function addRecent(list: RecentDrop[], drop: RecentDrop, limit = LIMIT): RecentDrop[] {
  return [drop, ...list.filter((entry) => entry.uid !== drop.uid)].slice(0, limit);
}

export function readRecent(caseId: string): RecentDrop[] {
  try {
    return parseRecent(localStorage.getItem(recentStorageKey(caseId)));
  } catch {
    return [];
  }
}

export function writeRecent(caseId: string, list: RecentDrop[]): RecentDrop[] {
  const trimmed = list.slice(0, LIMIT);
  try {
    localStorage.setItem(recentStorageKey(caseId), JSON.stringify(trimmed));
  } catch {
    /* приватный режим или переполненное хранилище — просто не запоминаем */
  }
  return trimmed;
}
