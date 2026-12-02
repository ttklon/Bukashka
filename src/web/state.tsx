import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from '../shared/types.ts';
import { api, ApiError, setDevToken } from './lib/api.ts';
import { isMuted, setMuted } from './lib/sound.ts';
import { readLocal, writeLocal } from './lib/storage.ts';

type ToastKind = 'info' | 'ok' | 'error';
interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

interface AppState {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setUser: (user: User | null) => void;
  toast: (text: string, kind?: ToastKind) => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
  depositOpen: boolean;
  setDepositOpen: (open: boolean) => void;
  logout: () => Promise<void>;
  devLogin: () => Promise<void>;
  devLoginAvailable: boolean;
  muted: boolean;
  toggleMuted: () => void;
  requireUser: () => boolean;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  reduceMotion: boolean;
  toggleReduceMotion: () => void;
}

const AppContext = createContext<AppState | null>(null);

/**
 * Стартовое состояние движения. Сохранённый выбор игрока главнее всего.
 * Системную настройку слушаем только на верхнем уровне страницы: во встроенном
 * превью media-запрос часто сообщает reduce по умолчанию, и сайт выглядел мёртвым.
 */
function defaultReduceMotion(): boolean {
  const stored = readLocal('bubs:motion');
  if (stored === 'reduced') return true;
  if (stored === 'auto') return false;
  try {
    if (window.top !== window.self) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [muted, setMutedState] = useState(isMuted);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(defaultReduceMotion);
  const [devLoginAvailable, setDevLoginAvailable] = useState(false);
  const counter = useRef(0);

  useEffect(() => {
    document.documentElement.dataset.motion = reduceMotion ? 'reduced' : 'auto';
  }, [reduceMotion]);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (text: string, kind: ToastKind = 'info') => {
      const id = ++counter.current;
      setToasts((list) => [...list.slice(-2), { id, text, kind }]);
      window.setTimeout(() => dismissToast(id), 3600);
    },
    [dismissToast],
  );

  const refresh = useCallback(async () => {
    try {
      const data = await api.get<{ user: User }>('/api/me');
      setUser(data.user);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) {
      const source = params.get('utm_source') ?? params.get('source') ?? 'direct';
      void api
        .post<{ referrer?: string; source?: string | null; ignored?: string }>('/api/referral/track', { code: ref, source })
        .then((data) => {
          if (!data.referrer) return;
          toast(
            `Вас пригласил ${data.referrer}. Партнёр получает процент с вашего первого пополнения — вам это ничего не стоит`,
            'info',
          );
        })
        .catch(() => undefined)
        .finally(() => {
          params.delete('ref');
          params.delete('utm_source');
          params.delete('source');
          const query = params.toString();
          window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
        });
    }
  }, [toast]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await refresh();
      try {
        const info = await api.get<{ available: boolean; auto?: boolean }>('/api/auth/dev/available');
        if (!alive) return;
        setDevLoginAvailable(info.available);
        if (!info.auto) return;
        const existing = await api.get<{ user: User }>('/api/me').catch(() => null);
        if (!alive || existing?.user) return;
        // В предпросмотре iframe может блокировать cookie, поэтому сессия
        // дополнительно переносится bearer-токеном в localStorage.
        const data = await api.post<{ user: User; token: string }>('/api/auth/dev', { preview: true });
        if (!alive) return;
        setDevToken(data.token);
        await api.post('/api/me/age', { adult: true }).catch(() => undefined);
        await refresh();
      } catch {
        if (alive) setDevLoginAvailable(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [refresh, toast]);

  const devLogin = useCallback(async () => {
    try {
      const data = await api.post<{ user: User; token?: string }>('/api/auth/dev');
      if (data.token) setDevToken(data.token);
      await api.post('/api/me/age', { adult: true }).catch(() => undefined);
      await refresh();
      setAuthOpen(false);
      toast('Добро пожаловать в BUBS DROP!', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось войти', 'error');
    }
  }, [refresh, toast]);

  const logout = useCallback(async () => {
    await api.post('/api/auth/logout');
    setDevToken(null);
    setUser(null);
    toast('Вы вышли из профиля');
  }, [toast]);

  const toggleMuted = useCallback(() => {
    setMutedState((value) => {
      setMuted(!value);
      return !value;
    });
  }, []);

  const toggleReduceMotion = useCallback(() => {
    setReduceMotion((value) => {
      const next = !value;
      writeLocal('bubs:motion', next ? 'reduced' : 'auto');
      return next;
    });
  }, []);

  const requireUser = useCallback(() => {
    if (user) return true;
    setAuthOpen(true);
    return false;
  }, [user]);

  const value = useMemo<AppState>(
    () => ({
      user,
      loading,
      refresh,
      setUser,
      toast,
      toasts,
      dismissToast,
      authOpen,
      setAuthOpen,
      depositOpen,
      setDepositOpen,
      logout,
      devLogin,
      devLoginAvailable,
      muted,
      toggleMuted,
      requireUser,
      settingsOpen,
      setSettingsOpen,
      reduceMotion,
      toggleReduceMotion,
    }),
    [
      user,
      loading,
      refresh,
      toast,
      toasts,
      dismissToast,
      authOpen,
      depositOpen,
      logout,
      devLogin,
      devLoginAvailable,
      muted,
      toggleMuted,
      requireUser,
      settingsOpen,
      reduceMotion,
      toggleReduceMotion,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp вне AppProvider');
  return context;
}
