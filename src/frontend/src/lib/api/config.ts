/** API origin. Empty = same origin (Vite proxy in development, Nginx in production). */
export const apiBase: string = (import.meta.env.VITE_API_BASE ?? '').replace(/\/+$/, '');

export const hubPath = '/hubs/amos';

export const RequestHeaders = {
  deviceId: 'X-Device-Id',
  deviceSecret: 'X-Device-Secret',
  idempotencyKey: 'Idempotency-Key',
  correlationId: 'X-Correlation-Id',
} as const;

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}
