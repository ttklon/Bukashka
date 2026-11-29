import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CaseDetails, DropEvent, HistoryEntry, OpenResult, UpgradeResult, User } from '../shared/types.ts';
import {
  caseCount,
  drawItem,
  findTarget,
  getCase,
  itemCount,
  listCases,
  nearestTarget,
  priceSource,
  randomItemOf,
  rawCase,
  searchTargets,
} from '../shared/catalog.ts';
import { CURRENCY } from '../shared/currency.ts';
import { hexToUnit, provableRoll } from '../shared/rng.ts';
import {
  addAudit,
  addHistory,
  allUsers,
  auditSnapshot,
  createSession,
  createUser,
  dropSession,
  feedSnapshot,
  pushFeed,
  rotateSeed,
  secretOf,
  sellItem,
  sessionCount,
  updateUser,
  userById,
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
  else if (user.blocked) {
    reply.status(403).send({ error: 'Аккаунт заблокирован — напишите в поддержку', code: 'blocked' });
    return null;
  }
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
  prices: priceSource,
  currency: CURRENCY,
}));

/* ─────────────────────────── витрина апгрейда ─────────────────────────── */

app.get('/api/items', async (req) => {
  const query = req.query as { q?: string; min?: string; max?: string; limit?: string; offset?: string };
  const data = searchTargets({
    q: query.q,
    min: query.min ? Number(query.min) : undefined,
    max: query.max ? Number(query.max) : undefined,
    limit: query.limit ? Number(query.limit) : undefined,
    offset: query.offset ? Number(query.offset) : undefined,
  });
  return { ...data, prices: priceSource };
});

