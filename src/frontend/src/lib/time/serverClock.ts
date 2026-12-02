import type { ServerTimeResponse } from '@/lib/api/types';
import { apiBase } from '@/lib/api/config';

/**
 * Server clock (ADR-012: timers are server managed, never trust the client clock).
 * Offset is estimated from GET /api/system/time using the request midpoint (NTP-style).
 */
let offsetMs = 0;
let lastSyncAt = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function serverNow(): number {
  return Date.now() + offsetMs;
}

export function serverOffsetMs(): number {
  return offsetMs;
}

export function lastServerSync(): number {
  return lastSyncAt;
}

export function onServerClockChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-synchronizes the offset. Errors are swallowed: the previous offset stays in use. */
export function syncServerClock(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const t0 = Date.now();
      const response = await fetch(`${apiBase}/api/system/time`, { cache: 'no-store' });
      const t1 = Date.now();
      if (!response.ok) return;
      const body = (await response.json()) as ServerTimeResponse;
      const server = Date.parse(body.utcNow);
      if (Number.isNaN(server)) return;
      offsetMs = server - (t0 + t1) / 2;
      lastSyncAt = t1;
      listeners.forEach((l) => l());
    } catch {
      /* offline: keep previous offset */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
