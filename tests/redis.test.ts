import assert from 'node:assert/strict';
import { createServer, type Server, type Socket } from 'node:net';
import test from 'node:test';
import { connectRedis, decodeAll, decodeResp, encodeCommand, parseRedisUrl, RespError } from '../src/server/redis.ts';
import { createMemoryPubSub, createPubSub } from '../src/server/pubsub.ts';

function resp(value: string | number | null | (string | number | null)[]): string {
  if (value === null) return '$-1\r\n';
  if (Array.isArray(value)) return `*${value.length}\r\n${value.map((entry) => resp(entry)).join('')}`;
  if (typeof value === 'number') return `:${value}\r\n`;
  return `$${Buffer.byteLength(value)}\r\n${value}\r\n`;
}

interface FakeRedis {
  server: Server;
  port: number;
  commands: string[][];
  close: () => Promise<void>;
}

/** Крошечный Redis: строки, INCR, EXPIRE, AUTH/SELECT, PUBLISH/SUBSCRIBE. */
async function fakeRedis(): Promise<FakeRedis> {
  const values = new Map<string, string>();
  const subscribers = new Map<Socket, Set<string>>();
  const commands: string[][] = [];

  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const { values: replies, rest } = decodeAll(buffer);
        if (replies.length === 0) break;
        buffer = rest;
        const parsed = replies[0];
        if (!Array.isArray(parsed)) continue;
        const args = parsed.map(String);
        commands.push(args);
        const [name, ...rest2] = args;
        const command = name.toUpperCase();
        if (command === 'PING') socket.write('+PONG\r\n');
        else if (command === 'AUTH' || command === 'SELECT' || command === 'SET') {
          if (command === 'SET') values.set(rest2[0], rest2[1]);
          socket.write('+OK\r\n');
        } else if (command === 'GET') {
          const value = values.get(rest2[0]);
          socket.write(value === undefined ? '$-1\r\n' : resp(value));
        } else if (command === 'INCR') {
          const next = Number(values.get(rest2[0]) ?? 0) + 1;
          values.set(rest2[0], String(next));
          socket.write(resp(next));
        } else if (command === 'EXPIRE') socket.write(':1\r\n');
        else if (command === 'PUBLISH') {
          const [, channel, payload] = args;
          let delivered = 0;
          for (const [peer, channels] of subscribers) {
            if (!channels.has(channel)) continue;
            delivered += 1;
            peer.write(resp(['message', channel, payload]));
          }
          socket.write(resp(delivered));
        } else if (command === 'SUBSCRIBE') {
          const channels = subscribers.get(socket) ?? new Set<string>();
          subscribers.set(socket, channels);
          rest2.forEach((channel, index) => {
            channels.add(channel);
            socket.write(resp(['subscribe', channel, index + 1]));
          });
        } else socket.write(`-ERR unknown command '${name}'\r\n`);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    server,
    port: address.port,
    commands,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of subscribers.keys()) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

function waitFor(handler: () => boolean, timeoutMs = 1500): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (handler()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error('не дождались условия'));
      }
    }, 10);
  });
}

test('RESP: кодирование команды и разбор всех типов', () => {
  assert.equal(encodeCommand(['GET', 'ключ']).toString(), '*2\r\n$3\r\nGET\r\n$8\r\nключ\r\n');
  assert.deepEqual(decodeResp(Buffer.from('+OK\r\n')), { value: 'OK', next: 5 });
  assert.deepEqual(decodeResp(Buffer.from(':42\r\n')), { value: 42, next: 5 });
  assert.deepEqual(decodeResp(Buffer.from('$3\r\nabc\r\n')), { value: 'abc', next: 9 });
  assert.deepEqual(decodeResp(Buffer.from('$-1\r\n')), { value: null, next: 5 });
  assert.deepEqual(decodeResp(Buffer.from('*-1\r\n')), { value: null, next: 5 });

  const array = decodeResp(Buffer.from('*2\r\n$3\r\nfoo\r\n:1\r\n'));
  assert.deepEqual(array?.value, ['foo', 1]);

  const partial = decodeResp(Buffer.from('$5\r\nhel'));
  assert.equal(partial, null);

  const error = decodeResp(Buffer.from('-ERR плохо\r\n'));
  assert.ok(error?.value instanceof RespError);
  assert.equal((error?.value as RespError).message, 'ERR плохо');

  const two = decodeAll(Buffer.from('+A\r\n:1\r\n'));
  assert.deepEqual(two.values, ['A', 1]);
  assert.equal(two.rest.length, 0);
});

