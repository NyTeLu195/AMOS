import { useMemo, useSyncExternalStore } from 'react';
import { readString, StorageKeys } from '@/lib/storage';
import { getDeviceCredential, onDeviceCredentialChange, type DeviceCredential } from './deviceCredential';

/** Reactive view of this browser's device credential (updates across tabs). */
export function useDeviceCredential(): DeviceCredential | null {
  // The raw string is a stable snapshot; parsing happens in useMemo.
  const raw = useSyncExternalStore(onDeviceCredentialChange, () => readString(localStorage, StorageKeys.device));
  return useMemo(() => (raw ? getDeviceCredential() : null), [raw]);
}
