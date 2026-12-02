import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { setUiLanguage } from '@/i18n';
import { ApiError, isApiError } from '@/lib/api/errors';
import type { LoginRequest, MeResponse } from '@/lib/api/types';
import { satisfies, type PermissionRequirement } from '@/lib/auth/permissions';
import { tokenManager, type SessionEndReason } from '@/lib/auth/tokenManager';
import { readJson, removeKey, StorageKeys, writeJson } from '@/lib/storage';
import { authApi } from './api';

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated' | 'error';

export interface LogoutNotice {
  reason: SessionEndReason;
  code: string | null;
}

interface AuthContextValue {
  status: AuthStatus;
  me: MeResponse | null;
  /** Error that prevented restoring the session (e.g. server unreachable at startup). */
  restoreError: ApiError | null;
  permissions: ReadonlySet<string>;
  hasPermission: (permission: string) => boolean;
  can: (requirement: PermissionRequirement | undefined) => boolean;
  hasRole: (role: string) => boolean;
  login: (request: LoginRequest) => Promise<MeResponse>;
  logout: () => Promise<void>;
  reloadMe: () => Promise<void>;
  setLanguage: (language: string) => Promise<void>;
  retryRestore: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function readLogoutNotice(): LogoutNotice | null {
  return readJson<LogoutNotice>(sessionStorage, StorageKeys.logoutReason);
}

export function clearLogoutNotice(): void {
  removeKey(sessionStorage, StorageKeys.logoutReason);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>(tokenManager.hasSession ? 'loading' : 'anonymous');
  const [me, setMe] = useState<MeResponse | null>(null);
  const [restoreError, setRestoreError] = useState<ApiError | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const languageApplied = useRef<string | null>(null);

  const applyUser = useCallback((user: MeResponse) => {
    setMe(user);
    setStatus('authenticated');
    setRestoreError(null);
    // Account language preference applies once per session; later changes go through setLanguage.
    if (languageApplied.current !== user.sessionId) {
      languageApplied.current = user.sessionId;
      void setUiLanguage(user.preferredLanguage);
    }
  }, []);

  const reloadMe = useCallback(async () => {
    const user = await authApi.me();
    applyUser(user);
  }, [applyUser]);

  // Restore the session from stored tokens.
  useEffect(() => {
    if (!tokenManager.hasSession) return;
    let cancelled = false;
    setStatus('loading');
    authApi
      .me()
      .then((user) => {
        if (!cancelled) applyUser(user);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (isApiError(error) && (error.status === 401 || error.status === 403)) {
          tokenManager.end('sessionExpired', error.code);
          setStatus('anonymous');
        } else {
          setRestoreError(isApiError(error) ? error : ApiError.network());
          setStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [applyUser, restoreAttempt]);

  // React to token events (refresh carries the latest roles/permissions; sessions can end anywhere).
  useEffect(
    () =>
      tokenManager.subscribe((event) => {
        if (event.type === 'tokens') {
          if (event.user) applyUser(event.user);
          else if (event.sessionChanged) void reloadMe().catch(() => undefined);
          return;
        }
        const notice: LogoutNotice = { reason: event.reason, code: event.code };
        writeJson(sessionStorage, StorageKeys.logoutReason, notice);
        languageApplied.current = null;
        setMe(null);
        setStatus('anonymous');
        queryClient.clear();
      }),
    [applyUser, reloadMe, queryClient],
  );

  const login = useCallback(
    async (request: LoginRequest) => {
      const result = await authApi.login(request);
      clearLogoutNotice();
      queryClient.clear();
      tokenManager.setFromAuthResult(result);
      return result.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      /* the session is still ended locally; the server rejects it once its refresh token expires */
    }
    tokenManager.end('loggedOut');
  }, []);

  const setLanguage = useCallback(
    async (language: string) => {
      await setUiLanguage(language);
      if (tokenManager.hasSession) {
        await authApi.setLanguage(language);
        setMe((current) => (current ? { ...current, preferredLanguage: language } : current));
      }
    },
    [],
  );

  const permissions = useMemo(() => new Set(me?.permissions ?? []), [me]);
  const roles = useMemo(() => new Set(me?.roles ?? []), [me]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      me,
      restoreError,
      permissions,
      hasPermission: (p) => permissions.has(p),
      can: (requirement) => satisfies(permissions, requirement),
      hasRole: (r) => roles.has(r),
      login,
      logout,
      reloadMe,
      setLanguage,
      retryRestore: () => setRestoreAttempt((n) => n + 1),
    }),
    [status, me, restoreError, permissions, roles, login, logout, reloadMe, setLanguage],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** Signed-in user; only call below a route guard. */
export function useMe(): MeResponse {
  const { me } = useAuth();
  if (!me) throw new Error('useMe called without an authenticated user');
  return me;
}
