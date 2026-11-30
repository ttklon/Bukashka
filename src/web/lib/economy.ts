import { useEffect, useState } from 'react';
import { DEFAULT_ECONOMY, publicEconomy } from '../../shared/economy-config.ts';

/**
 * Публичная экономика для интерфейса: доля продажи, вилка раскладки, комиссия.
 * Владелец меняет их в админке — страницы не должны показывать старые «90%» и
 * «60–120%». Данные кэшируются на сессию: один запрос на всё приложение.
 */
export type PublicEconomy = ReturnType<typeof publicEconomy>;

const FALLBACK: PublicEconomy = publicEconomy(DEFAULT_ECONOMY);
let cached: PublicEconomy | null = null;
let pending: Promise<PublicEconomy> | null = null;

export function fetchEconomy(): Promise<PublicEconomy> {
  if (cached) return Promise.resolve(cached);
  if (!pending) {
    pending = fetch('/api/stats', { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { economy?: Partial<PublicEconomy> } | null) => {
        cached = { ...FALLBACK, ...(data?.economy ?? {}) };
        return cached;
      })
      .catch(() => FALLBACK)
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

export function useEconomy(): PublicEconomy {
  const [economy, setEconomy] = useState<PublicEconomy>(cached ?? FALLBACK);
  useEffect(() => {
    let alive = true;
    void fetchEconomy().then((value) => {
      if (alive) setEconomy(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return economy;
}

/** Сброс кэша после изменения настроек в админке (в той же вкладке). */
export function resetEconomyCache(value?: PublicEconomy) {
  cached = value ?? null;
}
