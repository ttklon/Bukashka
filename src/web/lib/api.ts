import { readLocal, removeLocal, writeLocal } from './storage.ts';

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const DEV_TOKEN_KEY = 'bubs:dev-token';
/** In-memory запасной вариант: в sandbox-iframe localStorage может быть запрещён. */
let memoryDevToken = '';

/** Dev-предпросмотр: bearer-токен работает даже там, где iframe блокирует cookie. */
export function setDevToken(token: string | null) {
  memoryDevToken = token ?? '';
  if (token) writeLocal(DEV_TOKEN_KEY, token);
  else removeLocal(DEV_TOKEN_KEY);
}

function devToken(): string {
  if (memoryDevToken) return memoryDevToken;
  return readLocal(DEV_TOKEN_KEY) ?? '';
}

function inPreviewFrame(): boolean {
  try {
    return window.top !== window.self;
  } catch {
    // Доступ к window.top запрещён — значит, мы точно во фрейме.
    return true;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = devToken();
  // Заголовки в чужом iframe может срезать прокси, а query он пропускает.
  // Токен добавляем только для dev-профиля и только внутри фрейма.
  const url =
    token && inPreviewFrame()
      ? `${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
      : path;
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      // Authorization могут срезать прокси предпросмотра, поэтому дублируем
      // токен отдельным заголовком; сервер принимает любой из двух.
      ...(token ? { Authorization: `Bearer ${token}`, 'X-Bubs-Token': token } : {}),
      ...(init.headers ?? {}),
    },
  });

  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new ApiError(payload?.error ?? 'Не удалось выполнить запрос', payload?.code ?? 'error', response.status);
  }
  return payload as T;
}

export const api = {
  get: <T>(path: string, headers?: Record<string, string>) => request<T>(path, { headers }),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers }),
  put: <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body), headers }),
};
