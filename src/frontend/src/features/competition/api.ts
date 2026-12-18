import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { api } from '@/lib/api/client';
import { isApiError } from '@/lib/api/errors';
import { Permissions } from '@/lib/auth/permissions';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import type {
  BracketDto,
  BracketEntriesRequest,
  BracketFormat,
  BracketLayoutRequest,
  BracketNodeScheduleRequest,
  PendingBracketMatchDto,
  BracketNodeTeamsRequest,
  BracketRequest,
  GroupDrawApplyRequest,
  GroupDrawPreviewDto,
  GroupDrawPreviewRequest,
  ManualRankingRequest,
  PointAdjustmentDto,
  PointAdjustmentRequest,
  PublicationDto,
  PublishStandingsRequest,
  QualificationRequest,
  RankingChangeResult,
  RestoreAutomaticRankRequest,
  RestoreQualificationRequest,
  RoundRobinRequest,
  ScheduleApplyResult,
  SchedulePreviewDto,
  StageCompetitionSettingsDto,
  StageCompetitionSettingsRequest,
  StandingsScope,
  StandingsTableDto,
  SwissApplyRequest,
  SwissPreviewDto,
  SwissPreviewRequest,
  TieBreakMatchRequest,
} from './types';

/** Typed client + React Query hooks for the Competition module (CompetitionControllers.cs). */

export const competitionKeys = {
  all: ['competition'] as const,
  standings: (scope: StandingsScope) => ['competition', 'standings', scope.seasonId, scope.stageId ?? '', scope.groupId ?? ''] as const,
  publications: (tableId: string) => ['competition', 'publications', tableId] as const,
  adjustments: (seasonId: string) => ['competition', 'adjustments', seasonId] as const,
  stageSettings: (stageId: string) => ['competition', 'stage-settings', stageId] as const,
  bracket: (stageId: string) => ['competition', 'bracket', stageId] as const,
};

const S = '/api/competition/standings';
const C = '/api/competition';

