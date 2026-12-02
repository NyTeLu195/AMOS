import { TeamLogo } from '@/features/matches';
import { teamLabel } from '../labels';
import type { TeamRef } from '../types';

/** Logo + short name (+ code as sub line) of a competition team reference. */
export function TeamCell({ team, size = 24, showCode }: { team: TeamRef | null | undefined; size?: number; showCode?: boolean }) {
  if (!team) return <span className="subtle">—</span>;
  const name = teamLabel(team);
  return (
    <span className="comp-team">
      <TeamLogo src={team.logoPath} name={name} size={size} />
      <span className="comp-team__name">
        {name}
        {showCode && team.code && team.code !== name && <span className="table__cell-sub mono">{team.code}</span>}
      </span>
    </span>
  );
}
