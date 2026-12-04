import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api/client';
import type { MatchSettings, SettingsOverride } from './settings/types';
import type {
  GroupDto,
  GroupRequest,
  HeroCatalogItem,
  PlayerRosterRow,
  RefereeDto,
  RosterAddRequest,
  RosterEntryDto,
  RosterUpdateRequest,
  SeasonDto,
  SeasonRequest,
  SeasonTeamDto,
  StageDto,
  StageRequest,
  TournamentDto,
  TournamentHeroDto,
  TournamentRequest,
  ReportSettingsRequest,
} from './types';

/** Typed client + React Query hooks for tournaments, seasons, stages, groups, rosters and settings. */

export const tournamentKeys = {
  all: ['tournaments'] as const,
  list: ['tournaments', 'list'] as const,
  tournament: (id: string) => ['tournaments', 'tournament', id] as const,
  seasons: (tournamentId: string) => ['tournaments', 'seasons', tournamentId] as const,
  referees: (tournamentId: string) => ['tournaments', 'referees', tournamentId] as const,
  heroes: (tournamentId: string) => ['tournaments', 'heroes', tournamentId] as const,
  season: (id: string) => ['tournaments', 'season', id] as const,
  seasonTeams: (seasonId: string) => ['tournaments', 'season-teams', seasonId] as const,
  stages: (seasonId: string) => ['tournaments', 'stages', seasonId] as const,
  groups: (stageId: string) => ['tournaments', 'groups', stageId] as const,
  roster: (seasonId: string, teamId: string | undefined, includeRemoved: boolean) =>
    ['tournaments', 'roster', seasonId, teamId ?? '', includeRemoved] as const,
  effective: (seasonId: string, stageId: string | undefined) => ['tournaments', 'effective', seasonId, stageId ?? ''] as const,
  systemDefault: ['tournaments', 'system-default'] as const,
  playerRosters: (playerId: string) => ['tournaments', 'player-rosters', playerId] as const,
  heroCatalog: ['tournaments', 'hero-catalog'] as const,
};

