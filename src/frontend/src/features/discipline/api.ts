import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { toApiError } from '@/lib/api/errors';
import type { PagedResult } from '@/lib/api/types';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import type {
  CatalogEntryDto,
  CatalogEntryRequest,
  DisqualificationImpactDto,
  DisqualificationPolicy,
  EvidenceUploadResult,
  IncidentDto,
  IncidentRequest,
  IncidentStatusRequest,
  IncidentUpdateRequest,
  MatchLite,
  MatchLiveLite,
  PenaltyDecisionRequest,
  PenaltyDto,
  PenaltyEditRequest,
  PenaltyRequest,
  RosterEntryLite,
  SeasonLite,
  SeasonTeamLite,
  StaffLite,
  StageLite,
  TournamentLite,
  ViolationDto,
  ViolationRequest,
  ViolationStatus,
} from './types';

/** Typed client + React Query hooks for the Discipline endpoints (DisciplineControllers.cs) and the lookups they need. */

export interface DisciplineFilter {
  seasonId?: string;
  matchId?: string;
  status?: string;
}

export const disciplineKeys = {
  all: ['discipline'] as const,
  incidentsRoot: ['discipline', 'incidents'] as const,
  incidents: (f: DisciplineFilter) => ['discipline', 'incidents', f] as const,
  violationsRoot: ['discipline', 'violations'] as const,
  violations: (f: DisciplineFilter) => ['discipline', 'violations', f] as const,
  penaltiesRoot: ['discipline', 'penalties'] as const,
  penalties: (f: DisciplineFilter) => ['discipline', 'penalties', f] as const,
  catalogRoot: ['discipline', 'catalog'] as const,
  catalog: (tournamentId: string) => ['discipline', 'catalog', tournamentId] as const,
  impact: (seasonId: string, teamId: string, policy: string) => ['discipline', 'impact', seasonId, teamId, policy] as const,
};

/** Lookup keys are shared by the Discipline and Approvals areas (same endpoints, same cache). */
export const lookupKeys = {
  tournaments: ['lookup', 'tournaments'] as const,
  seasons: (tournamentId: string) => ['lookup', 'seasons', tournamentId] as const,
  season: (id: string) => ['lookup', 'season', id] as const,
  stages: (seasonId: string) => ['lookup', 'stages', seasonId] as const,
  seasonTeams: (seasonId: string) => ['lookup', 'season-teams', seasonId] as const,
  roster: (seasonId: string) => ['lookup', 'roster', seasonId] as const,
  matches: (p: { tournamentId?: string; seasonId?: string }) => ['lookup', 'matches', p] as const,
  matchesRoot: ['lookup', 'matches'] as const,
  match: (id: string) => ['lookup', 'match', id] as const,
  matchLive: (id: string) => ['lookup', 'match-live', id] as const,
  staff: ['lookup', 'staff'] as const,
};

export const disciplineApi = {
  // Incidents (§30)
  listIncidents: (f: DisciplineFilter) => api.get<IncidentDto[]>('/api/discipline/incidents', { ...f }),
  createIncident: (body: IncidentRequest) => api.post<IncidentDto>('/api/discipline/incidents', body),
  updateIncident: (id: string, body: IncidentUpdateRequest) => api.put<IncidentDto>(`/api/discipline/incidents/${id}`, body),
  changeIncidentStatus: (id: string, body: IncidentStatusRequest) => api.post<IncidentDto>(`/api/discipline/incidents/${id}/status`, body),

  // Violations (§31.1)
  listViolations: (f: DisciplineFilter) =>
    api.get<ViolationDto[]>('/api/discipline/violations', { seasonId: f.seasonId, matchId: f.matchId }),
  createViolation: (body: ViolationRequest) => api.post<ViolationDto>('/api/discipline/violations', body),
  changeViolationStatus: (id: string, status: ViolationStatus, reason: string) =>
    api.post<ViolationDto>(`/api/discipline/violations/${id}/status`, { status, reason }),

  // Penalties (§31.2–§31.8)
  listPenalties: (f: DisciplineFilter) => api.get<PenaltyDto[]>('/api/discipline/penalties', { ...f }),
  createPenalty: (body: PenaltyRequest) => api.post<PenaltyDto>('/api/discipline/penalties', body),
  approvePenalty: (id: string, body: PenaltyDecisionRequest) => api.post<PenaltyDto>(`/api/discipline/penalties/${id}/approve`, body),
  rejectPenalty: (id: string, body: PenaltyDecisionRequest) => api.post<PenaltyDto>(`/api/discipline/penalties/${id}/reject`, body),
  editPenalty: (id: string, body: PenaltyEditRequest) => api.put<PenaltyDto>(`/api/discipline/penalties/${id}`, body),
  revokePenalty: (id: string, reason: string) => api.post<PenaltyDto>(`/api/discipline/penalties/${id}/revoke`, { reason }),
  disqualificationImpact: (seasonId: string, teamId: string, policy: DisqualificationPolicy) =>
    api.get<DisqualificationImpactDto>('/api/discipline/penalties/disqualification-impact', { seasonId, teamId, policy }),
  catalog: (tournamentId: string) => api.get<CatalogEntryDto[]>(`/api/discipline/penalties/catalog/${tournamentId}`),
  setCatalog: (tournamentId: string, body: CatalogEntryRequest) => api.put(`/api/discipline/penalties/catalog/${tournamentId}`, body),

  // Private evidence files (§44)
  uploadEvidence: (file: File) => api.upload<EvidenceUploadResult>('/api/discipline/evidence', file),
};

