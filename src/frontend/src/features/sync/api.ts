import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { ConflictResolution, ConflictStatus, LeaseDto, NodeCredentialsDto, SyncConflictDto, SyncStatusDto } from './types';

/** Typed client + React Query hooks for SyncAdminController (/api/sync, DataSync.Manage). */

export const syncKeys = {
  all: ['sync'] as const,
  status: ['sync', 'status'] as const,
  conflictsRoot: ['sync', 'conflicts'] as const,
  conflicts: (status: ConflictStatus, take: number) => ['sync', 'conflicts', status, take] as const,
};

export const syncApi = {
  status: () => api.get<SyncStatusDto>('/api/sync/status'),

  // Local Server
  /** Wakes the sync agent (skips the backoff wait) and returns the status shortly after. */
  run: () => api.post<SyncStatusDto>('/api/sync/run', {}),
  /** Re-downloads all data from Cloud. 409 SYNC_PENDING_CHANGES while local changes are not pushed. */
  snapshot: () => api.post<SyncStatusDto>('/api/sync/snapshot', {}),
  checkout: (tournamentId: string) => api.post<LeaseDto>(`/api/sync/leases/${tournamentId}/checkout`, {}),
  /** Pushes every pending change, then gives the write lease back to Cloud. */
  checkin: (tournamentId: string) => api.post<void>(`/api/sync/leases/${tournamentId}/checkin`, {}),

  // Cloud
  revoke: (tournamentId: string, reason: string) => api.post<void>(`/api/sync/leases/${tournamentId}/revoke`, { reason }),
  createNode: (name: string) => api.post<NodeCredentialsDto>('/api/sync/nodes', { name }),
  rotateKey: (nodeId: string) => api.post<NodeCredentialsDto>(`/api/sync/nodes/${nodeId}/rotate-key`, {}),
  /** Reason is required when deactivating. */
  setActive: (nodeId: string, isActive: boolean, reason: string | null) =>
    api.post<void>(`/api/sync/nodes/${nodeId}/active`, { isActive, reason }),

  // Both
  conflicts: (status: ConflictStatus, take: number) => api.get<SyncConflictDto[]>('/api/sync/conflicts', { status, take }),
  resolve: (id: string, resolution: ConflictResolution, reason: string) =>
    api.post<void>(`/api/sync/conflicts/${id}/resolve`, { resolution, reason }),
};

const STATUS_POLL_MS = 5000;

/** Synchronization status, refreshed every 5 s while the page is open. */
export function useSyncStatus() {
  return useQuery({ queryKey: syncKeys.status, queryFn: syncApi.status, refetchInterval: STATUS_POLL_MS });
}

export function useSyncConflicts(status: ConflictStatus, take = 100, enabled = true) {
  return useQuery({
    queryKey: syncKeys.conflicts(status, take),
    queryFn: () => syncApi.conflicts(status, take),
    placeholderData: keepPreviousData,
    enabled,
    refetchInterval: STATUS_POLL_MS * 2,
  });
}

/** Mutation that refreshes the status and conflict queries afterwards (success or failure). */
export function useSyncMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result) => {
      // run / snapshot return the fresh status.
      if (result && typeof result === 'object' && 'role' in result) queryClient.setQueryData(syncKeys.status, result);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: syncKeys.all });
    },
  });
}
