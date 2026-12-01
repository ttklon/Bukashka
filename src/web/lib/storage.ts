/**
 * Безопасный доступ к localStorage/sessionStorage.
 *
 * В предпросмотре Arena и в sandbox-iframe браузер может запретить хранилище:
 * обращение к `localStorage` тогда выбрасывает SecurityError прямо во время
 * рендера и роняет всё приложение. Здесь ошибка превращается в `null`, а запись
 * просто не выполняется — интерфейс остаётся рабочим, просто без сохранения
 * локальных настроек.
 */

function local(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readLocal(key: string): string | null {
  try {
    return local()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    local()?.setItem(key, value);
  } catch {
    /* приватный режим или запрет хранилища — работаем без сохранения */
  }
}

export function removeLocal(key: string): void {
  try {
    local()?.removeItem(key);
  } catch {
    /* см. writeLocal */
  }
}

export function readSession(key: string): string | null {
  try {
    return session()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string): void {
  try {
    session()?.setItem(key, value);
  } catch {
    /* см. writeLocal */
  }
}

export function removeSession(key: string): void {
  try {
    session()?.removeItem(key);
  } catch {
    /* см. writeLocal */
  }
}