export const competitionApi = {
  // standings (§32–§34)
  standings: (scope: StandingsScope) =>
    api.get<StandingsTableDto>(S, { seasonId: scope.seasonId, stageId: scope.stageId, groupId: scope.groupId }),
  table: (tableId: string) => api.get<StandingsTableDto>(`${S}/${tableId}`),
  recalculate: (scope: StandingsScope) => api.post<StandingsTableDto>(`${S}/recalculate`, scope),
  setManualRanks: (tableId: string, body: ManualRankingRequest) => api.put<RankingChangeResult>(`${S}/${tableId}/manual-ranks`, body),
  restoreAutomaticRank: (tableId: string, body: RestoreAutomaticRankRequest) =>
    api.post<RankingChangeResult>(`${S}/${tableId}/restore-automatic-rank`, body),
  publish: (tableId: string, body: PublishStandingsRequest) => api.post<StandingsTableDto>(`${S}/${tableId}/publish`, body),
  publications: (tableId: string) => api.get<PublicationDto[]>(`${S}/${tableId}/publications`),
  publication: (tableId: string, version: number) => api.get<PublicationDto>(`${S}/${tableId}/publications/${version}`),
  setQualification: (tableId: string, body: QualificationRequest) => api.put<StandingsTableDto>(`${S}/${tableId}/qualification`, body),
  restoreQualification: (tableId: string, body: RestoreQualificationRequest) =>
    api.post<StandingsTableDto>(`${S}/${tableId}/qualification/restore-automatic`, body),
  createTieBreakMatch: (tableId: string, body: TieBreakMatchRequest) => api.post<{ matchId: string }>(`${S}/${tableId}/tie-break-matches`, body),

  // ranking point adjustments + stage settings
  adjustments: (seasonId: string) => api.get<PointAdjustmentDto[]>(`${C}/seasons/${seasonId}/point-adjustments`),
  createAdjustment: (seasonId: string, body: PointAdjustmentRequest) => api.post<PointAdjustmentDto>(`${C}/seasons/${seasonId}/point-adjustments`, body),
  revokeAdjustment: (id: string, reason: string) => api.post<PointAdjustmentDto>(`${C}/point-adjustments/${id}/revoke`, { reason }),
  stageSettings: (stageId: string) => api.get<StageCompetitionSettingsDto>(`${C}/stages/${stageId}/settings`),
  updateStageSettings: (stageId: string, body: StageCompetitionSettingsRequest) =>
    api.put<StageCompetitionSettingsDto>(`${C}/stages/${stageId}/settings`, body),

  // engine (§8): preview never saves
  previewGroupDraw: (stageId: string, body: GroupDrawPreviewRequest) => api.post<GroupDrawPreviewDto>(`${C}/stages/${stageId}/group-draw/preview`, body),
  applyGroupDraw: (stageId: string, body: GroupDrawApplyRequest) => api.post(`${C}/stages/${stageId}/group-draw/apply`, body),
  previewRoundRobin: (stageId: string, body: RoundRobinRequest) => api.post<SchedulePreviewDto>(`${C}/stages/${stageId}/round-robin/preview`, body),
  applyRoundRobin: (stageId: string, body: RoundRobinRequest) => api.post<ScheduleApplyResult>(`${C}/stages/${stageId}/round-robin/apply`, body),
  previewSwiss: (stageId: string, body: SwissPreviewRequest) => api.post<SwissPreviewDto>(`${C}/stages/${stageId}/swiss/preview`, body),
  applySwiss: (stageId: string, body: SwissApplyRequest) => api.post<ScheduleApplyResult>(`${C}/stages/${stageId}/swiss/apply`, body),

  // brackets
  bracket: (stageId: string) => api.get<BracketDto>(`${C}/stages/${stageId}/bracket`),
  previewBracket: (stageId: string, body: BracketRequest) => api.post<BracketDto>(`${C}/stages/${stageId}/bracket/preview`, body),
  applyBracket: (stageId: string, body: BracketRequest) => api.post<BracketDto>(`${C}/stages/${stageId}/bracket/apply`, body),
  bracketTemplate: (stageId: string, format: BracketFormat, teamCount: number) =>
    api.post<BracketDto>(`${C}/stages/${stageId}/bracket/template`, { format, teamCount }),
  saveBracketLayout: (stageId: string, body: BracketLayoutRequest) => api.put<BracketDto>(`${C}/stages/${stageId}/bracket/layout`, body),
  setBracketEntries: (stageId: string, body: BracketEntriesRequest) => api.post<BracketDto>(`${C}/stages/${stageId}/bracket/entries`, body),
  progressBracket: (stageId: string, reason: string | null) => api.post<BracketDto>(`${C}/stages/${stageId}/bracket/progress`, { reason }),
  setNodeTeams: (nodeId: string, body: BracketNodeTeamsRequest) => api.put<BracketDto>(`${C}/bracket-nodes/${nodeId}/teams`, body),
  setNodeSchedule: (nodeId: string, body: BracketNodeScheduleRequest) => api.put<BracketDto>(`${C}/bracket-nodes/${nodeId}/schedule`, body),
  pendingBracketMatches: (tournamentId?: string) => api.get<PendingBracketMatchDto[]>(`${C}/bracket-pending`, { tournamentId }),
  createNodeMatch: (nodeId: string, reason: string | null) => api.post<BracketDto>(`${C}/bracket-nodes/${nodeId}/match`, { reason }),
};

// ------------------------------------------------------------------ query hooks

/** Optional polling of read-only views (e.g. the season overview): interval in ms, paused while the tab is hidden. */
export interface PollOptions {
  refetchInterval?: number | false;
}

export function useStandings(scope: StandingsScope | null, opts: PollOptions = {}) {
  return useQuery({
    queryKey: scope ? competitionKeys.standings(scope) : ['competition', 'standings', 'none'],
    queryFn: () => competitionApi.standings(scope!),
    enabled: !!scope,
    placeholderData: keepPreviousData,
    refetchInterval: opts.refetchInterval,
  });
}

export function usePublications(tableId: string | null | undefined) {
  return useQuery({
    queryKey: competitionKeys.publications(tableId ?? ''),
    queryFn: () => competitionApi.publications(tableId!),
    enabled: !!tableId,
  });
}

