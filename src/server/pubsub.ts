/**
 * Шина событий для SSE.
 *
 * Без `REDIS_URL` работает в памяти процесса (как раньше): один инстанс,
 * события видят только его клиенты. С Redis — публикуем в канал, а каждый
 * инстанс пересылает полученное своим клиентам, поэтому лента и баттлы
 * одинаковы на всех репликах.
 */
import { connectRedis, type RedisClient } from './redis.ts';

export interface PubSub {
  readonly kind: 'memory' | 'redis';
  /** Есть ли живое соединение с Redis (в памяти — всегда true). */
  healthy(): boolean;
  /** Публикует строку; ошибки Redis не должны ломать локальную ленту. */
  publish(payload: string): Promise<void>;
  /** Подписка локального инстанса; возвращает функцию отписки. */
  onMessage(handler: (payload: string) => void): () => void;
  close(): Promise<void>;
}

export function createMemoryPubSub(): PubSub {
  const handlers = new Set<(payload: string) => void>();
  return {
    kind: 'memory',
    healthy: () => true,
    async publish(payload) {
      for (const handler of handlers) {
        try {
          handler(payload);
        } catch {
          // один сломанный клиент не должен ронять остальных
        }
      }
    },
    onMessage(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    async close() {
      handlers.clear();
    },
  };
}

export interface PubSubOptions {
  url?: string;
  channel: string;
  onError?: (error: Error) => void;
  /** Пауза перед переподключением к Redis, мс. */
  retryMs?: number;
  /** Как часто проверять соединение, мс. */
  pingMs?: number;
  /** Таймаут подключения к Redis, мс. */
  connectTimeoutMs?: number;
}

/**
 * Главная точка входа: `REDIS_URL` задан — пробуем Redis, при любой ошибке
 * подключения откатываемся в память и пишем предупреждение, а не падаем.
 * Потерянное соединение переподключается в фоне и заново подписывается.
 */
export async function createPubSub(options: PubSubOptions): Promise<PubSub> {
  const url = options.url?.trim();
  if (!url) return createMemoryPubSub();

  const handlers = new Set<(payload: string) => void>();
  const forward = (payload: string) => {
    for (const handler of handlers) {
      try {
        handler(payload);
      } catch {
        // см. память
      }
    }
  };
  const fail = (error: Error) => options.onError?.(error);
  const retryMs = options.retryMs ?? 2000;

  let client: RedisClient | null = null;
  let closed = false;
  let reconnecting = false;
  let connected = false;

  const connectAndSubscribe = async (): Promise<boolean> => {
    const fresh = await connectRedis(url, { onError: fail, timeoutMs: options.connectTimeoutMs ?? 4000 });
    try {
      await fresh.subscribe(options.channel, forward);
    } catch (error) {
      fresh.close();
      throw error;
    }
    client = fresh;
    connected = true;
    return true;
  };

  try {
    await connectAndSubscribe();
  } catch (error) {
    fail(error instanceof Error ? error : new Error(String(error)));
    return createMemoryPubSub();
  }

  const reconnect = async () => {
    if (reconnecting || closed) return;
    reconnecting = true;
    connected = false;
    client?.close();
    client = null;
    while (!closed) {
      await new Promise((resolve) => setTimeout(resolve, retryMs));
      if (closed) break;
      try {
        await connectAndSubscribe();
        reconnecting = false;
        return;
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    }
    reconnecting = false;
  };

  const keepAlive = setInterval(() => {
    if (closed || reconnecting || !client) return;
    client.ping().catch((error: unknown) => {
      fail(error instanceof Error ? error : new Error(String(error)));
      void reconnect();
    });
  }, options.pingMs ?? 15_000);
  keepAlive.unref?.();

  return {
    kind: 'redis',
    healthy: () => connected && !closed,
    async publish(payload) {
      if (client) {
        try {
          await client.publish(options.channel, payload);
          return;
        } catch (error) {
          connected = false;
          fail(error instanceof Error ? error : new Error(String(error)));
          void reconnect();
        }
      }
      // Redis недоступен — хотя бы локальные клиенты увидят событие.
      forward(payload);
    },
    onMessage(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    async close() {
      closed = true;
      clearInterval(keepAlive);
      handlers.clear();
      client?.close();
      client = null;
    },
  };
}
