import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from '../shared/types.ts';
import { api, ApiError } from './lib/api.ts';
import { isMuted, setMuted } from './lib/sound.ts';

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

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [muted, setMutedState] = useState(isMuted);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(() => localStorage.getItem('bubs:motion') === 'reduced');
  const [devLoginAvailable, setDevLoginAvailable] = useState(false);
  const counter = useRef(0);

  useEffect(() => {
    document.documentElement.dataset.motion = reduceMotion ? 'reduced' : 'auto';
    localStorage.setItem('bubs:motion', reduceMotion ? 'reduced' : 'auto');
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
    const startedAt = Number(sessionStorage.getItem('bubs:session-start') ?? 0) || Date.now();
    sessionStorage.setItem('bubs:session-start', String(startedAt));
    const elapsed = Date.now() - startedAt;
    const remind = window.setTimeout(
      () => toast('Вы с нами уже час. Сделайте паузу, если это перестало быть развлечением.', 'info'),
      Math.max(60_000, 60 * 60_000 - elapsed),
    );
    return () => window.clearTimeout(remind);
  }, [toast]);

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
    void refresh();
    void api
      .get<{ available: boolean }>('/api/auth/dev/available')
      .then((data) => setDevLoginAvailable(data.available))
      .catch(() => setDevLoginAvailable(false));
  }, [refresh]);

  // Предпросмотр владельца: ?dev=1 создаёт тестовый профиль и сразу подтверждает 18+.
  // Работает только там, где сервер включил DEV_LOGIN; в production маршрута нет.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('dev') !== '1') return;
    let cancelled = false;
    void (async () => {
      try {
        const { available } = await api.get<{ available: boolean }>('/api/auth/dev/available');
        if (!available || cancelled) return;
        await api.post('/api/auth/dev');
        await api.post('/api/me/age', { adult: true });
        await refresh();
        params.delete('dev');
        const query = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
        if (!cancelled) toast('Предпросмотр: вы вошли тестовым профилем', 'ok');
      } catch {
        if (!cancelled) toast('Предпросмотр недоступен: включите DEV_LOGIN на сервере', 'error');
      }
    })();
    return () => { cancelled = true; };
  }, [refresh, toast]);

  const devLogin = useCallback(async () => {
    try {
      const data = await api.post<{ user: User }>('/api/auth/dev');
      setUser(data.user);
      setAuthOpen(false);
      toast('Тестовый профиль создан — только для разработки', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось войти', 'error');
    }
  }, [toast]);

  const logout = useCallback(async () => {
    await api.post('/api/auth/logout');
    setUser(null);
    toast('Вы вышли из профиля');
  }, [toast]);

  const toggleMuted = useCallback(() => {
    setMutedState((value) => {
      setMuted(!value);
      return !value;
    });
  }, []);

  const toggleReduceMotion = useCallback(() => setReduceMotion((value) => !value), []);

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
