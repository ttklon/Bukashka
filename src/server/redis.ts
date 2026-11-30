/**
 * Минимальный клиент Redis (RESP2) без внешних зависимостей.
 *
 * Зачем свой: приложению нужны только pub/sub для SSE и редкие команды
 * (`PING`, `INCR`, `EXPIRE`), а тащить в прод-зависимости большой клиент
 * ради этого не хочется. Протокол простой и стабильный, парсер покрыт тестами
 * на фейковом TCP-сервере.
 */
import { connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

export type RespValue = string | number | null | RespValue[];

export class RespError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RespError';
  }
}

/** Кодирует команду в RESP-массив строк. */
export function encodeCommand(args: (string | number)[]): Buffer {
  const parts: string[] = [`*${args.length}\r\n`];
  for (const arg of args) {
    const text = String(arg);
    parts.push(`$${Buffer.byteLength(text)}\r\n${text}\r\n`);
  }
  return Buffer.from(parts.join(''), 'utf8');
}

interface Parsed {
  value: RespValue | RespError;
  next: number;
}

function parseAt(buffer: Buffer, offset: number): Parsed | null {
  if (offset >= buffer.length) return null;
  const lineEnd = buffer.indexOf('\r\n', offset + 1);
  if (lineEnd < 0) return null;
  const type = String.fromCharCode(buffer[offset]);
  const line = buffer.toString('utf8', offset + 1, lineEnd);
  const after = lineEnd + 2;
  switch (type) {
    case '+':
      return { value: line, next: after };
    case '-':
      return { value: new RespError(line), next: after };
    case ':':
      return { value: Number(line), next: after };
    case '$': {
      const length = Number(line);
      if (length < 0) return { value: null, next: after };
      if (buffer.length < after + length + 2) return null;
      return { value: buffer.toString('utf8', after, after + length), next: after + length + 2 };
    }
    case '*': {
      const count = Number(line);
      if (count < 0) return { value: null, next: after };
      const items: RespValue[] = [];
      let position = after;
      for (let index = 0; index < count; index += 1) {
        const child = parseAt(buffer, position);
        if (!child) return null;
        if (child.value instanceof RespError) return { value: child.value, next: child.next };
        items.push(child.value);
        position = child.next;
      }
      return { value: items, next: position };
    }
    default:
      throw new Error(`RESP: неизвестный тип ответа «${type}»`);
  }
}

/** Разбирает один ответ из буфера; null — данных пока не хватает. */
export function decodeResp(buffer: Buffer): Parsed | null {
  return parseAt(buffer, 0);
}

/** Разбирает все полные ответы из буфера (для тестов и пуш-сообщений). */
export function decodeAll(buffer: Buffer): { values: (RespValue | RespError)[]; rest: Buffer } {
  const values: (RespValue | RespError)[] = [];
  let rest = buffer;
  for (;;) {
    const parsed = parseAt(rest, 0);
    if (!parsed) return { values, rest };
    values.push(parsed.value);
    rest = rest.subarray(parsed.next);
  }
}

type PushHandler = (value: RespValue) => void;

class RedisConnection {
  private buffer = Buffer.alloc(0);
  private pending: { resolve: (value: RespValue) => void; reject: (error: Error) => void }[] = [];
  private closed = false;
  private readonly socket: Socket;
  onPush: PushHandler | null = null;
  onError: ((error: Error) => void) | null = null;

  constructor(socket: Socket) {
    this.socket = socket;
    socket.setNoDelay(true);
    socket.on('data', (chunk: Buffer) => this.onData(chunk));
    socket.on('error', (error: Error) => {
      this.onError?.(error);
      this.failPending(error);
    });
    socket.on('close', () => {
      this.closed = true;
      this.failPending(new Error('Redis: соединение закрыто'));
    });
  }

  send(args: (string | number)[]): Promise<RespValue> {
    if (this.closed) return Promise.reject(new Error('Redis: соединение закрыто'));
    return new Promise<RespValue>((resolve, reject) => {
      this.pending.push({ resolve, reject });
      this.socket.write(encodeCommand(args));
    });
  }

  close(): void {
    this.closed = true;
    this.socket.end();
    this.socket.destroy();
  }