/** Read-only lookups from Tournaments / Matches (TournamentControllers.cs, MatchControllers.cs). */
export const lookupApi = {
  tournaments: () => api.get<TournamentLite[]>('/api/tournaments'),
  seasons: (tournamentId: string) => api.get<SeasonLite[]>(`/api/tournaments/${tournamentId}/seasons`),
  season: (id: string) => api.get<SeasonLite>(`/api/seasons/${id}`),
  stages: (seasonId: string) => api.get<StageLite[]>(`/api/seasons/${seasonId}/stages`),
  seasonTeams: (seasonId: string) => api.get<SeasonTeamLite[]>(`/api/seasons/${seasonId}/teams`),
  roster: (seasonId: string) => api.get<RosterEntryLite[]>(`/api/seasons/${seasonId}/roster`),
  matches: (p: { tournamentId?: string; seasonId?: string }) =>
    api.get<PagedResult<MatchLite>>('/api/matches', { tournamentId: p.tournamentId, seasonId: p.seasonId, page: 1, pageSize: 500 }),
  match: (id: string) => api.get<MatchLite>(`/api/matches/${id}`),
  matchLive: (id: string) => api.get<MatchLiveLite>(`/api/matches/${id}/live`),
  /** Staff lookup (Tournaments.View, max 50 per role): resolves reporter / reviewer ids to display names. */
  staff: (role: string) => api.get<StaffLite[]>('/api/admin/users/lookup', { role }),
};

// ------------------------------------------------------------------ Lookup hooks

const LOOKUP_STALE = 60_000;

export function useTournaments(enabled = true) {
  return useQuery({ queryKey: lookupKeys.tournaments, queryFn: lookupApi.tournaments, enabled, staleTime: LOOKUP_STALE });
}

export function useSeasons(tournamentId: string | undefined) {
  return useQuery({
    queryKey: lookupKeys.seasons(tournamentId ?? ''),
    queryFn: () => lookupApi.seasons(tournamentId!),
    enabled: !!tournamentId,
    staleTime: LOOKUP_STALE,
  });
}

export function useSeason(id: string | undefined) {
  return useQuery({ queryKey: lookupKeys.season(id ?? ''), queryFn: () => lookupApi.season(id!), enabled: !!id, staleTime: LOOKUP_STALE });
}

export function useStages(seasonId: string | undefined) {
  return useQuery({
    queryKey: lookupKeys.stages(seasonId ?? ''),
    queryFn: () => lookupApi.stages(seasonId!),
    enabled: !!seasonId,
    staleTime: LOOKUP_STALE,
  });
}

export function useSeasonTeams(seasonId: string | undefined) {
  return useQuery({
    queryKey: lookupKeys.seasonTeams(seasonId ?? ''),
    queryFn: () => lookupApi.seasonTeams(seasonId!),
    enabled: !!seasonId,
    staleTime: LOOKUP_STALE,
  });
}

export function useRoster(seasonId: string | undefined) {
  return useQuery({
    queryKey: lookupKeys.roster(seasonId ?? ''),
    queryFn: () => lookupApi.roster(seasonId!),
    enabled: !!seasonId,
    staleTime: LOOKUP_STALE,
  });
}

