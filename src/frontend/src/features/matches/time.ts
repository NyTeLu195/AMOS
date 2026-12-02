/**
 * Time helpers for match data.
 *
 * The API serializes timestamps loaded from the database WITHOUT a zone designator ("2026-12-01T18:29:33.59")
 * although they are UTC, while values produced by the server clock carry "Z" (e.g. `serverTime`). Always go
 * through {@link asUtc} / {@link toUtcMs} before parsing, never `new Date(iso)` directly.
 */

const ZONE_SUFFIX = /([zZ]|[+-]\d{2}:?\d{2})$/;

/** Returns the ISO string with a "Z" appended when it has no zone designator (null stays null). */
export function asUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return ZONE_SUFFIX.test(iso) ? iso : `${iso}Z`;
}

/** Epoch milliseconds of a server timestamp (NaN-safe: returns null when missing/invalid). */
export function toUtcMs(iso: string | null | undefined): number | null {
  const normalized = asUtc(iso);
  if (!normalized) return null;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

/** "m:ss" (or "h:mm:ss") for a non-negative number of seconds. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** Converts a value of an <input type="datetime-local"> (local time) to ISO UTC, or null when empty. */
export function localInputToUtcIso(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Converts a server timestamp to the value format of <input type="datetime-local"> in local time. */
export function utcIsoToLocalInput(iso: string | null | undefined): string {
  const ms = toUtcMs(iso);
  if (ms === null) return '';
  const d = new Date(ms);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Converts a value of an <input type="date"> (local day) to the ISO UTC instant of local start/end of day. */
export function localDateToUtcIso(value: string, endOfDay = false): string | null {
  if (!value) return null;
  const d = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00'}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