  private failPending(error: Error): void {
    const waiters = this.pending;
    this.pending = [];
    for (const waiter of waiters) waiter.reject(error);
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      let parsed: Parsed | null;
      try {
        parsed = parseAt(this.buffer, 0);
      } catch (error) {
        this.onError?.(error instanceof Error ? error : new Error(String(error)));
        this.buffer = Buffer.alloc(0);
        return;
      }
      if (!parsed) return;
      this.buffer = this.buffer.subarray(parsed.next);
      const waiter = this.pending.shift();
      if (!waiter) {
        // Пуш-сообщение подписки: ['message', channel, payload].
        if (!(parsed.value instanceof RespError)) this.onPush?.(parsed.value);
        continue;
      }
      if (parsed.value instanceof RespError) waiter.reject(parsed.value);
      else waiter.resolve(parsed.value);
    }
  }
}

export interface RedisClient {
  readonly kind: 'redis';
  command(...args: (string | number)[]): Promise<RespValue>;
  ping(): Promise<string>;
  publish(channel: string, payload: string): Promise<number>;
  /** Подписка идёт отдельным соединением; повторный вызов добавляет обработчик на тот же канал. */
  subscribe(channel: string, handler: (payload: string) => void): Promise<void>;
  close(): void;
}

export interface RedisUrl {
  host: string;
  port: number;
  username: string;
  password: string;
  db: number;
  tls: boolean;
}

/** Разбирает `redis://user:pass@host:6379/0` и `rediss://…`. */
export function parseRedisUrl(raw: string): RedisUrl {
  const url = new URL(raw);
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') {
    throw new Error('REDIS_URL должен начинаться с redis:// или rediss://');
  }
  const db = url.pathname.replace(/^\//, '');
  return {
    host: url.hostname || '127.0.0.1',
    port: Number(url.port || 6379),
    username: decodeURIComponent(url.username || ''),
    password: decodeURIComponent(url.password || ''),
    db: db ? Number(db) : 0,
    tls: url.protocol === 'rediss:',
  };
}

function openSocket(config: RedisUrl, timeoutMs: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = config.tls
      ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
      : netConnect({ host: config.host, port: config.port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Redis: не подключились за ${timeoutMs} мс`));
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

export interface ConnectRedisOptions {
  timeoutMs?: number;
  onError?: (error: Error) => void;
}

/** Подключение с AUTH/SELECT; возвращённый клиент держит два соединения под pub/sub. */
export async function connectRedis(rawUrl: string, options: ConnectRedisOptions = {}): Promise<RedisClient> {
  const config = parseRedisUrl(rawUrl);
  const timeoutMs = options.timeoutMs ?? 4000;

  const open = async (): Promise<RedisConnection> => {
    const socket = await openSocket(config, timeoutMs);
    const link = new RedisConnection(socket);
    link.onError = options.onError ?? null;
    if (config.password) {
      const args = config.username ? ['AUTH', config.username, config.password] : ['AUTH', config.password];
      await link.send(args);
    }
    if (config.db) await link.send(['SELECT', config.db]);
    return link;
  };

  let main: RedisConnection;
  try {
    main = await open();
  } catch (error) {
    options.onError?.(error instanceof Error ? error : new Error(String(error)));
    throw error;
  }

  let subscriber: RedisConnection | null = null;
  const handlers = new Map<string, Set<(payload: string) => void>>();
  let closed = false;

  const ensureSubscriber = async (): Promise<RedisConnection> => {
    if (subscriber) return subscriber;
    const link = await open();
    subscriber = link;
    link.onPush = (value) => {
      if (!Array.isArray(value) || value[0] !== 'message') return;
      const channel = String(value[1] ?? '');
      const payload = String(value[2] ?? '');
      for (const handler of handlers.get(channel) ?? []) handler(payload);
    };
    if (closed) link.close();
    return link;
  };

  return {
    kind: 'redis',
    command: (...args) => main.send(args),
    async ping() {
      const reply = await main.send(['PING']);
      return String(reply);
    },
    async publish(channel, payload) {
      const reply = await main.send(['PUBLISH', channel, payload]);
      return Number(reply) || 0;
    },
    async subscribe(channel, handler) {
      const link = await ensureSubscriber();
      const set = handlers.get(channel) ?? new Set();
      handlers.set(channel, set);
      const isNew = set.size === 0;
      set.add(handler);
      if (isNew) await link.send(['SUBSCRIBE', channel]);
    },
    close() {
      closed = true;
      handlers.clear();
      main.close();
      subscriber?.close();
    },
  };
}
