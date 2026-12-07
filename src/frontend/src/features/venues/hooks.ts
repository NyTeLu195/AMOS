import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { matchKeys } from '@/features/matches/hooks';
import { prematchKeys, venuesApi } from '@/features/prematch/api';
import type { Guid } from '@/lib/api/types';

/** Every venue query (catalog and season assignments) lives under ['venues']. */
export const VENUES_ROOT = ['venues'] as const;

/**
 * Venue mutation that refreshes every venue query afterwards, plus match lists (their effective venue name) and
 * pre-match cards (they embed the venue and its areas).
 */
export function useVenueMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: VENUES_ROOT }),
        queryClient.invalidateQueries({ queryKey: matchKeys.lists }),
        queryClient.invalidateQueries({ queryKey: prematchKeys.all }),
      ]);
    },
  });
}

export function useSeasonVenues(seasonId: Guid | undefined, enabled = true) {
  return useQuery({
    queryKey: prematchKeys.seasonVenues(seasonId ?? ''),
    queryFn: () => venuesApi.seasonVenues(seasonId!),
    enabled: enabled && !!seasonId,
  });
}
