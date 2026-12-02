import { readJson, removeKey, StorageKeys, writeJson } from '@/lib/storage';

/**
 * Device credential of this browser (ADR-006): Device ID + random secret issued once by
 * POST /api/admin/devices. Stored in localStorage and sent as X-Device-Id / X-Device-Secret on login.
 * It is NOT a hardware identity: anyone with access to this browser profile can copy it.
 */
export interface DeviceCredential {
  deviceId: string;
  deviceSecret: string;
  code: string;
  name: string;
  storedAt: string;
}

const listeners = new Set<() => void>();

export function getDeviceCredential(): DeviceCredential | null {
  const value = readJson<DeviceCredential>(localStorage, StorageKeys.device);
  if (!value || typeof value.deviceId !== 'string' || typeof value.deviceSecret !== 'string') return null;
  return value;
}

export function saveDeviceCredential(credential: Omit<DeviceCredential, 'storedAt'>): void {
  writeJson(localStorage, StorageKeys.device, { ...credential, storedAt: new Date().toISOString() });
  listeners.forEach((l) => l());
}

export function clearDeviceCredential(): void {
  removeKey(localStorage, StorageKeys.device);
  listeners.forEach((l) => l());
}

export function onDeviceCredentialChange(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === StorageKeys.device) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}
