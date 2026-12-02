import { apiBase, newId, RequestHeaders } from '@/lib/api/config';
import { ApiError } from '@/lib/api/errors';
import type { AuthResult, MeResponse } from '@/lib/api/types';
import { readJson, removeKey, StorageKeys, writeJson } from '@/lib/storage';
import { serverNow } from '@/lib/time/serverClock';

/**
 * Access/refresh token lifecycle (ADR-005).
 *
 * - Access token: 15 min JWT carrying the session id. Refreshed proactively ~60 s before expiry
 *   and reactively on 401 (single-flight), then the failed request is retried once.
 * - Refresh token: rotating. Tokens are kept in localStorage so all tabs of this browser share one
 *   session; rotation is serialized across tabs with the Web Locks API (when available), and each tab
 *   re-reads storage inside the lock so a token already rotated by another tab is adopted, not reused.
 * - Expiry is compared with the server clock, not the local clock.
 */

export interface StoredTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  sessionId: string;
}

/** Why a session ended on this client; shown on the login page. */
export type SessionEndReason = 'loggedOut' | 'sessionExpired' | 'forceLogout' | 'otherTab';

export type RefreshOutcome = 'ok' | 'ended' | 'unavailable';

export type TokenEvent =
  | { type: 'tokens'; user: MeResponse | null; sessionChanged: boolean }
  | { type: 'ended'; reason: SessionEndReason; code: string | null };

const REFRESH_LEAD_MS = 60_000;
const RETRY_DELAY_MS = 15_000;
const LOCK_NAME = 'amos.auth.refresh';

function isValidTokens(v: unknown): v is StoredTokens {
  const t = v as StoredTokens | null;
  return !!t && typeof t.accessToken === 'string' && typeof t.refreshToken === 'string' && typeof t.sessionId === 'string';
}

function loadTokens(): StoredTokens | null {
  const value = readJson<StoredTokens>(localStorage, StorageKeys.auth);
  return isValidTokens(value) ? value : null;
}

function toStored(result: AuthResult): StoredTokens {
  return {
    accessToken: result.accessToken,
    accessTokenExpiresAt: result.accessTokenExpiresAt,
    refreshToken: result.refreshToken,
    refreshTokenExpiresAt: result.refreshTokenExpiresAt,
    sessionId: result.sessionId,
  };
}

function expiresInMs(iso: string): number {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? 0 : at - serverNow();
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

class TokenManager {
  private tokens: StoredTokens | null = loadTokens();
  private refreshPromise: Promise<RefreshOutcome> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<(e: TokenEvent) => void>();

  constructor() {
    window.addEventListener('storage', this.onStorage);
    this.schedule();
  }

  get hasSession(): boolean {
    return this.tokens !== null;
  }

  get sessionId(): string | null {
    return this.tokens?.sessionId ?? null;
  }

  /** Current access token without refreshing (may be expired). */
  get currentAccessToken(): string | null {
    return this.tokens?.accessToken ?? null;
  }

  subscribe(listener: (e: TokenEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Stores tokens from a login or refresh response. */
  setFromAuthResult(result: AuthResult): void {
    const sessionChanged = this.tokens?.sessionId !== result.sessionId;
    this.tokens = toStored(result);
    writeJson(localStorage, StorageKeys.auth, this.tokens);
    this.schedule();
    this.emit({ type: 'tokens', user: result.user, sessionChanged });
  }

  /** Returns an access token that is valid for at least the refresh lead time, refreshing if needed. */
  async getAccessToken(): Promise<string | null> {
    if (!this.tokens) return null;
    if (expiresInMs(this.tokens.accessTokenExpiresAt) <= REFRESH_LEAD_MS) {
      const outcome = await this.refresh();
      if (outcome === 'ended') return null;
      // 'unavailable' (offline / server down): fall back to the current token; the server decides.
    }
    return this.tokens?.accessToken ?? null;
  }

  /** Single-flight refresh. Concurrent callers share the same promise. */
  refresh(): Promise<RefreshOutcome> {
    if (!this.tokens) return Promise.resolve('ended');
    if (!this.refreshPromise) {
      this.refreshPromise = this.runExclusive().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  /** Clears the session locally and notifies listeners. Does not call the backend. */
  end(reason: SessionEndReason, code: string | null = null): void {
    const had = this.tokens !== null;
    this.tokens = null;
    this.clearTimer();
    removeKey(localStorage, StorageKeys.auth);
    if (had) this.emit({ type: 'ended', reason, code });
  }

  private async runExclusive(): Promise<RefreshOutcome> {
    const usedRefreshToken = this.tokens?.refreshToken ?? null;
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks?.request) {
      try {
        return await locks.request(LOCK_NAME, () => this.doRefresh(usedRefreshToken));
      } catch {
        return this.doRefresh(usedRefreshToken);
      }
    }
    return this.doRefresh(usedRefreshToken);
  }

  private async doRefresh(usedRefreshToken: string | null): Promise<RefreshOutcome> {
    // Another tab may have rotated (or ended) the session while we waited for the lock.
    const latest = loadTokens() ?? this.tokens;
    if (!latest) {
      this.end('otherTab');
      return 'ended';
    }
    if (latest.refreshToken !== usedRefreshToken && expiresInMs(latest.accessTokenExpiresAt) > REFRESH_LEAD_MS) {
      const sessionChanged = this.tokens?.sessionId !== latest.sessionId;
      this.tokens = latest;
      this.schedule();
      this.emit({ type: 'tokens', user: null, sessionChanged });
      return 'ok';
    }

    let response: Response;
    try {
      response = await fetch(`${apiBase}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', [RequestHeaders.correlationId]: newId() },
        body: JSON.stringify({ refreshToken: latest.refreshToken }),
      });
    } catch {
      this.scheduleRetry();
      return 'unavailable';
    }

    if (response.ok) {
      const result = (await response.json()) as AuthResult;
      this.setFromAuthResult(result);
      return 'ok';
    }

    const error = ApiError.fromResponse(response.status, await safeJson(response), response.headers.get(RequestHeaders.correlationId));
    if (response.status === 401 || response.status === 403) {
      this.end('sessionExpired', error.code);
      return 'ended';
    }
    // 429 / 5xx: transient. Keep the session; the next request or the retry timer tries again.
    this.scheduleRetry();
    return 'unavailable';
  }

  private schedule(): void {
    this.clearTimer();
    if (!this.tokens) return;
    const delay = Math.max(5_000, expiresInMs(this.tokens.accessTokenExpiresAt) - REFRESH_LEAD_MS);
    this.timer = setTimeout(() => void this.refresh(), Math.min(delay, 2_147_000_000));
  }

  private scheduleRetry(): void {
    this.clearTimer();
    if (!this.tokens) return;
    this.timer = setTimeout(() => void this.refresh(), RETRY_DELAY_MS);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private readonly onStorage = (e: StorageEvent): void => {
    if (e.key !== StorageKeys.auth && e.key !== null) return;
    const next = loadTokens();
    if (!next) {
      if (this.tokens) this.end('otherTab');
      return;
    }
    const sessionChanged = this.tokens?.sessionId !== next.sessionId;
    this.tokens = next;
    this.schedule();
    this.emit({ type: 'tokens', user: null, sessionChanged });
  };

  private emit(event: TokenEvent): void {
    this.listeners.forEach((l) => {
      try {
        l(event);
      } catch (err) {
        console.error(err);
      }
    });
  }
}

export const tokenManager = new TokenManager();
