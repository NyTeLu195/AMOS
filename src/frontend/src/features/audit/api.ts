import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { PagedResult } from '@/lib/api/types';
import type { ServerSortParams } from '@/components/ui/tableSort';

/** Typed client + hooks for the read-only Audit Log (Amos.Host/Infrastructure/AuditController.cs, §42). */

/** Amos.BuildingBlocks/Auditing/AuditLog.cs */
export interface AuditLogDto {
  id: number;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  tournamentId: string | null;
  matchId: string | null;
  gameId: string | null;
  /** JSON (camelCase) or plain string. */
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  /** UTC, serialized without zone designator. */
  timestamp: string;
  sessionId: string | null;
  deviceId: string | null;
  ipAddress: string | null;
  correlationId: string | null;
}

export interface AuditQuery extends ServerSortParams {
  /** Prefix match ("Match." matches Match.Start, Match.ForceStart…). */
  action?: string;
  entityType?: string;
  entityId?: string;
  actorUserId?: string;
  tournamentId?: string;
  matchId?: string;
  /** ISO UTC, inclusive. */
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

export const auditKeys = {
  all: ['audit'] as const,
  list: (q: AuditQuery) => ['audit', 'list', q] as const,
  actions: ['audit', 'actions'] as const,
};

export const auditApi = {
  list: (q: AuditQuery) => api.get<PagedResult<AuditLogDto>>('/api/audit', { ...q }),
  actions: () => api.get<string[]>('/api/audit/actions'),
};

export function useAuditLogs(q: AuditQuery) {
  return useQuery({ queryKey: auditKeys.list(q), queryFn: () => auditApi.list(q), placeholderData: keepPreviousData });
}

export function useAuditActions() {
  return useQuery({ queryKey: auditKeys.actions, queryFn: auditApi.actions, staleTime: 60 * 60_000 });
}
