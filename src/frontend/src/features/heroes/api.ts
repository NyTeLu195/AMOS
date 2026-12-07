import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { apiBase } from '@/lib/api/config';
import type { PagedResult } from '@/lib/api/types';
import type {
  HeroAssetType,
  HeroClassDto,
  HeroDto,
  HeroPositionInput,
  HeroStatus,
  HeroSyncItemResult,
  HeroSyncRunDto,
  HeroSyncRunItemDto,
  SetHeroNamesRequest,
} from './types';
import type { ServerSortParams } from '@/components/ui/tableSort';

/** Typed client + React Query hooks for HeroesControllers.cs (/api/heroes, /api/admin/hero-sync/runs). */

export interface RunListParams extends ServerSortParams {
  page: number;
  pageSize: number;
}

export interface RunItemParams extends ServerSortParams {
  result?: HeroSyncItemResult;
  page: number;
  pageSize: number;
}

export const heroKeys = {
  all: ['heroes'] as const,
  list: ['heroes', 'list'] as const,
  classes: ['heroes', 'classes'] as const,
  detail: (id: string) => ['heroes', 'detail', id] as const,
  syncRoot: ['hero-sync'] as const,
  runs: (p: RunListParams) => ['hero-sync', 'runs', p] as const,
  run: (id: string) => ['hero-sync', 'run', id] as const,
  runItems: (id: string, p: RunItemParams) => ['hero-sync', 'items', id, p] as const,
};

/** Public hero image URL (anonymous, immutable) for <img src>. */
export function heroAssetSrc(url: string | null | undefined): string | undefined {
  return url ? `${apiBase}${url}` : undefined;
}

export const heroesApi = {
  list: () => api.get<HeroDto[]>('/api/heroes'),
  classes: () => api.get<HeroClassDto[]>('/api/heroes/classes'),
  get: (id: string) => api.get<HeroDto>(`/api/heroes/${id}`),
  setNames: (id: string, body: SetHeroNamesRequest) => api.put<HeroDto>(`/api/heroes/${id}/names`, body),
  /** `name: null` returns the default name to synchronization control. */
  setDefaultName: (id: string, name: string | null, reason: string) => api.put<HeroDto>(`/api/heroes/${id}/default-name`, { name, reason }),
  setPositions: (id: string, positions: HeroPositionInput[], reason: string) =>
    api.put<HeroDto>(`/api/heroes/${id}/positions`, { positions, reason }),
  /** Game hero ids of several heroes (import of the game's hero list); an id held by another hero moves. */
  setGameIds: (items: { heroId: string; gameHeroId: number | null }[], reason: string) =>
    api.put<{ changed: number; moved: number }>('/api/heroes/game-ids', { items, reason }),
  /** Reason is mandatory (stored as InactiveReason when deactivating). */
  setStatus: (id: string, status: HeroStatus, reason: string) => api.put<HeroDto>(`/api/heroes/${id}/status`, { status, reason }),
  /** Multipart PUT, field "file" (+ optional "reason"). Image type checked by magic bytes, size limited server-side. */
  uploadAsset: (id: string, type: HeroAssetType, file: File, reason: string) =>
    api.upload<HeroDto>(`/api/heroes/${id}/assets/${type}`, file, reason ? { reason } : undefined, 'file', 'PUT'),
  restoreSyncedAsset: (id: string, type: HeroAssetType, reason: string) =>
    api.post<HeroDto>(`/api/heroes/${id}/assets/${type}/restore-synced`, { reason }),

  startSync: (sourceCode?: string) => api.post<{ runId: string }>('/api/admin/hero-sync/runs', sourceCode ? { sourceCode } : {}),
  listRuns: (p: RunListParams) => api.get<PagedResult<HeroSyncRunDto>>('/api/admin/hero-sync/runs', { page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir }),
  getRun: (id: string) => api.get<HeroSyncRunDto>(`/api/admin/hero-sync/runs/${id}`),
  listRunItems: (id: string, p: RunItemParams) =>
    api.get<PagedResult<HeroSyncRunItemDto>>(`/api/admin/hero-sync/runs/${id}/items`, { result: p.result, page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir }),
};

// ------------------------------------------------------------------ Query hooks

export function useHeroes() {
  return useQuery({ queryKey: heroKeys.list, queryFn: heroesApi.list, staleTime: 60_000 });
}

export function useHeroClasses() {
  return useQuery({ queryKey: heroKeys.classes, queryFn: heroesApi.classes, staleTime: 10 * 60_000 });
}

const POLL_MS = 2000;

export function useSyncRuns(p: RunListParams, enabled = true) {
  return useQuery({
    queryKey: heroKeys.runs(p),
    queryFn: () => heroesApi.listRuns(p),
    placeholderData: keepPreviousData,
    enabled,
    // Poll while a run is in progress; heroSync.completed invalidates on completion.
    refetchInterval: (q) => (q.state.data?.items.some((r) => r.status === 'Running') ? POLL_MS : false),
  });
}

export function useSyncRun(id: string) {
  return useQuery({
    queryKey: heroKeys.run(id),
    queryFn: () => heroesApi.getRun(id),
    refetchInterval: (q) => (q.state.data?.status === 'Running' ? POLL_MS : false),
  });
}

export function useSyncRunItems(id: string, p: RunItemParams, running: boolean) {
  return useQuery({
    queryKey: heroKeys.runItems(id, p),
    queryFn: () => heroesApi.listRunItems(id, p),
    placeholderData: keepPreviousData,
    refetchInterval: running ? POLL_MS * 2 : false,
  });
}

/** Mutation returning the updated hero; writes it into the list cache and invalidates hero queries. */
export function useHeroMutation<TArgs>(fn: (args: TArgs) => Promise<HeroDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (hero) => {
      queryClient.setQueryData<HeroDto[]>(heroKeys.list, (list) => list?.map((h) => (h.id === hero.id ? hero : h)));
      void queryClient.invalidateQueries({ queryKey: heroKeys.all });
    },
  });
}
