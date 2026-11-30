/**
 * Приёмка видео для разбора референса.
 *
 * Отдельный процесс без зависимостей: чанковая загрузка с докачкой,
 * сборка файла, кадры-сториборд (рисует браузер), текст расшифровки.
 * Запуск: npm run ingest → http://0.0.0.0:4000
 */

import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.INGEST_PORT ?? 4000);
const HOST = process.env.HOST ?? '0.0.0.0';
const ROOT = resolve(fileURLToPath(new URL('../../.ingest', import.meta.url)));
const UI_PATH = fileURLToPath(new URL('./ui.html', import.meta.url));
const CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_BYTES = 2 * 1024 * 1024 * 1024;

interface SessionMeta {
  id: string;
  name: string;
  size: number;
  type: string;
  chunks: number;
  chunkSize: number;
  received: number[];
  status: 'uploading' | 'assembling' | 'ready';
  file?: string;
  sha256?: string;
  createdAt: string;
  frames?: number;
  transcript?: boolean;
}

const sessionDir = (id: string) => join(ROOT, id);
const metaPath = (id: string) => join(sessionDir(id), 'meta.json');
const partsDir = (id: string) => join(sessionDir(id), 'parts');
const framesDir = (id: string) => join(sessionDir(id), 'frames');

const safeId = (value: string) => /^[a-z0-9-]{8,40}$/.test(value);

async function readMeta(id: string): Promise<SessionMeta | null> {
  try {
    return JSON.parse(await readFile(metaPath(id), 'utf8')) as SessionMeta;
  } catch {
    return null;
  }
}

async function writeMeta(meta: SessionMeta) {
  await writeFile(metaPath(meta.id), JSON.stringify(meta, null, 2));
}

async function listSessions(): Promise<SessionMeta[]> {
  try {
    const entries = await readdir(ROOT, { withFileTypes: true });
    const metas = await Promise.all(
      entries.filter((entry) => entry.isDirectory()).map((entry) => readMeta(entry.name)),
    );
    return metas.filter((meta): meta is SessionMeta => Boolean(meta)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(payload);
};

async function readBody(req: IncomingMessage, limit = 4 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    total += buffer.length;
    if (total > limit) throw new Error('too_large');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const body = await readBody(req, 64 * 1024);
  return JSON.parse(body.toString('utf8') || '{}') as T;
}

/* ─────────────────────────── загрузка ─────────────────────────── */

async function initSession(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson<{ name?: string; size?: number; type?: string; fingerprint?: string }>(req);
  const size = Number(body.size);
  if (!body.name || !Number.isFinite(size) || size <= 0) return json(res, 400, { error: 'Нужны имя и размер файла' });
  if (size > MAX_BYTES) return json(res, 413, { error: 'Файл больше 2 ГБ — пришлите частями по 2 ГБ или сожмите' });

  const fingerprint = (body.fingerprint ?? `${body.name}:${size}`).slice(0, 120);
  const id = createHash('sha1').update(fingerprint).digest('hex').slice(0, 16);

  const existing = await readMeta(id);
  if (existing) {
    existing.name = body.name || existing.name;
    existing.size = size;
    existing.type = body.type || existing.type;
    await writeMeta(existing);
    return json(res, 200, { session: existing, chunkSize: CHUNK_SIZE, resumed: true });
  }

  await mkdir(partsDir(id), { recursive: true });
  const meta: SessionMeta = {
    id,
    name: body.name,
    size,
    type: body.type || 'video/mp4',
    chunks: Math.ceil(size / CHUNK_SIZE),
    chunkSize: CHUNK_SIZE,
    received: [],
    status: 'uploading',
    createdAt: new Date().toISOString(),
  };
  await writeMeta(meta);
  return json(res, 201, { session: meta, chunkSize: CHUNK_SIZE, resumed: false });
}

async function putChunk(req: IncomingMessage, res: ServerResponse, id: string, indexText: string) {
  const meta = await readMeta(id);
  if (!meta) return json(res, 404, { error: 'Сессии нет' });
  const index = Number(indexText);
  if (!Number.isInteger(index) || index < 0 || index >= meta.chunks) return json(res, 400, { error: 'Неверный номер чанка' });

  const target = join(partsDir(id), `${String(index).padStart(5, '0')}.part`);
  const temp = `${target}.tmp`;
  const hash = createHash('sha1');
  const stream = createWriteStream(temp);
  let size = 0;

  try {
    await new Promise<void>((resolvePromise, reject) => {
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        hash.update(chunk);
      });
      req.pipe(stream);
      stream.on('finish', resolvePromise);
      stream.on('error', reject);
      req.on('error', reject);
    });
    if (size === 0) throw new Error('empty');
    await rename(temp, target);
  } catch (error) {
    return json(res, 400, { error: 'Чанк не записался', detail: String(error) });
  }

  if (!meta.received.includes(index)) meta.received.push(index);
  meta.received.sort((a, b) => a - b);
  meta.status = 'uploading';
  await writeMeta(meta);

  return json(res, 200, {
    index,
    received: meta.received.length,
    chunks: meta.chunks,
    checksum: hash.digest('hex').slice(0, 12),
  });
}

