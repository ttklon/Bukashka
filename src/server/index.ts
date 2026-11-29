import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CaseDetails, DropEvent, OpenResult, User } from '../shared/types.ts';
import { caseCount, drawItem, getCase, itemCount, listCases, randomItemOf, rawCase } from '../shared/catalog.ts';
import { hexToUnit, provableRoll } from '../shared/rng.ts';
import {
  createSession,
  createUser,
  dropSession,
  feedSnapshot,
  pushFeed,
  rotateSeed,
  secretOf,
  sellItem,
  updateUser,
  userBySession,
} from './store.ts';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';
const DIST = fileURLToPath(new URL('../../dist', import.meta.url));
const SESSION_COOKIE = 'bubs_sid';
const DEV = process.env.NODE_ENV !== 'production';

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  trustProxy: true,
  bodyLimit: 64 * 1024,
});

await app.register(fastifyCookie);
if (existsSync(DIST)) {
  await app.register(fastifyStatic, {
    root: DIST,
    prefix: '/',
    maxAge: '30d',
    index: false,
  });
}

/* ─────────────────────────── безопасность ─────────────────────────── */

app.addHook('onSend', async (req, reply, payload) => {
  // хешированные бандлы кешируем навсегда, html — никогда
  if (req.url.startsWith('/assets/')) {
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (typeof payload === 'string' || (reply.getHeader('content-type') as string | undefined)?.includes('text/html')) {
    reply.header('Cache-Control', 'no-cache');
  }
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  reply.header(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: https://community.akamai.steamstatic.com https://community.cloudflare.steamstatic.com https://avatars.steamstatic.com",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "font-src 'self'",
      "connect-src 'self'",
      "base-uri 'self'",
      "form-action 'self' https://steamcommunity.com",
    ].join('; '),
  );
});

app.setErrorHandler((error: Error & { statusCode?: number }, _req, reply) => {
  const status = error.statusCode ?? 500;
  if (status >= 500) app.log.error(error);
  reply.status(status).send({ error: status >= 500 ? 'Внутренняя ошибка' : error.message, code: 'error' });
});

app.get('/api/health', async () => ({ ok: true, uptime: Math.round(process.uptime()), cases: caseCount() }));

/* ─────────────────────────── сессии ─────────────────────────── */

function currentUser(req: { cookies: Record<string, string | undefined> }): User | null {
  return userBySession(req.cookies[SESSION_COOKIE]);
}

function requireUser(
  req: { cookies: Record<string, string | undefined> },
  reply: { status: (code: number) => { send: (body: unknown) => unknown } },
): User | null {
  const user = currentUser(req);
  if (!user) reply.status(401).send({ error: 'Нужен вход через Steam', code: 'unauthorized' });
  return user;
}

function publicUser(user: User): Omit<User, 'serverSeedHash'> & { serverSeedHash: string } {
  return { ...user, avatar: user.avatar };
}

app.post('/api/auth/demo', async (req, reply) => {
  if (process.env.AUTH_DEMO === 'off') {
    return reply.status(403).send({ error: 'Демо-вход отключён', code: 'demo_off' });
  }
  const body = (req.body ?? {}) as { name?: string };
  const user = createUser({ name: typeof body.name === 'string' ? body.name : undefined });
  const token = createSession(user.id);
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    maxAge: 60 * 60 * 24 * 30,
  });
  return { user: publicUser(user) };
});

app.post('/api/auth/logout', async (req, reply) => {
  dropSession(req.cookies[SESSION_COOKIE]);
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  return { ok: true };
});

/**
 * Реальный Steam OpenID 2.0. Работает на VPS с публичным доменом:
 * STEAM_REALM=https://bubsdrop.fan обязателен, иначе Steam не подтвердит return_to.
 */
app.get('/auth/steam', async (req, reply) => {
  const realm = process.env.STEAM_REALM;
  if (!realm) {
    return reply
      .status(501)
      .type('text/html; charset=utf-8')
      .send(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>Steam-вход ещё не настроен</title>
<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#0c0711;color:#f7eefb;font:16px/1.6 system-ui;padding:24px">
<div style="max-width:520px">
  <h1 style="font-size:22px;margin:0 0 8px">Steam-вход ещё не настроен</h1>
  <p style="color:#9a86aa;margin:0 0 16px">Задайте на сервере <code>STEAM_REALM=https://bubsdrop.fan</code> и укажите
  <code>https://bubsdrop.fan/auth/steam/callback</code> в настройках OpenID. До этого работает демо-профиль.</p>
  <a href="/" style="display:inline-block;background:#ff2e93;color:#21020f;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:6px">Вернуться на сайт</a>
</div></body></html>`);
  }
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${realm}/auth/steam/callback`,
    'openid.realm': realm,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  return reply.redirect(`https://steamcommunity.com/openid/login?${params}`);
});

app.get('/auth/steam/callback', async (req, reply) => {
  const query = req.query as Record<string, string>;
  const claimed = query['openid.claimed_id'] ?? '';
  const match = claimed.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
  if (!match) return reply.status(400).send({ error: 'Steam вернул некорректный ответ', code: 'bad_openid' });

  const verify = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith('openid.')) verify.set(key, value);
  }
  verify.set('openid.mode', 'check_authentication');

  try {
    const response = await fetch('https://steamcommunity.com/openid/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: verify,
    });
    const text = await response.text();
    if (!/is_valid\s*:\s*true/i.test(text)) {
      return reply.status(401).send({ error: 'Steam не подтвердил вход', code: 'invalid_openid' });
    }
  } catch (error) {
    app.log.error(error);
    return reply.status(502).send({ error: 'Steam недоступен, попробуйте позже', code: 'steam_unreachable' });
  }

  const user = createUser({ steamId: match[1], name: `Steam ${match[1].slice(-4)}` });
  const token = createSession(user.id);
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    maxAge: 60 * 60 * 24 * 30,
  });
  return reply.redirect('/');
});

