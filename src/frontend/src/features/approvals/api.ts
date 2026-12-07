import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { disciplineKeys, lookupKeys, useInvalidatingMutation } from '@/features/discipline/api';
import { api } from '@/lib/api/client';
import type { PagedResult } from '@/lib/api/types';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import type { ChangeRequestDto, CreateChangeRequest, HeroLite } from './types';
import type { ServerSortParams } from '@/components/ui/tableSort';

/** Typed client + React Query hooks for /api/change-requests (§28). */

export interface ChangeRequestListParams extends ServerSortParams {
  status?: string;
  matchId?: string;
  page: number;
  pageSize: number;
}

export const approvalKeys = {
  all: ['approvals'] as const,
  list: (p: ChangeRequestListParams) => ['approvals', 'list', p] as const,
  listRoot: ['approvals', 'list'] as const,
  pendingCount: ['approvals', 'pending-count'] as const,
  heroes: ['lookup', 'heroes'] as const,
};

export const approvalsApi = {
  list: (p: ChangeRequestListParams) =>
    api.get<PagedResult<ChangeRequestDto>>('/api/change-requests', { status: p.status, matchId: p.matchId, page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir }),
  /** Referee (ChangeRequests.Create): creates a Pending request. */
  create: (body: CreateChangeRequest) => api.post<ChangeRequestDto>('/api/change-requests', body),
  /** Referee Lead / Admin (Matches.DirectEdit): applied immediately, reason mandatory. */
  direct: (body: CreateChangeRequest) => api.post<ChangeRequestDto>('/api/change-requests/direct', body),
  approve: (id: string, notes: string | null) => api.post<ChangeRequestDto>(`/api/change-requests/${id}/approve`, { notes }),
  reject: (id: string, notes: string) => api.post<ChangeRequestDto>(`/api/change-requests/${id}/reject`, { notes }),
  cancel: (id: string) => api.post<ChangeRequestDto>(`/api/change-requests/${id}/cancel`),
  heroes: () => api.get<HeroLite[]>('/api/heroes'),
};

export function useChangeRequests(p: ChangeRequestListParams) {
  return useQuery({ queryKey: approvalKeys.list(p), queryFn: () => approvalsApi.list(p), placeholderData: keepPreviousData });
}

export function usePendingCount(enabled: boolean) {
  return useQuery({
    queryKey: approvalKeys.pendingCount,
    queryFn: () => approvalsApi.list({ status: 'Pending', page: 1, pageSize: 1 }),
    enabled,
    select: (r) => r.totalCount,
  });
}

export function useHeroes(enabled = true) {
  return useQuery({ queryKey: approvalKeys.heroes, queryFn: approvalsApi.heroes, enabled, staleTime: 10 * 60_000 });
}

/** Hero id → localized name. */
export function useHeroNames(enabled = true) {
  const { i18n } = useTranslation();
  const heroes = useHeroes(enabled);
  const map = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of heroes.data ?? []) {
      m.set(h.id, h.localizedNames.find((n) => n.languageCode === i18n.language)?.name ?? h.defaultName);
    }
    return m;
  }, [heroes.data, i18n.language]);
  return { heroes: heroes.data, name: useCallback((id: string | null | undefined) => (id ? (map.get(id) ?? id.slice(0, 8)) : ''), [map]) };
}

/** Invalidated after any change request mutation: the request lists, plus match / discipline data an apply may change. */
export const CHANGE_REQUEST_INVALIDATE = [approvalKeys.all, lookupKeys.matchesRoot, ['lookup', 'match'], ['lookup', 'match-live'], disciplineKeys.penaltiesRoot] as const;

export function useChangeRequestMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  return useInvalidatingMutation(fn, CHANGE_REQUEST_INVALIDATE);
}

/** New / reviewed requests are pushed to reviewers and requesters as `notification.created` (category Approval). */
export function useApprovalsRealtime() {
  const queryClient = useQueryClient();
  useRealtimeEvent('notification.created', (data) => {
    const category = (data as { category?: string } | null)?.category;
    if (category === 'Approval' || category === 'ResultModification') void queryClient.invalidateQueries({ queryKey: approvalKeys.all });
  });
}
