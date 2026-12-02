import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { TEAM_CONFIRMATION_TONE, useMatchLabels } from '../labels';
import { currentAttempt, currentGame, sideOf, teamName } from '../selectors';
import type { Guid, LiveSnapshot } from '../types';
import { GameStatusBadge, MatchStatusBadge, ResultTypeBadge, SideBadge } from './Badges';
import { TeamLogo } from './TeamLogo';

export interface LiveMatchHeaderProps {
  snapshot: LiveSnapshot;
  /** Team workspace: marks this team as "Your team". */
  ownTeamId?: Guid | null;
  /** Extra content at the end of the centre column. */
  extra?: ReactNode;
}

/**
 * Compact live header (ADR-044) shared by OBS and the team workspace: one card per team (logo, name, side colour,
 * one row of badges: side, winner, confirmation state) and the score in the middle with "Best of N · Game N".
 */
export function LiveMatchHeader({ snapshot, ownTeamId, extra }: LiveMatchHeaderProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const match = snapshot.match;
  const game = currentGame(snapshot);
  const sides = currentAttempt(snapshot) ?? game;
  const cw =
    snapshot.confirmation &&
    game &&
    snapshot.confirmation.gameId === game.id &&
    (snapshot.confirmation.status === 'Open' || game.status === 'AwaitingConfirmation' || game.status === 'Ready')
      ? snapshot.confirmation
      : null;

  const team = (id: Guid, key: 'a' | 'b') => {
    const side = sideOf(sides, id);
    const conf = cw?.teams.find((x) => x.teamId === id);
    const own = ownTeamId === id;
    return (
      <div className={`live-team live-team--${key}${side ? ` live-team--${side.toLowerCase()}` : ''}${own ? ' live-team--own' : ''}`}>
        <TeamLogo src={key === 'a' ? match.teamALogo : match.teamBLogo} name={teamName(match, id)} size={56} />
        <div className="live-team__info">
          <div className="live-team__name">{teamName(match, id)}</div>
          <div className="row live-team__badges">
            {own && <Badge tone="primary">{t('matches.scoreboard.yourTeam')}</Badge>}
            <SideBadge side={side} long />
            {match.winnerTeamId === id && <Badge tone="success">{t('matches.scoreboard.winner')}</Badge>}
            {conf && (
              <Badge tone={TEAM_CONFIRMATION_TONE[conf.status]} dot={conf.status === 'Pending'}>
                {labels.teamConfirmationStatus(conf.status)}
              </Badge>
            )}
            {conf?.refereeAssisted && <Badge tone="warning">{t('matches.scoreboard.assisted')}</Badge>}
            {conf?.canChooseSide && <Badge tone="info">{t('matches.scoreboard.sideChooser')}</Badge>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className="live-header">
      {team(match.teamAId, 'a')}
      <div className="live-header__center">
        <div className="live-header__code">{match.code}</div>
        <div
          className="live-score"
          aria-label={`${teamName(match, match.teamAId)} ${match.teamAScore} – ${match.teamBScore} ${teamName(match, match.teamBId)}`}
        >
          <span className="live-score__value">{match.teamAScore}</span>
          <span className="live-score__sep">:</span>
          <span className="live-score__value">{match.teamBScore}</span>
        </div>
        <div className="live-header__meta">
          {labels.bestOfLong(match.bestOf)}
          {game && (
            <>
              {' · '}
              <strong>{labels.gameNumber(game.gameNumber)}</strong>
            </>
          )}
        </div>
        <div className="row live-header__badges">
          <MatchStatusBadge status={match.status} />
          {game && <GameStatusBadge status={game.status} />}
          <ResultTypeBadge resultType={match.resultType} />
          {game?.isDecidingGame && <Badge tone="warning">{t('matches.deciding')}</Badge>}
          {snapshot.forceStarted && <Badge tone="warning">{t('matches.scoreboard.forceStarted')}</Badge>}
        </div>
        {(match.actualTeamAScore !== match.teamAScore || match.actualTeamBScore !== match.teamBScore) && (
          <div className="subtle">{t('matches.scoreboard.actual', { a: match.actualTeamAScore, b: match.actualTeamBScore })}</div>
        )}
        {extra}
      </div>
      {team(match.teamBId, 'b')}
    </section>
  );
}
