/**
 * Проверка URL для серверной загрузки собственной страницы перед OG-сравнением.
 * Это не универсальный прокси: только тот же origin, только публичные пути.
 * Так админский инструмент не превращается в SSRF к metadata/внутренним сервисам.
 */
export interface SafeFetchTarget {
  ok: true;
  url: string;
  origin: string;
  path: string;
}

export interface SafeFetchRejected {
  ok: false;
  code: 'bad_url' | 'bad_protocol' | 'bad_origin' | 'credentials' | 'private_path';
  error: string;
}

const PRIVATE_PREFIXES = ['/api/', '/admin', '/overlay'];

export function validateOwnPageUrl(raw: string, allowedOrigins: string[]): SafeFetchTarget | SafeFetchRejected {
  let parsed: URL;
  try {
    parsed = new URL(String(raw ?? '').trim());
  } catch {
    return { ok: false, code: 'bad_url', error: 'Некорректный URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, code: 'bad_protocol', error: 'Только http/https' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'credentials', error: 'Логин и пароль в URL запрещены' };
  }
  const allowed = new Set(
    allowedOrigins
      .map((origin) => {
        try {
          return new URL(origin).origin;
        } catch {
          return '';
        }
      })
      .filter(Boolean),
  );
  if (!allowed.has(parsed.origin)) {
    return {
      ok: false,
      code: 'bad_origin',
      error: `Можно загружать только свой origin (${[...allowed].join(', ') || 'не настроен'})`,
    };
  }
  const path = parsed.pathname || '/';
  if (PRIVATE_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))) {
    return { ok: false, code: 'private_path', error: 'Служебные пути /api, /admin и /overlay не загружаем' };
  }
  return { ok: true, url: parsed.toString(), origin: parsed.origin, path };
}
