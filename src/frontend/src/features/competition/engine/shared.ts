import { useMemo } from 'react';
import { useSeasonTeams } from '@/features/tournaments/api';
import type { SeasonTeamDto } from '@/features/tournaments/types';
import type { TeamRef } from '../types';

export function toTeamRef(t: SeasonTeamDto): TeamRef {
  return { teamId: t.teamId, code: t.code, shortName: t.shortName, logoPath: t.logoPath };
}

/** Season teams ordered by seed (unseeded last, then short name) + lookup by id. */
export function useSeasonTeamIndex(seasonId: string | undefined) {
  const query = useSeasonTeams(seasonId);
  return useMemo(() => {
    const teams = [...(query.data ?? [])].sort(
      (a, b) => (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER) || a.shortName.localeCompare(b.shortName),
    );
    const byId = new Map(teams.map((t) => [t.teamId, t]));
    const ref = (id: string | null | undefined): TeamRef | null => {
      if (!id) return null;
      const t = byId.get(id);
      return t ? toTeamRef(t) : { teamId: id, code: null, shortName: null, logoPath: null };
    };
    return { teams, byId, ref, isLoading: query.isLoading, error: query.error, refetch: query.refetch };
  }, [query.data, query.isLoading, query.error, query.refetch]);
}

export type SeasonTeamIndex = ReturnType<typeof useSeasonTeamIndex>;