/* ─────────────────────────── каталог ─────────────────────────── */

app.get('/api/cases', async (req) => {
  const { q, sort } = req.query as { q?: string; sort?: string };
  let cases = listCases();
  if (q) {
    const needle = q.toLowerCase();
    cases = cases.filter((c) => c.name.toLowerCase().includes(needle));
  }
  if (sort === 'cheap') cases = cases.sort((a, b) => a.price - b.price);
  if (sort === 'rich') cases = cases.sort((a, b) => b.topItem.price - a.topItem.price);
  if (sort === 'new') cases = cases.sort((a, b) => b.released.localeCompare(a.released));
  return { cases };
});

app.get('/api/cases/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  const found: CaseDetails | null = getCase(id);
  if (!found) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  return found;
});

app.get('/api/stats', async () => ({
  cases: caseCount(),
  items: itemCount(),
  drops: feedSnapshot(40).length,
  uptime: Math.round(process.uptime()),
}));

/* ─────────────────────────── пользователь ─────────────────────────── */

app.get('/api/me', async (req, reply) => {
  const user = currentUser(req);
  if (!user) return reply.status(401).send({ error: 'Гость', code: 'unauthorized' });
  return { user: publicUser(user) };
});

app.post('/api/me/name', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { name } = (req.body ?? {}) as { name?: string };
  const clean = (name ?? '').trim().slice(0, 24);
  if (clean.length < 2) return reply.status(400).send({ error: 'Минимум 2 символа', code: 'bad_name' });
  user.name = clean;
  updateUser(user);
  return { user: publicUser(user) };
});

app.post('/api/wallet/demo-topup', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  if (process.env.DEMO_TOPUP === 'off') {
    return reply.status(403).send({ error: 'Демо-пополнение отключено', code: 'demo_off' });
  }
  const { amount } = (req.body ?? {}) as { amount?: number };
  const value = Math.min(50_000, Math.max(100, Math.round(Number(amount) || 1000)));
  user.balance += value;
  updateUser(user);
  return { balance: user.balance };
});

/* ─────────────────────────── открытие кейса ─────────────────────────── */

const rate = new Map<string, number[]>();
const idempotent = new Map<string, { at: number; payload: unknown }>();

function limited(userId: string, limit = 8, windowMs = 3000): boolean {
  const now = Date.now();
  const stamps = (rate.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (stamps.length >= limit) return true;
  stamps.push(now);
  rate.set(userId, stamps);
  return false;
}

function reelFor(caseId: string, winnerIndex: number, prize: ReturnType<typeof drawItem>) {
  const record = rawCase(caseId)!;
  const reel = Array.from({ length: 62 }, () => randomItemOf(record));
  reel[winnerIndex] = prize;
  return reel;
}

app.post('/api/cases/:id/open', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { id } = req.params as { id: string };
  const record = rawCase(id);
  if (!record) return reply.status(404).send({ error: 'Кейс не найден', code: 'not_found' });
  if (limited(user.id)) return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  if (idempotencyKey) {
    const cached = idempotent.get(idempotencyKey);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.payload;
  }

  if (user.balance < record.price) {
    return reply.status(402).send({ error: 'Недостаточно средств на балансе', code: 'insufficient_funds' });
  }

  user.balance -= record.price;
  user.stats.spent += record.price;
  user.nonce += 1;

  const serverSeed = secretOf(user.id);
  const roll = provableRoll(serverSeed, user.clientSeed, user.nonce, record.id);
  const prize = drawItem(record, roll, hexToUnit(roll, 2));
  const winIndex = 55;

  const inventoryItem = {
    uid: randomUUID(),
    item: prize,
    caseId: record.id,
    caseName: record.name,
    obtainedAt: new Date().toISOString(),
  };
  user.inventory.unshift(inventoryItem);
  user.stats.opened += 1;
  user.stats.won += prize.price;
  user.stats.best = Math.max(user.stats.best, prize.price);
  updateUser(user);

  const drop: DropEvent = {
    id: inventoryItem.uid,
    userName: user.name,
    avatar: user.avatar,
    item: prize,
    caseName: record.name,
    at: inventoryItem.obtainedAt,
    demo: false,
  };
  pushFeed(drop);
  broadcast({ type: 'drop', drop });

  const payload: OpenResult = {
    item: inventoryItem,
    reel: reelFor(record.id, winIndex, prize),
    winIndex,
    balance: user.balance,
    nonce: user.nonce,
    clientSeed: user.clientSeed,
    serverSeedHash: user.serverSeedHash,
    roll,
  };

  if (idempotencyKey) idempotent.set(idempotencyKey, { at: Date.now(), payload });
  return payload;
});

