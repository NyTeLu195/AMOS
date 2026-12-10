/** Thin, exception-safe wrappers around Web Storage (private mode / blocked storage must not crash the app). */

export const StorageKeys = {
  auth: 'amos.auth',
  device: 'amos.device',
  language: 'amos.language',
  logoutReason: 'amos.logoutReason',
  rememberMe: 'amos.rememberMe',
  sidebarCollapsed: 'amos.sidebarCollapsed',
} as const;

export function readJson<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: state lives in memory only */
  }
}

export function readString(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function writeString(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function removeKey(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}
