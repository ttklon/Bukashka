import { useEffect, useState } from 'react';
import type { DropEvent } from '../../shared/types.ts';
import { api } from './api.ts';

/** Одна SSE-подписка на всё приложение: и рейл, и мобильная лента читают её. */

let drops: DropEvent[] = [];
let source: EventSource | null = null;
let started = false;
const listeners = new Set<(list: DropEvent[]) => void>();

function emit() {
  for (const listener of listeners) listener(drops);
}

function start() {
  if (started) return;
  started = true;

  void api
    .get<{ drops: DropEvent[] }>('/api/feed')
    .then((data) => {
      if (drops.length === 0) {
        drops = data.drops;
        emit();
      }
    })
    .catch(() => undefined);

  source = new EventSource('/api/feed/stream');
  source.onmessage = (event) => {
    let payload: { type: string; drop?: DropEvent; drops?: DropEvent[] };
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload.type === 'snapshot' && payload.drops) {
      drops = payload.drops;
      emit();
    }
    if (payload.type === 'drop' && payload.drop) {
      drops = [payload.drop, ...drops].slice(0, 24);
      emit();
    }
  };
  source.onerror = () => {
    /* EventSource сам переподключится */
  };
}

export function useFeed(limit = 20): DropEvent[] {
  const [list, setList] = useState<DropEvent[]>(drops.slice(0, limit));

  useEffect(() => {
    start();
    const listener = (next: DropEvent[]) => setList(next.slice(0, limit));
    listeners.add(listener);
    listener(drops);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && source) {
        source.close();
        source = null;
        started = false;
      }
    };
  }, [limit]);

  return list;
}
