import type { StageDto } from '@/features/tournaments/types';
import { competitionApi } from '../api';
import type { StandingRowDto } from '../types';

/** Where the qualified teams of an earlier stage were read from. */
export type QualifiedSource = 'standings' | 'swiss';

/**
 * Qualified teams of an earlier stage, best first. The teams marked Qualified in the stage standings
 * (automatic or manual decision) are taken; for a Swiss stage without any, the teams that reached the wins
 * limit (Advanced). Order: official rank; for a Swiss stage the Swiss record first (3-0 before 3-1 before 3-2),
 * then official rank, game difference and seed.
 */
export async function qualifiedTeamsOf(stage: StageDto): Promise<{ teamIds: string[]; source: QualifiedSource }> {
  const table = await competitionApi.standings({ seasonId: stage.seasonId, stageId: stage.id, groupId: null });
  const rankOf = (r: StandingRowDto) => r.officialRank ?? r.effectiveRank;
  const qualified = table.rows.filter((r) => r.qualificationStatus === 'Qualified').sort((a, b) => rankOf(a) - rankOf(b));
  if (stage.type !== 'Swiss') return { teamIds: qualified.map((r) => r.teamId), source: 'standings' };

  const swiss = await competitionApi.previewSwiss(stage.id, { groupId: null, round: null });
  const record = new Map(swiss.standings.map((s, i) => [s.team.teamId, { w: s.matchWins, l: s.matchLosses, i }]));
  const rank = new Map(qualified.map((r) => [r.teamId, rankOf(r)]));
  const picked = qualified.length > 0 ? qualified.map((r) => r.teamId) : swiss.standings.filter((s) => s.status === 'Advanced').map((s) => s.team.teamId);
  const none = { w: -1, l: Number.MAX_SAFE_INTEGER, i: Number.MAX_SAFE_INTEGER };
  picked.sort((a, b) => {
    const x = record.get(a) ?? none;
    const y = record.get(b) ?? none;
    return y.w - x.w || x.l - y.l || (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || x.i - y.i;
  });
  return { teamIds: picked, source: qualified.length > 0 ? 'standings' : 'swiss' };
}