export function useMatchList(p: { tournamentId?: string; seasonId?: string }, enabled = true) {
  return useQuery({
    queryKey: lookupKeys.matches(p),
    queryFn: () => lookupApi.matches(p),
    enabled: enabled && !!(p.tournamentId || p.seasonId),
    staleTime: 15_000,
    select: (r) => r.items,
  });
}

export function useMatch(id: string | undefined | null) {
  return useQuery({ queryKey: lookupKeys.match(id ?? ''), queryFn: () => lookupApi.match(id!), enabled: !!id, staleTime: 15_000 });
}

export function useMatchLive(id: string | undefined | null) {
  return useQuery({ queryKey: lookupKeys.matchLive(id ?? ''), queryFn: () => lookupApi.matchLive(id!), enabled: !!id, staleTime: 5_000 });
}

const STAFF_ROLES = ['Referee', 'RefereeLead', 'Admin'];

/** Map of staff user id → display name (Referee, Referee Lead, Admin). Failures are ignored (ids are shown instead). */
export function useStaffNames(enabled = true) {
  return useQuery({
    queryKey: lookupKeys.staff,
    queryFn: async () => {
      const lists = await Promise.all(STAFF_ROLES.map((r) => lookupApi.staff(r).catch(() => null)));
      const map: Record<string, string> = {};
      for (const list of lists) for (const u of list ?? []) map[u.id] = u.displayName || u.userName;
      return map;
    },
    enabled,
    staleTime: 5 * 60_000,
  });
}

// ------------------------------------------------------------------ Discipline hooks

export function useIncidents(f: DisciplineFilter, enabled = true) {
  return useQuery({ queryKey: disciplineKeys.incidents(f), queryFn: () => disciplineApi.listIncidents(f), enabled, placeholderData: keepPreviousData });
}

export function useViolations(f: DisciplineFilter, enabled = true) {
  return useQuery({ queryKey: disciplineKeys.violations(f), queryFn: () => disciplineApi.listViolations(f), enabled, placeholderData: keepPreviousData });
}

export function usePenalties(f: DisciplineFilter, enabled = true) {
  return useQuery({ queryKey: disciplineKeys.penalties(f), queryFn: () => disciplineApi.listPenalties(f), enabled, placeholderData: keepPreviousData });
}

export function useCatalog(tournamentId: string | undefined) {
  return useQuery({
    queryKey: disciplineKeys.catalog(tournamentId ?? ''),
    queryFn: () => disciplineApi.catalog(tournamentId!),
    enabled: !!tournamentId,
  });
}

export function useDisqualificationImpact(seasonId: string | undefined, teamId: string | undefined, policy: DisqualificationPolicy | undefined, enabled: boolean) {
  return useQuery({
    queryKey: disciplineKeys.impact(seasonId ?? '', teamId ?? '', policy ?? ''),
    queryFn: () => disciplineApi.disqualificationImpact(seasonId!, teamId!, policy!),
    enabled: enabled && !!seasonId && !!teamId && !!policy,
  });
}

/**
 * Mutation that invalidates the given query roots on success — and also after a conflict (409) or business-rule
 * rejection (422), which usually means the record changed on another workstation: the list then shows the latest data.
 */
export function useInvalidatingMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>, invalidate: readonly (readonly unknown[])[]) {
  const queryClient = useQueryClient();
  const refresh = () => Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await refresh();
    },
    onError: (error) => {
      const status = toApiError(error).status;
      if (status === 409 || status === 422) void refresh();
    },
  });
}

const REFRESH_CATEGORIES = new Set(['Incident', 'Penalty', 'Approval', 'ResultModification']);

/**
 * Discipline records change from other workstations (Referee requests, Lead decisions). The server notifies the
 * involved staff through `notification.created`; result-affecting penalties also publish `match.resultChanged`.
 * On reconnect every query is invalidated by the RealtimeProvider.
 */
export function useDisciplineRealtime() {
  const queryClient = useQueryClient();
  useRealtimeEvent('notification.created', (data) => {
    const category = (data as { category?: string } | null)?.category;
    if (category && REFRESH_CATEGORIES.has(category)) void queryClient.invalidateQueries({ queryKey: disciplineKeys.all });
  });
  useRealtimeEvent('match.resultChanged', () => {
    void queryClient.invalidateQueries({ queryKey: lookupKeys.matchesRoot });
  });
}
