import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { currentAttempt, currentGame, liveLineupOf, sideOf, teamName } from '../selectors';
import type { Guid, HeroInfo, LiveSnapshot } from '../types';
import { LineupView } from './LineupView';
import { TeamLogo } from './TeamLogo';

export interface LineupCardsProps {
  snapshot: LiveSnapshot;
  playerNames: Record<Guid, string>;
  /** Hero picked by each player (hidden drafts: leave undefined). */
  heroByPlayer?: Record<Guid, HeroInfo | undefined>;
  /** Per team: incoming player id → name of the player replaced (`substitutionsSincePreviousGame`). */
  replacements?: Record<Guid, Record<Guid, string>>;
  /** Team workspace: marks this team as "Your team". */
  ownTeamId?: Guid | null;
}

/**
 * Both starting lineups as team cards (ADR-044) for OBS and the team workspace: logo, large name, side colour on top,
 * short positions DSL / JUG / MID / ADL / SP and substitution chips "X IN · Y OUT".
 */
export function LineupCards({ snapshot, playerNames, heroByPlayer, replacements, ownTeamId }: LineupCardsProps) {
  const { t } = useTranslation();
  const match = snapshot.match;
  const sides = currentAttempt(snapshot) ?? currentGame(snapshot);
  return (
    <div className="live-lineups">
      {[match.teamAId, match.teamBId].map((id) => {
        const side = sideOf(sides, id);
        return (
          <div key={id} className={`live-lineup${side ? ` live-lineup--${side.toLowerCase()}` : ''}`}>
            <LineupView
              title={
                <span className="live-lineup__team">
                  <TeamLogo src={id === match.teamAId ? match.teamALogo : match.teamBLogo} name={teamName(match, id)} size={52} />
                  <span className="live-lineup__name">{teamName(match, id)}</span>
                  {ownTeamId === id && <Badge tone="primary">{t('matches.scoreboard.yourTeam')}</Badge>}
                </span>
              }
              side={side}
              lineup={liveLineupOf(snapshot, id)}
              playerNames={playerNames}
              heroByPlayer={heroByPlayer}
              replacements={replacements?.[id]}
            />
          </div>
        );
      })}
    </div>
  );
}
