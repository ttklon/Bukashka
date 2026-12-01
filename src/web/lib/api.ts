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
  try {
    if (token) localStorage.setItem(DEV_TOKEN_KEY, token);
    else localStorage.removeItem(DEV_TOKEN_KEY);
  } catch {
    /* localStorage может быть недоступен в приватном режиме или sandbox-iframe */
  }
}

function devToken(): string {
  if (memoryDevToken) return memoryDevToken;
  try {
    return localStorage.getItem(DEV_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = devToken();
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