app.get('/api/items/nearest', async (req, reply) => {
  const { price } = req.query as { price?: string };
  const value = Number(price);
  if (!Number.isFinite(value) || value <= 0) {
    return reply.status(400).send({ error: 'Нужна цена', code: 'bad_price' });
  }
  const item = nearestTarget(value);
  return item ? { item } : reply.status(404).send({ error: 'Каталог пуст', code: 'empty' });
});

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
  const idempotencyId = idempotencyKey ? `${user.id}:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = idempotent.get(idempotencyId);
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
  addHistory(user, {
    id: inventoryItem.uid,
    kind: 'open',
    title: record.name,
    item: prize,
    value: prize.price,
    at: inventoryItem.obtainedAt,
    detail: `nonce ${user.nonce}`,
  });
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

  if (idempotencyId) idempotent.set(idempotencyId, { at: Date.now(), payload });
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

/* ─────────────────────────── апгрейд ─────────────────────────── */

const UPGRADE_MIN_CHANCE = 0.01;
const UPGRADE_MAX_CHANCE = 0.9;

app.post('/api/upgrade', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { stakeUids, targetId } = (req.body ?? {}) as { stakeUids?: string[]; targetId?: string };

  const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
  const idempotencyId = idempotencyKey ? `${user.id}:${idempotencyKey}` : '';
  if (idempotencyId) {
    const cached = idempotent.get(idempotencyId);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.payload;
  }

  if (!Array.isArray(stakeUids) || stakeUids.length < 1 || stakeUids.length > 4) {
    return reply.status(400).send({ error: 'Нужно от 1 до 4 предметов', code: 'bad_stake' });
  }
  const unique = [...new Set(stakeUids)];
  const stakes = unique
    .map((uid) => user.inventory.find((entry) => entry.uid === uid))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  if (stakes.length !== unique.length) {
    return reply.status(400).send({ error: 'Предмет не найден в инвентаре', code: 'missing_stake' });
  }
  const target = targetId ? findTarget(targetId) : null;
  if (!target) return reply.status(404).send({ error: 'Целевой предмет не найден', code: 'not_found' });

  const stakeValue = stakes.reduce((sum, entry) => sum + entry.item.price, 0);
  const rawChance = stakeValue / target.price;
  const chance = Math.min(UPGRADE_MAX_CHANCE, rawChance);
  if (chance < UPGRADE_MIN_CHANCE) {
    return reply.status(400).send({ error: 'Цель слишком дорогая для этого набора', code: 'chance_too_low' });
  }
  if (limited(user.id, 6, 3000)) {
    return reply.status(429).send({ error: 'Слишком часто. Секунду.', code: 'rate_limited' });
  }

  user.nonce += 1;
  const roll = provableRoll(secretOf(user.id), user.clientSeed, user.nonce, `upgrade:${target.id}`);
  const won = hexToUnit(roll, 0) < chance;

  const removed = new Set(unique);
  user.inventory = user.inventory.filter((entry) => !removed.has(entry.uid));
  user.stats.upgrades += 1;

  let item;
  if (won) {
    item = {
      uid: randomUUID(),
      item: target,
      caseId: 'upgrade',
      caseName: 'Апгрейд',
      obtainedAt: new Date().toISOString(),
    };
    user.inventory.unshift(item);
    user.stats.won += target.price;
    user.stats.best = Math.max(user.stats.best, target.price);
  }

  addHistory(user, {
    id: randomUUID(),
    kind: 'upgrade',
    title: won ? `Апгрейд: ${target.name}` : 'Апгрейд не прошёл',
    item: target,
    value: won ? target.price : stakeValue,
    at: new Date().toISOString(),
    detail: `шанс ${(chance * 100).toFixed(1)}% · nonce ${user.nonce}`,
  });
  updateUser(user);

  if (won && item) {
    const drop: DropEvent = {
      id: item.uid,
      userName: user.name,
      avatar: user.avatar,
      item: target,
      caseName: 'Апгрейд',
      at: item.obtainedAt,
      demo: false,
    };
    pushFeed(drop);
    broadcast({ type: 'drop', drop });
  }

  const payload: UpgradeResult = {
    won,
    chance,
    roll,
    nonce: user.nonce,
    serverSeedHash: user.serverSeedHash,
    balance: user.balance,
    removed: unique,
    item,
    target,
  };

  if (idempotencyId) idempotent.set(idempotencyId, { at: Date.now(), payload });
  return payload;
});

/* ─────────────────────────── бонусы ─────────────────────────── */

const DAILY_AMOUNT = 150;
const PROMO_CODES: Record<string, number> = {
  BUBS150: 150,
  DROP500: 500,
  KAPLYA1000: 1000,
};
const DAY_MS = 24 * 60 * 60 * 1000;

function nextDailyAt(user: User): string {
  if (!user.dailyClaimedAt) return new Date(0).toISOString();
  return new Date(new Date(user.dailyClaimedAt).getTime() + DAY_MS).toISOString();
}

app.get('/api/bonus', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const next = nextDailyAt(user);
  return {
    dailyAvailable: Date.now() >= new Date(next).getTime(),
    nextDailyAt: next,
    dailyAmount: DAILY_AMOUNT,
    promos: user.promos,
  };
});

app.post('/api/bonus/daily', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const next = nextDailyAt(user);
  if (Date.now() < new Date(next).getTime()) {
    return reply.status(409).send({ error: 'Бонус уже получен сегодня', code: 'already_claimed' });
  }
  user.balance += DAILY_AMOUNT;
  user.dailyClaimedAt = new Date().toISOString();
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: 'Ежедневный бонус',
    value: DAILY_AMOUNT,
    at: new Date().toISOString(),
  });
  updateUser(user);
  return { balance: user.balance, amount: DAILY_AMOUNT, nextDailyAt: nextDailyAt(user) };
});

app.post('/api/bonus/promo', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { code } = (req.body ?? {}) as { code?: string };
  const clean = (code ?? '').trim().toUpperCase();
  const amount = PROMO_CODES[clean];
  if (!amount) return reply.status(404).send({ error: 'Такого промокода нет', code: 'unknown_promo' });
  if (user.promos.includes(clean)) {
    return reply.status(409).send({ error: 'Этот промокод уже использован', code: 'promo_used' });
  }
  user.promos.push(clean);
  user.balance += amount;
  addHistory(user, {
    id: randomUUID(),
    kind: 'bonus',
    title: `Промокод ${clean}`,
    value: amount,
    at: new Date().toISOString(),
  });
  updateUser(user);
  return { balance: user.balance, amount, code: clean };
});

/* ─────────────────────────── профиль ─────────────────────────── */

app.post('/api/me/trade-url', async (req, reply) => {
  const user = requireUser(req, reply);
  if (!user) return;
  const { tradeUrl } = (req.body ?? {}) as { tradeUrl?: string };
  const clean = (tradeUrl ?? '').trim();
  if (clean && !/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d+&token=[A-Za-z0-9_-]{6,12}$/.test(clean)) {
    return reply.status(400).send({ error: 'Ссылка должна быть trade-ссылкой Steam', code: 'bad_trade_url' });
  }
  user.tradeUrl = clean;
  updateUser(user);
  return { tradeUrl: user.tradeUrl };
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

/* ─────────────────────────── админка ─────────────────────────── */

const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? '';

function adminOk(req: { headers: Record<string, unknown> }): boolean {
  if (!ADMIN_TOKEN) return false;
  const provided = Buffer.from(String(req.headers['x-admin-token'] ?? ''));
  const expected = Buffer.from(ADMIN_TOKEN);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function adminGate(reply: { status: (code: number) => { send: (body: unknown) => unknown } }): boolean {
  if (!ADMIN_TOKEN) {
    reply.status(503).send({ error: 'Админка выключена: задайте ADMIN_TOKEN', code: 'admin_disabled' });
    return false;
  }
  return true;
}

function adminView(user: User) {
  return {
    id: user.id,
    name: user.name,
    steamId: user.steamId,
    avatar: user.avatar,
    balance: user.balance,
    blocked: user.blocked,
    tradeUrl: user.tradeUrl,
    inventory: user.inventory.length,
    inventoryValue: user.inventory.reduce((sum, entry) => sum + entry.item.price, 0),
    stats: user.stats,
    promos: user.promos,
    nonce: user.nonce,
    risk: user.history.filter((entry) => entry.kind === 'upgrade').length,
  };
}

app.get('/api/admin/overview', async (req, reply) => {
  if (!adminGate(reply)) return;
  if (!adminOk(req)) return reply.status(401).send({ error: 'Нет доступа', code: 'admin_denied' });
  const users = allUsers();
  return {
    totals: {
      users: users.length,
      blocked: users.filter((user) => user.blocked).length,
      sessions: sessionCount(),
      balance: users.reduce((sum, user) => sum + user.balance, 0),
      inventory: users.reduce(
        (sum, user) => sum + user.inventory.reduce((inner, entry) => inner + entry.item.price, 0),
        0,
      ),
      opened: users.reduce((sum, user) => sum + user.stats.opened, 0),
      upgrades: users.reduce((sum, user) => sum + user.stats.upgrades, 0),
      spent: users.reduce((sum, user) => sum + user.stats.spent, 0),
    },
    users: users
      .slice()
      .sort((a, b) => b.stats.spent - a.stats.spent)
      .slice(0, 24)
      .map(adminView),
    audit: auditSnapshot(20),
    feed: feedSnapshot(8),
  };
});

app.get('/api/admin/users', async (req, reply) => {
  if (!adminGate(reply)) return;
  if (!adminOk(req)) return reply.status(401).send({ error: 'Нет доступа', code: 'admin_denied' });
  const { q, limit } = req.query as { q?: string; limit?: string };
  const needle = (q ?? '').trim().toLowerCase();
  const size = Math.min(100, Math.max(1, Number(limit) || 50));
  const list = allUsers()
    .filter((user) => {
      if (!needle) return true;
      return (
        user.name.toLowerCase().includes(needle) ||
        user.id.toLowerCase().includes(needle) ||
        (user.steamId ?? '').includes(needle)
      );
    })
    .sort((a, b) => b.stats.spent - a.stats.spent)
    .slice(0, size)
    .map(adminView);
  return { users: list, total: allUsers().length };
});

app.post('/api/admin/users/:id/adjust', async (req, reply) => {
  if (!adminGate(reply)) return;
  if (!adminOk(req)) return reply.status(401).send({ error: 'Нет доступа', code: 'admin_denied' });
  const user = userById((req.params as { id: string }).id);
  if (!user) return reply.status(404).send({ error: 'Пользователь не найден', code: 'not_found' });
  const { delta, note } = (req.body ?? {}) as { delta?: number; note?: string };
  const amount = Math.round(Number(delta));
  if (!Number.isFinite(amount) || amount === 0) {
    return reply.status(400).send({ error: 'Нужна ненулевая сумма', code: 'bad_delta' });
  }
  if (Math.abs(amount) > 100_000) {
    return reply.status(400).send({ error: 'Максимум 100 000 капель за операцию', code: 'delta_limit' });
  }
  const next = user.balance + amount;
  if (next < 0 || next > 10_000_000) {
    return reply.status(400).send({ error: 'Баланс вышел за допустимые границы', code: 'balance_limit' });
  }
  user.balance = next;
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: 'balance',
    target: `${user.name} (${user.id.slice(0, 8)})`,
    detail: `${amount > 0 ? '+' : ''}${amount} → ${next}${note ? ` · ${note.slice(0, 120)}` : ''}`,
  });
  return { user: adminView(user) };
});

app.post('/api/admin/users/:id/block', async (req, reply) => {
  if (!adminGate(reply)) return;
  if (!adminOk(req)) return reply.status(401).send({ error: 'Нет доступа', code: 'admin_denied' });
  const user = userById((req.params as { id: string }).id);
  if (!user) return reply.status(404).send({ error: 'Пользователь не найден', code: 'not_found' });
  const { blocked, note } = (req.body ?? {}) as { blocked?: boolean; note?: string };
  user.blocked = Boolean(blocked);
  updateUser(user);
  addAudit({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: process.env.ADMIN_NAME ?? 'admin',
    action: user.blocked ? 'block' : 'unblock',
    target: `${user.name} (${user.id.slice(0, 8)})`,
    detail: note?.slice(0, 160),
  });
  return { user: adminView(user) };
});

app.get('/api/admin/audit', async (req, reply) => {
  if (!adminGate(reply)) return;
  if (!adminOk(req)) return reply.status(401).send({ error: 'Нет доступа', code: 'admin_denied' });
  const { limit } = req.query as { limit?: string };
  return { audit: auditSnapshot(Math.min(200, Math.max(1, Number(limit) || 40))) };
});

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