async function completeSession(req: IncomingMessage, res: ServerResponse, id: string) {
  const meta = await readMeta(id);
  if (!meta) return json(res, 404, { error: 'Сессии нет' });
  if (meta.received.length !== meta.chunks) {
    const missing = Array.from({ length: meta.chunks }, (_, index) => index).filter(
      (index) => !meta.received.includes(index),
    );
    return json(res, 409, { error: 'Не все чанки на месте', missing });
  }

  meta.status = 'assembling';
  await writeMeta(meta);

  const ext = extname(meta.name).toLowerCase() || '.mp4';
  const fileName = `video${ext}`;
  const finalPath = join(sessionDir(id), fileName);
  const hash = createHash('sha256');
  const out = createWriteStream(finalPath);

  for (let index = 0; index < meta.chunks; index += 1) {
    const part = join(partsDir(id), `${String(index).padStart(5, '0')}.part`);
    await new Promise<void>((resolvePromise, reject) => {
      const input = createReadStream(part);
      input.on('data', (chunk) => hash.update(chunk));
      input.on('end', resolvePromise);
      input.on('error', reject);
      input.pipe(out, { end: false });
    });
  }
  await new Promise<void>((resolvePromise) => out.end(resolvePromise));

  const info = await stat(finalPath);
  meta.status = 'ready';
  meta.file = fileName;
  meta.sha256 = hash.digest('hex');
  meta.size = info.size;
  await writeMeta(meta);

  return json(res, 200, { session: meta });
}

/* ─────────────────────────── раздача видео ─────────────────────────── */

async function streamVideo(req: IncomingMessage, res: ServerResponse, id: string) {
  const meta = await readMeta(id);
  if (!meta?.file) return json(res, 404, { error: 'Файл не собран' });
  const path = join(sessionDir(id), meta.file);
  const info = await stat(path);
  const range = req.headers.range;
  const type = meta.type || 'video/mp4';

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match?.[1] ? Number(match[1]) : 0;
    const end = match?.[2] ? Number(match[2]) : info.size - 1;
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Range': `bytes ${start}-${end}/${info.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Cache-Control': 'no-store',
    });
    createReadStream(path, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': info.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  createReadStream(path).pipe(res);
}

/* ─────────────────────────── кадры и текст ─────────────────────────── */

async function putFrame(req: IncomingMessage, res: ServerResponse, id: string, indexText: string) {
  const meta = await readMeta(id);
  if (!meta) return json(res, 404, { error: 'Сессии нет' });
  const index = Number(indexText);
  if (!Number.isInteger(index) || index < 0 || index > 400) return json(res, 400, { error: 'Неверный кадр' });
  const body = await readBody(req, 3 * 1024 * 1024);
  if (body.length < 500) return json(res, 400, { error: 'Пустой кадр' });
  await mkdir(framesDir(id), { recursive: true });
  await writeFile(join(framesDir(id), `${String(index).padStart(3, '0')}.jpg`), body);
  const files = await readdir(framesDir(id));
  meta.frames = files.filter((file) => file.endsWith('.jpg')).length;
  await writeMeta(meta);
  return json(res, 200, { frames: meta.frames });
}