test('REDIS_URL: логин, пароль, база и TLS', () => {
  assert.deepEqual(parseRedisUrl('redis://:secret@redis:6380/2'), {
    host: 'redis',
    port: 6380,
    username: '',
    password: 'secret',
    db: 2,
    tls: false,
  });
  assert.equal(parseRedisUrl('rediss://user:pass@example.com').tls, true);
  assert.equal(parseRedisUrl('redis://localhost').port, 6379);
  assert.throws(() => parseRedisUrl('http://localhost'), /redis:\/\//);
});

test('клиент: AUTH, SELECT, PING, SET/GET, INCR', async () => {
  const fake = await fakeRedis();
  try {
    const client = await connectRedis(`redis://:secret@127.0.0.1:${fake.port}/3`);
    assert.equal(await client.ping(), 'PONG');
    await client.command('SET', 'k', 'v');
    assert.equal(await client.command('GET', 'k'), 'v');
    assert.equal(await client.command('INCR', 'n'), 1);
    assert.equal(await client.command('INCR', 'n'), 2);
    assert.equal(await client.command('EXPIRE', 'n', 60), 1);
    assert.deepEqual(fake.commands[0], ['AUTH', 'secret']);
    assert.deepEqual(fake.commands[1], ['SELECT', '3']);
    client.close();
  } finally {
    await fake.close();
  }
});

test('pub/sub через Redis: два инстанса видят одно событие', async () => {
  const fake = await fakeRedis();
  const url = `redis://127.0.0.1:${fake.port}`;
  const first = await createPubSub({ url, channel: 'bubs:feed' });
  const second = await createPubSub({ url, channel: 'bubs:feed' });
  try {
    assert.equal(first.kind, 'redis');
    assert.equal(second.kind, 'redis');
    const seenFirst: string[] = [];
    const seenSecond: string[] = [];
    first.onMessage((payload) => seenFirst.push(payload));
    second.onMessage((payload) => seenSecond.push(payload));
    // Даём обоим соединениям подписаться (SUBSCRIBE идёт отдельным сокетом).
    await waitFor(() => fake.commands.filter(([name]) => name === 'SUBSCRIBE').length >= 2);

    await first.publish('привет');
    await waitFor(() => seenSecond.length > 0);
    assert.deepEqual(seenSecond, ['привет']);
    // Своё сообщение Redis тоже доставляет — значит обработчик у первого инстанса сработает.
    await waitFor(() => seenFirst.length > 0);
    assert.deepEqual(seenFirst, ['привет']);
  } finally {
    await first.close();
    await second.close();
    await fake.close();
  }
});

test('без REDIS_URL — память: изоляция инстансов и доставка подписчику', async () => {
  const hub = createMemoryPubSub();
  const other = createMemoryPubSub();
  const seen: string[] = [];
  const otherSeen: string[] = [];
  const off = hub.onMessage((payload) => seen.push(payload));
  other.onMessage((payload) => otherSeen.push(payload));
  await hub.publish('a');
  assert.deepEqual(seen, ['a']);
  assert.deepEqual(otherSeen, []);
  off();
  await hub.publish('b');
  assert.deepEqual(seen, ['a']);
});

test('Redis недоступен — тихий откат в память без падения', async () => {
  const errors: Error[] = [];
  const hub = await createPubSub({
    url: 'redis://127.0.0.1:1',
    channel: 'bubs:feed',
    connectTimeoutMs: 300,
    onError: (error) => errors.push(error),
  });
  assert.equal(hub.kind, 'memory');
  assert.ok(errors.length >= 1);
  await hub.close();
});
