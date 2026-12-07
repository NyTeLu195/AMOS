import { useQuery } from '@tanstack/react-query';
import type { Guid } from '@/lib/api/types';
import { itemReviewApi, prematchKeys } from '@/features/prematch/api';

/** Matches to review: not over yet with submitted items (or every upcoming match with `includeAll`). */
export function useReviewMatches(includeAll: boolean) {
  return useQuery({
    queryKey: prematchKeys.reviewMatches(includeAll),
    queryFn: () => itemReviewApi.matches(includeAll),
    refetchInterval: 60_000,
  });
}

/** One match with the submitted items of both teams and whether this user may review them. */
export function useReviewMatch(id: Guid | null) {
  return useQuery({
    queryKey: prematchKeys.reviewMatch(id ?? ''),
    queryFn: () => itemReviewApi.matchItems(id!),
    enabled: !!id,
  });
}