export const tournamentsApi = {
  list: () => api.get<TournamentDto[]>('/api/tournaments'),
  get: (id: string) => api.get<TournamentDto>(`/api/tournaments/${id}`),
  create: (body: TournamentRequest) => api.post<TournamentDto>('/api/tournaments', body),
  update: (id: string, body: TournamentRequest) => api.put<TournamentDto>(`/api/tournaments/${id}`, body),
  uploadLogo: (id: string, file: File) => api.upload<{ logoPath: string }>(`/api/tournaments/${id}/logo`, file),
  /** Match reports (ADR-048): header image and texts. */
  uploadReportLogo: (id: string, file: File) => api.upload<{ reportLogoPath: string }>(`/api/tournaments/${id}/report-logo`, file),
  removeReportLogo: (id: string) => api.delete(`/api/tournaments/${id}/report-logo`),
  setReportSettings: (id: string, body: ReportSettingsRequest) => api.put<TournamentDto>(`/api/tournaments/${id}/report-settings`, body),

  seasons: (tournamentId: string) => api.get<SeasonDto[]>(`/api/tournaments/${tournamentId}/seasons`),
  createSeason: (tournamentId: string, body: SeasonRequest) => api.post<SeasonDto>(`/api/tournaments/${tournamentId}/seasons`, body),

  referees: (tournamentId: string) => api.get<RefereeDto[]>(`/api/tournaments/${tournamentId}/referees`),
  assignReferee: (tournamentId: string, userId: string) => api.post(`/api/tournaments/${tournamentId}/referees`, { userId }),
  unassignReferee: (tournamentId: string, userId: string, reason: string) =>
    api.post(`/api/tournaments/${tournamentId}/referees/${userId}/unassign`, { reason }),

  heroes: (tournamentId: string) => api.get<TournamentHeroDto[]>(`/api/tournaments/${tournamentId}/heroes`),
  setHeroes: (tournamentId: string, heroIds: string[], enabled: boolean, reason: string) =>
    api.put(`/api/tournaments/${tournamentId}/heroes`, { heroIds, enabled, reason }),

  season: (id: string) => api.get<SeasonDto>(`/api/seasons/${id}`),
  updateSeason: (id: string, body: SeasonRequest) => api.put<SeasonDto>(`/api/seasons/${id}`, body),
  updateSeasonSettings: (id: string, settings: SettingsOverride | null, reason: string) =>
    api.put<SeasonDto>(`/api/seasons/${id}/settings`, { settings, reason }),
  /** Resolved Match > Stage > Season > System Default (+ tournament-disabled heroes) without a match override. */
  effectiveSettings: (seasonId: string, stageId?: string) => api.get<MatchSettings>(`/api/seasons/${seasonId}/effective-settings`, { stageId }),

  seasonTeams: (seasonId: string) => api.get<SeasonTeamDto[]>(`/api/seasons/${seasonId}/teams`),
  addSeasonTeam: (seasonId: string, teamId: string, seed: number | null) => api.post(`/api/seasons/${seasonId}/teams`, { teamId, seed }),
  setSeed: (seasonId: string, teamId: string, seed: number | null) => api.put(`/api/seasons/${seasonId}/teams/${teamId}/seed`, { seed }),
  removeSeasonTeam: (seasonId: string, teamId: string, reason: string) => api.post(`/api/seasons/${seasonId}/teams/${teamId}/remove`, { reason }),

  stages: (seasonId: string) => api.get<StageDto[]>(`/api/seasons/${seasonId}/stages`),
  createStage: (seasonId: string, body: StageRequest) => api.post<StageDto>(`/api/seasons/${seasonId}/stages`, body),
  updateStage: (id: string, body: StageRequest) => api.put<StageDto>(`/api/stages/${id}`, body),
  updateStageSettings: (id: string, settings: SettingsOverride | null, reason: string) =>
    api.put<StageDto>(`/api/stages/${id}/settings`, { settings, reason }),
  groups: (stageId: string) => api.get<GroupDto[]>(`/api/stages/${stageId}/groups`),
  createGroup: (stageId: string, body: GroupRequest) => api.post<GroupDto>(`/api/stages/${stageId}/groups`, body),
  setGroupTeams: (groupId: string, teamIds: string[], reason: string) => api.put(`/api/stages/groups/${groupId}/teams`, { teamIds, reason }),

  roster: (seasonId: string, teamId?: string, includeRemoved = false) =>
    api.get<RosterEntryDto[]>(`/api/seasons/${seasonId}/roster`, { teamId, includeRemoved }),
  addRoster: (seasonId: string, body: RosterAddRequest) => api.post<RosterEntryDto>(`/api/seasons/${seasonId}/roster`, body),
  updateRoster: (seasonId: string, entryId: string, body: RosterUpdateRequest) => api.put(`/api/seasons/${seasonId}/roster/${entryId}`, body),
  removeRoster: (seasonId: string, entryId: string, reason: string) => api.post(`/api/seasons/${seasonId}/roster/${entryId}/remove`, { reason }),

  systemDefault: () => api.get<MatchSettings>('/api/settings/system-default'),
  updateSystemDefault: (settings: MatchSettings, reason: string) => api.put<MatchSettings>('/api/settings/system-default', { settings, reason }),

  /** Heroes module catalog (GET /api/heroes, Heroes.View). */
  heroCatalog: () => api.get<HeroCatalogItem[]>('/api/heroes'),
};

// ------------------------------------------------------------------ Query hooks

export function useTournaments() {
  return useQuery({ queryKey: tournamentKeys.list, queryFn: tournamentsApi.list });
}

export function useTournament(id: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.tournament(id ?? ''), queryFn: () => tournamentsApi.get(id!), enabled: !!id });
}

export function useSeasons(tournamentId: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.seasons(tournamentId ?? ''), queryFn: () => tournamentsApi.seasons(tournamentId!), enabled: !!tournamentId });
}