export function useAdjustments(seasonId: string | undefined) {
  return useQuery({
    queryKey: competitionKeys.adjustments(seasonId ?? ''),
    queryFn: () => competitionApi.adjustments(seasonId!),
    enabled: !!seasonId,
  });
}

export function useStageCompetitionSettings(stageId: string | undefined, opts: PollOptions = {}) {
  return useQuery({
    queryKey: competitionKeys.stageSettings(stageId ?? ''),
    queryFn: () => competitionApi.stageSettings(stageId!),
    enabled: !!stageId,
    refetchInterval: opts.refetchInterval,
  });
}

/** Bracket of a stage; `null` when no bracket has been generated yet (404 BRACKET_NOT_FOUND). */
export function useBracket(stageId: string | undefined, opts: PollOptions = {}) {
  return useQuery({
    queryKey: competitionKeys.bracket(stageId ?? ''),
    queryFn: async (): Promise<BracketDto | null> => {
      try {
        return await competitionApi.bracket(stageId!);
      } catch (e) {
        if (isApiError(e) && e.code === 'BRACKET_NOT_FOUND') return null;
        throw e;
      }
    },
    enabled: !!stageId,
    refetchInterval: opts.refetchInterval,
  });
}

/** Mutation that invalidates every competition query (and optionally more roots) once it settles successfully. */
export function useCompetitionMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>, extra: readonly (readonly unknown[])[] = []) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all([competitionKeys.all, ...extra].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
}

/**
 * Bracket matches not created yet ("SGP vs TBD"), shown under the upcoming match lists. Keyed under ['matches'] so
 * match refreshes reload it; bracket changes reload it too.
 */
export function usePendingBracketMatches(tournamentId?: string, enabled = true) {
  const queryClient = useQueryClient();
  useRealtimeEvent('bracket.updated', () => void queryClient.invalidateQueries({ queryKey: ['matches', 'bracket-pending'] }));
  return useQuery({
    queryKey: ['matches', 'bracket-pending', tournamentId ?? ''],
    queryFn: () => competitionApi.pendingBracketMatches(tournamentId),
    enabled,
  });
}

// ------------------------------------------------------------------ realtime

const REFRESH_EVENTS = [
  'standings.updated',
  'standings.published',
  'standings.pendingTieBreak',
  'standings.calculatedRankChanged',
  'bracket.updated',
  'bracket.warning',
  'competition.scheduleGenerated',
] as const;

/**
 * Subscribes to the Competition realtime events (competition-engine.md) and invalidates the competition
 * queries (debounced). Leads/Admins also get a toast for pending tie-breaks, calculated-rank changes and
 * bracket warnings. Reconnects are handled by the RealtimeProvider (all queries are invalidated).
 */
export function useCompetitionRealtime(opts: { notify?: boolean } = {}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const timer = useRef<number | null>(null);
  const canAct = hasPermission(Permissions.CompetitionManage) || hasPermission(Permissions.StandingsManualRank);

  const refresh = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void queryClient.invalidateQueries({ queryKey: competitionKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
    }, 150);
  };

  useRealtimeEvent(REFRESH_EVENTS[0], refresh);
  useRealtimeEvent(REFRESH_EVENTS[1], refresh);
  useRealtimeEvent(REFRESH_EVENTS[2], () => {
    refresh();
    if (opts.notify && canAct) toast.warning(t('competition.realtime.pendingTieBreak'));
  });
  useRealtimeEvent(REFRESH_EVENTS[3], () => {
    refresh();
    if (opts.notify && canAct) toast.info(t('competition.realtime.calculatedRankChanged'));
  });
  useRealtimeEvent(REFRESH_EVENTS[4], refresh);
  useRealtimeEvent(REFRESH_EVENTS[5], () => {
    refresh();
    if (opts.notify && canAct) toast.warning(t('competition.realtime.bracketWarning'));
  });
  useRealtimeEvent(REFRESH_EVENTS[6], () => {
    refresh();
    void queryClient.invalidateQueries({ queryKey: ['tournaments'] });
  });
}
