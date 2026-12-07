import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { Guid } from '@/lib/api/types';
import { realtime } from '@/lib/realtime/realtimeClient';
import type { LineupEntry } from '@/features/matches/types';
import {
  PREMATCH_CHANGED,
  type CopyItemsResult,
  type CopySource,
  type ItemDto,
  type ItemRequestBody,
  type MatchItems,
  type PreMatchChangedPayload,
  type ReviewMatch,
  type SeasonVenues,
  type SeasonVenuesRequest,
  type SubmittedLineups,
  type TeamPortalMatch,
  type TeamPortalOverview,
  type Venue,
  type VenueArea,
  type VenueAreaRequest,
  type VenueRequest,
} from './types';

const enc = encodeURIComponent;

/** Team side (Team.Participate): /api/team-portal. */
export const teamPortalApi = {
  overview: () => api.get<TeamPortalOverview>('/api/team-portal'),
  match: (id: Guid) => api.get<TeamPortalMatch>(`/api/team-portal/matches/${enc(id)}`),
  submitLineup: (id: Guid, lineup: LineupEntry[]) => api.put(`/api/team-portal/matches/${enc(id)}/lineup`, { lineup }),
  createItem: (matchId: Guid, body: ItemRequestBody) => api.post<ItemDto>(`/api/team-portal/matches/${enc(matchId)}/items`, body),
  updateItem: (itemId: Guid, body: ItemRequestBody) => api.put<ItemDto>(`/api/team-portal/items/${enc(itemId)}`, body),
  submitItems: (matchId: Guid, itemIds: Guid[]) => api.post(`/api/team-portal/matches/${enc(matchId)}/items/submit`, { itemIds }),
  cancelItem: (itemId: Guid, reason: string | null) => api.post(`/api/team-portal/items/${enc(itemId)}/cancel`, { reason }),
  deleteDraft: (itemId: Guid) => api.delete(`/api/team-portal/items/${enc(itemId)}`),
  copySources: (matchId: Guid) => api.get<CopySource[]>(`/api/team-portal/matches/${enc(matchId)}/items/copy-sources`),
  copyItems: (matchId: Guid, sourceMatchId: Guid, itemIds: Guid[]) =>
    api.post<CopyItemsResult>(`/api/team-portal/matches/${enc(matchId)}/items/copy`, { sourceMatchId, itemIds }),
  uploadImage: (file: File | Blob) => api.upload<{ path: string }>('/api/team-portal/item-images', file),
};

/** Staff side: /api/item-review (review needs Items.Review; viewing Items.Review or Matches.Operate). */
export const itemReviewApi = {
  matches: (includeAll: boolean) => api.get<ReviewMatch[]>('/api/item-review/matches', { includeAll }),
  matchItems: (id: Guid) => api.get<MatchItems>(`/api/item-review/matches/${enc(id)}`),
  approve: (itemId: Guid, areaIds: Guid[] | null, reason: string | null) =>
    api.post(`/api/item-review/items/${enc(itemId)}/approve`, { areaIds, reason }),
  reject: (itemId: Guid, reason: string) => api.post(`/api/item-review/items/${enc(itemId)}/reject`, { reason }),
  unapprove: (itemId: Guid, reason: string) => api.post(`/api/item-review/items/${enc(itemId)}/unapprove`, { reason }),
  approveAll: (matchId: Guid, teamId: Guid) => api.post(`/api/item-review/matches/${enc(matchId)}/approve-all`, { teamId }),
  submittedLineups: (matchId: Guid) => api.get<SubmittedLineups>(`/api/item-review/matches/${enc(matchId)}/submitted-lineups`),
};

/** Venue catalog (Tournaments): read for everyone signed in, changes need Tournaments.Manage. */
export const venuesApi = {
  list: (includeInactive = false) => api.get<Venue[]>('/api/venues', { includeInactive }),
  create: (body: VenueRequest) => api.post<Venue>('/api/venues', body),
  update: (id: Guid, body: VenueRequest) => api.put<Venue>(`/api/venues/${enc(id)}`, body),
  createArea: (venueId: Guid, body: VenueAreaRequest) => api.post<VenueArea>(`/api/venues/${enc(venueId)}/areas`, body),
  updateArea: (areaId: Guid, body: VenueAreaRequest) => api.put<VenueArea>(`/api/venues/areas/${enc(areaId)}`, body),
  reorderAreas: (venueId: Guid, areaIds: Guid[]) => api.put(`/api/venues/${enc(venueId)}/areas/order`, { areaIds }),
  seasonVenues: (seasonId: Guid) => api.get<SeasonVenues>(`/api/seasons/${enc(seasonId)}/venues`),
  setSeasonVenues: (seasonId: Guid, body: SeasonVenuesRequest) => api.put<SeasonVenues>(`/api/seasons/${enc(seasonId)}/venues`, body),
};

/** Path of an item photo for useProtectedFileUrl / openProtectedFile. */
export const ITEM_IMAGE_PATH = '/api/item-images';

export const prematchKeys = {
  all: ['prematch'] as const,
  portal: ['prematch', 'portal'] as const,
  portalMatch: (id: Guid) => ['prematch', 'portal', 'match', id] as const,
  copySources: (id: Guid) => ['prematch', 'portal', 'copy', id] as const,
  reviewMatches: (includeAll: boolean) => ['prematch', 'review', 'matches', includeAll] as const,
  reviewMatch: (id: Guid) => ['prematch', 'review', 'match', id] as const,
  submittedLineups: (id: Guid) => ['prematch', 'review', 'lineups', id] as const,
  venues: (includeInactive: boolean) => ['venues', includeInactive] as const,
  seasonVenues: (seasonId: Guid) => ['venues', 'season', seasonId] as const,
};

/** Refreshes every pre-match query when a submission changes (team, review, referee desk). */
export function usePreMatchRealtime(enabled = true) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = realtime.subscribe(PREMATCH_CHANGED, (data) => {
      const p = data as PreMatchChangedPayload | null;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: prematchKeys.all });
        if (p?.kind === 'lineup' && p.matchId) void queryClient.invalidateQueries({ queryKey: prematchKeys.submittedLineups(p.matchId) });
      }, 250);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [enabled, queryClient]);
}

export function useTeamPortal() {
  return useQuery({ queryKey: prematchKeys.portal, queryFn: teamPortalApi.overview, refetchInterval: 60_000 });
}

export function useTeamPortalMatch(id: Guid | undefined) {
  return useQuery({ queryKey: prematchKeys.portalMatch(id ?? ''), queryFn: () => teamPortalApi.match(id!), enabled: !!id });
}

export function useVenues(includeInactive = false, enabled = true) {
  return useQuery({ queryKey: prematchKeys.venues(includeInactive), queryFn: () => venuesApi.list(includeInactive), enabled, staleTime: 60_000 });
}

export function useSubmittedLineups(matchId: Guid | null | undefined, enabled = true) {
  return useQuery({
    queryKey: prematchKeys.submittedLineups(matchId ?? ''),
    queryFn: () => itemReviewApi.submittedLineups(matchId!),
    enabled: enabled && !!matchId,
  });
}

/** Mutation that refreshes every pre-match query afterwards. */
export function usePreMatchMutation<TArgs, TResult = unknown>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: prematchKeys.all }),
  });
}