export function useReferees(tournamentId: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.referees(tournamentId ?? ''), queryFn: () => tournamentsApi.referees(tournamentId!), enabled: !!tournamentId });
}

export function useTournamentHeroes(tournamentId: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.heroes(tournamentId ?? ''), queryFn: () => tournamentsApi.heroes(tournamentId!), enabled: !!tournamentId });
}

export function useSeason(id: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.season(id ?? ''), queryFn: () => tournamentsApi.season(id!), enabled: !!id });
}

export function useSeasonTeams(seasonId: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.seasonTeams(seasonId ?? ''), queryFn: () => tournamentsApi.seasonTeams(seasonId!), enabled: !!seasonId });
}

export function useStages(seasonId: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.stages(seasonId ?? ''), queryFn: () => tournamentsApi.stages(seasonId!), enabled: !!seasonId });
}

export function useGroups(stageId: string | undefined) {
  return useQuery({ queryKey: tournamentKeys.groups(stageId ?? ''), queryFn: () => tournamentsApi.groups(stageId!), enabled: !!stageId });
}

export function useRoster(seasonId: string | undefined, teamId: string | undefined, includeRemoved: boolean) {
  return useQuery({
    queryKey: tournamentKeys.roster(seasonId ?? '', teamId, includeRemoved),
    queryFn: () => tournamentsApi.roster(seasonId!, teamId, includeRemoved),
    enabled: !!seasonId,
  });
}

/** Effective settings preview (season level when stageId is undefined). */
export function useEffectiveSettings(seasonId: string | undefined, stageId?: string, enabled = true) {
  return useQuery({
    queryKey: tournamentKeys.effective(seasonId ?? '', stageId),
    queryFn: () => tournamentsApi.effectiveSettings(seasonId!, stageId),
    enabled: !!seasonId && enabled,
  });
}

export function useSystemDefault(enabled = true) {
  return useQuery({ queryKey: tournamentKeys.systemDefault, queryFn: tournamentsApi.systemDefault, enabled });
}

export function useHeroCatalog(enabled = true) {
  return useQuery({ queryKey: tournamentKeys.heroCatalog, queryFn: tournamentsApi.heroCatalog, enabled, staleTime: 5 * 60_000 });
}

/** Hero id → localized display name + avatar (falls back to the default name). */
export function useHeroLookup(catalog: HeroCatalogItem[] | undefined) {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const map = new Map<string, { name: string; avatarUrl: string | null; code: string; status: string }>();
    for (const h of catalog ?? []) {
      const local = h.localizedNames?.find((n) => n.languageCode === i18n.language)?.name;
      map.set(h.id, { name: local || h.defaultName, avatarUrl: h.avatarUrl, code: h.code, status: h.status });
    }
    return map;
  }, [catalog, i18n.language]);
}

/**
 * Season rosters of one player across every tournament/season visible to the user.
 * There is no per-player roster endpoint yet, so this walks tournaments → seasons → rosters.
 */
export function usePlayerRosters(playerId: string | undefined) {
  return useQuery({
    queryKey: tournamentKeys.playerRosters(playerId ?? ''),
    enabled: !!playerId,
    queryFn: async (): Promise<PlayerRosterRow[]> => {
      const tournaments = await tournamentsApi.list();
      const seasons = (await Promise.all(tournaments.map(async (t) => (await tournamentsApi.seasons(t.id)).map((s) => ({ s, t }))))).flat();
      const rows = await Promise.all(
        seasons.map(async ({ s, t }) => {
          const mine = (await tournamentsApi.roster(s.id, undefined, true)).filter((r) => r.playerId === playerId);
          if (mine.length === 0) return [];
          const teams = await tournamentsApi.seasonTeams(s.id);
          return mine.map((r) => ({
            ...r,
            seasonName: s.name,
            tournamentId: t.id,
            tournamentName: t.name,
            teamShortName: teams.find((x) => x.teamId === r.teamId)?.shortName ?? null,
          }));
        }),
      );
      return rows.flat().sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    },
  });
}
