/**
 * Steam: публичный инвентарь CS2 и нормализация предметов.
 * Трейд-бот пока не подключён — обмены подтверждаются в админке (см. docs/PLAN.md).
 */

import type { SteamAsset } from '../shared/types.ts';

const COMMUNITY_BASE = (process.env.STEAM_COMMUNITY_BASE ?? 'https://steamcommunity.com').replace(/\/+$/, '');
const APP_ID = process.env.STEAM_APP_ID ?? '730';
const CONTEXT_ID = process.env.STEAM_CONTEXT_ID ?? '2';
const ICON_BASE = 'https://community.akamai.steamstatic.com/economy/image';

type RawDescription = {
  classid: string;
  instanceid: string;
  icon_url: string;
  market_hash_name?: string;
  name?: string;
  tradable?: number;
  marketable?: number;
};

interface RawInventory {
  success?: boolean;
  assets?: { appid: number | string; contextid: string; assetid: string; amount: string; classid: string; instanceid: string }[];
  descriptions?: RawDescription[];
  Error?: string;
}

export type SteamInventoryResult =
  | { ok: true; assets: SteamAsset[] }
  | { ok: false; code: 'private' | 'unavailable' | 'rate_limited' | 'bad_steam_id' };

export async function fetchSteamInventory(steamId: string): Promise<SteamInventoryResult> {
  if (!/^\d{17}$/.test(steamId)) return { ok: false, code: 'bad_steam_id' };
  const url = `${COMMUNITY_BASE}/inventory/${steamId}/${APP_ID}/${CONTEXT_ID}?l=english&count=5000`;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 429) return { ok: false, code: 'rate_limited' };
    if (response.status === 403) return { ok: false, code: 'private' };
    if (!response.ok) return { ok: false, code: 'unavailable' };

    const data = (await response.json()) as RawInventory;
    if (!data || !Array.isArray(data.assets) || !Array.isArray(data.descriptions)) {
      return { ok: false, code: 'unavailable' };
    }

    const byClass = new Map<string, RawDescription>();
    for (const description of data.descriptions) {
      byClass.set(`${description.classid}_${description.instanceid}`, description);
    }

    const assets: SteamAsset[] = [];
    for (const asset of data.assets) {
      const description = byClass.get(`${asset.classid}_${asset.instanceid}`);
      if (!description?.market_hash_name) continue;
      const icon = description.icon_url ? `${ICON_BASE}/${description.icon_url}/330x192` : '';
      assets.push({
        assetId: asset.assetid,
        name: description.name ?? description.market_hash_name,
        marketHashName: description.market_hash_name,
        image: icon,
        tradable: Boolean(description.tradable),
        marketable: Boolean(description.marketable),
      });
    }
    return { ok: true, assets };
  } catch (error) {
    console.error('[steam] inventory error', error);
    return { ok: false, code: 'unavailable' };
  }
}