async function putTranscript(req: IncomingMessage, res: ServerResponse, id: string) {
  const meta = await readMeta(id);
  if (!meta) return json(res, 404, { error: 'Сессии нет' });
  const { text, source } = await readJson<{ text?: string; source?: string }>(req);
  if (!text || text.length < 3) return json(res, 400, { error: 'Пустой текст' });
  await writeFile(join(sessionDir(id), 'transcript.md'), `# Расшифровка\n\nисточник: ${source ?? 'browser whisper'}\n\n${text}\n`);
  meta.transcript = true;
  await writeMeta(meta);
  return json(res, 200, { ok: true, length: text.length });
}

async function listFrames(res: ServerResponse, id: string) {
  try {
    const files = (await readdir(framesDir(id))).filter((file) => file.endsWith('.jpg')).sort();
    return json(res, 200, { frames: files });
  } catch {
    return json(res, 200, { frames: [] });
  }
}

/* ─────────────────────────── роутер ─────────────────────────── */

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const path = url.pathname;

  try {
    if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
      const html = await readFile(UI_PATH, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }

    if (req.method === 'GET' && path === '/api/sessions') return json(res, 200, { sessions: await listSessions() });

    if (req.method === 'POST' && path === '/api/sessions') return await initSession(req, res);

    const chunkMatch = path.match(/^\/api\/sessions\/([^/]+)\/chunks\/(\d+)$/);
    if (req.method === 'PUT' && chunkMatch) {
      const [, id, index] = chunkMatch;
      if (!safeId(id)) return json(res, 400, { error: 'Плохой id' });
      return await putChunk(req, res, id, index);
    }

    const completeMatch = path.match(/^\/api\/sessions\/([^/]+)\/complete$/);
    if (req.method === 'POST' && completeMatch) {
      const id = completeMatch[1];
      if (!safeId(id)) return json(res, 400, { error: 'Плохой id' });
      return await completeSession(req, res, id);
    }

    const statusMatch = path.match(/^\/api\/sessions\/([^/]+)$/);
    if (req.method === 'GET' && statusMatch) {
      const meta = await readMeta(statusMatch[1]);
      return meta ? json(res, 200, { session: meta }) : json(res, 404, { error: 'Сессии нет' });
    }

    const videoMatch = path.match(/^\/video\/([^/]+)$/);
    if (req.method === 'GET' && videoMatch) return await streamVideo(req, res, videoMatch[1]);

    const framePut = path.match(/^\/api\/sessions\/([^/]+)\/frames\/(\d+)$/);
    if (req.method === 'POST' && framePut) return await putFrame(req, res, framePut[1], framePut[2]);

    const framesList = path.match(/^\/api\/sessions\/([^/]+)\/frames$/);
    if (req.method === 'GET' && framesList) return await listFrames(res, framesList[1]);

    const frameGet = path.match(/^\/frames\/([^/]+)\/([^/]+)$/);
    if (req.method === 'GET' && frameGet) {
      const file = join(framesDir(frameGet[1]), frameGet[2].replace(/[^0-9a-z.]/gi, ''));
      try {
        const image = await readFile(file);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' });
        return res.end(image);
      } catch {
        return json(res, 404, { error: 'Нет кадра' });
      }
    }

    const transcriptMatch = path.match(/^\/api\/sessions\/([^/]+)\/transcript$/);
    if (req.method === 'POST' && transcriptMatch) return await putTranscript(req, res, transcriptMatch[1]);
    if (req.method === 'GET' && transcriptMatch) {
      try {
        const text = await readFile(join(sessionDir(transcriptMatch[1]), 'transcript.md'), 'utf8');
        return json(res, 200, { text });
      } catch {
        return json(res, 404, { error: 'Расшифровки нет' });
      }
    }

    return json(res, 404, { error: 'Не найдено' });
  } catch (error) {
    console.error('[ingest]', error);
    return json(res, 500, { error: 'Внутренняя ошибка', detail: String(error) });
  }
});

server.headersTimeout = 0;
server.requestTimeout = 0;
server.listen(PORT, HOST, () => {
  console.log(`[ingest] приёмка видео: http://${HOST}:${PORT} · папка ${ROOT} · чанк ${CHUNK_SIZE / 1024 / 1024} МБ`);
  void mkdir(ROOT, { recursive: true });
});
