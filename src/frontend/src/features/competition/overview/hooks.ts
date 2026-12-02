import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { MatchEvents, matchesApi, useMatchEvents, type MatchEventName, type MatchSummaryDto } from '@/features/matches';
import { useEffectiveSettings } from '@/features/tournaments/api';
import { useCompetitionRealtime } from '../api';

/** Refresh interval of every overview query while the page is visible (TanStack pauses it in background tabs). */
export const OVERVIEW_POLL_MS = 30_000;

const PAGE_SIZE = 500;

export const overviewKeys = {
  /** Under ['matches', 'list'] so every schedule invalidation (match events, competition events) refreshes it. */
  seasonMatches: (seasonId: string) => ['matches', 'list', 'season-overview', seasonId] as const,
};

/** Every match of a season (GET /api/matches?seasonId=, all pages of 500). */
export function useSeasonMatches(seasonId: string | undefined) {
  return useQuery({
    queryKey: overviewKeys.seasonMatches(seasonId ?? ''),
    enabled: !!seasonId,
    refetchInterval: OVERVIEW_POLL_MS,
    queryFn: async (): Promise<MatchSummaryDto[]> => {
      const items: MatchSummaryDto[] = [];
      for (let page = 1; ; page++) {
        const r = await matchesApi.list({ seasonId, page, pageSize: PAGE_SIZE });
        items.push(...r.items);
        if (r.items.length < PAGE_SIZE || items.length >= r.totalCount) break;
      }
      return items;
    },
  });
}

/** Match lifecycle events that change what the overview shows (scores, status, schedule). */
const MATCH_EVENTS: readonly MatchEventName[] = [
  MatchEvents.Scheduled,
  MatchEvents.Updated,
  MatchEvents.Prepared,
  MatchEvents.Started,
  MatchEvents.GameStarted,
  MatchEvents.GameEnded,
  MatchEvents.ResultChanged,
  MatchEvents.PendingFinalization,
  MatchEvents.Completed,
  MatchEvents.SnapshotInvalidated,
  MatchEvents.SyncApplied,
];

/**
 * Live updates of the overview: match result / status events refresh the season matches; competition events
 * (standings.*, bracket.updated, competition.scheduleGenerated) refresh standings, brackets and matches.
 */
export function useOverviewRealtime(seasonId: string | undefined) {
  const queryClient = useQueryClient();
  useCompetitionRealtime();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const refresh = useCallback(() => {
    if (timer.current || !seasonId) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void queryClient.invalidateQueries({ queryKey: overviewKeys.seasonMatches(seasonId) });
      void queryClient.invalidateQueries({ queryKey: ['competition'] });
    }, 300);
  }, [queryClient, seasonId]);
  useMatchEvents(null, refresh, MATCH_EVENTS, !!seasonId);
}

/** Effective Best Of of a stage (season → stage configuration; season only without a stage), null while unknown. */
export function useStageBestOf(seasonId: string | undefined, stageId: string | undefined): number | null {
  const effective = useEffectiveSettings(seasonId, stageId, !!seasonId);
  return effective.data?.bestOf ?? null;
}