app.post('/api/inventory/:uid/sell', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { uid } = req.params as { uid: string };
  const sold = sellItem(user, uid);
  if (!sold) return reply.status(404).send({ error: 'Предмет не найден', code: 'not_found' });
  return { balance: user.balance, sold };
});

app.post('/api/inventory/:uid/withdraw', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  return reply.status(501).send({
    error: 'Вывод в Steam подключим на этапе 3: нужен трейд-бот и проверка trade-lock.',
    code: 'not_implemented',
  });
});

/* ─────────────────────────── честность ─────────────────────────── */

app.get('/api/fair', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  return { serverSeedHash: user.serverSeedHash, clientSeed: user.clientSeed, nonce: user.nonce };
});

app.post('/api/fair/client-seed', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { clientSeed } = (req.body ?? {}) as { clientSeed?: string };
  const clean = (clientSeed ?? '').trim();
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(clean)) {
    return reply.status(400).send({ error: '4–32 символа: латиница, цифры, _ и -', code: 'bad_seed' });
  }
  user.clientSeed = clean;
  user.nonce = 0;
  updateUser(user);
  return { clientSeed: user.clientSeed, nonce: user.nonce };
});

app.post('/api/fair/rotate', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const result = rotateSeed(user);
  return { ...result, clientSeed: user.clientSeed, nonce: user.nonce };
});

/* ─────────────────────────── лента дропов ─────────────────────────── */

const clients = new Set<{ write: (chunk: string) => void }>();

function broadcast(event: unknown) {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

app.get('/api/feed', async () => ({ drops: feedSnapshot(20) }));

app.get('/api/feed/stream', async (req, reply) => {
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const client = { write: (chunk: string) => reply.raw.write(chunk) };
  clients.add(client);
  client.write(`data: ${JSON.stringify({ type: 'snapshot', drops: feedSnapshot(20) })}\n\n`);
  const heartbeat = setInterval(() => client.write(': ping\n\n'), 20_000);
  req.raw.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
  return reply;
});

/* Демо-активность: боты открывают кейсы по тем же правилам, что и игроки. */
const BOT_NAMES = [
  'sh0ck', 'Midnight', 'kekw', 'Bublik', 'N1ghtOwl', 'Vandal', 'sova', 'Kartoshka', 'Rin', 'dropzone',
  'm0lly', 'Zephyr', 'chasy', 'pinapple', 'Ghost1k', 'Tilt', 'marmelad', 'Nova', 'siniy', 'kotleta',
  'Frost', 'Astra', 'kush', 'Limon', 'Pirog', 'Zero', 'Tuman', 'skala', 'Vesna', 'Rauf',
];

let botIndex = 0;
function botDrop() {
  const cases = listCases();
  const summary = cases[Math.floor(Math.random() * cases.length)];
  const record = rawCase(summary.id);
  if (!record) return;
  const item = randomItemOf(record);
  const name = BOT_NAMES[botIndex++ % BOT_NAMES.length];
  const drop: DropEvent = {
    id: randomUUID(),
    userName: name,
    avatar: '',
    item,
    caseName: record.name,
    at: new Date().toISOString(),
    demo: true,
  };
  pushFeed(drop, false);
  broadcast({ type: 'drop', drop });
}

function scheduleBots() {
  const delay = 4200 + Math.random() * 5200;
  setTimeout(() => {
    botDrop();
    scheduleBots();
  }, delay).unref();
}

if (feedSnapshot(1).length === 0) {
  for (let i = 0; i < 16; i += 1) botDrop();
}
scheduleBots();

/* ─────────────────────────── SPA ─────────────────────────── */

app.setNotFoundHandler(async (req, reply) => {
  if (req.method === 'GET' && !req.url.startsWith('/api/')) {
    if (existsSync(`${DIST}/index.html`)) return reply.type('text/html').sendFile('index.html');
    return reply
      .status(503)
      .type('text/html')
      .send('<h1>Сборка не найдена</h1><p>Выполните <code>npm run build</code> и перезапустите сервер.</p>');
  }
  return reply.status(404).send({ error: 'Не найдено', code: 'not_found' });
});

app.get('/', async (_req, reply) => {
  if (existsSync(`${DIST}/index.html`)) return reply.type('text/html').sendFile('index.html');
  return reply.status(503).type('text/html').send('<h1>Сборка не найдена</h1>');
});

await app.listen({ port: PORT, host: HOST });
app.log.info(`BUBS DROP готов: http://${HOST}:${PORT} · кейсов ${caseCount()} · предметов ${itemCount()}`);
