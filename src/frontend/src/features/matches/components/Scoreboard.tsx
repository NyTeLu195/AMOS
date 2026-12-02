import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { useMatchLabels } from '../labels';
import { sideOf } from '../selectors';
import type { Guid, MatchSummaryDto } from '../types';
import { MatchStatusBadge, ResultTypeBadge, SideBadge } from './Badges';
import { TeamLogo } from './TeamLogo';

export interface ScoreboardProps {
  match: MatchSummaryDto;
  /** Sides to display (usually the current game: `currentGame(snapshot)`); omit to hide side badges. */
  sides?: { blueTeamId: Guid; redTeamId: Guid } | null;
  /** Game number shown under the score. */
  gameNumber?: number | null;
  /** Show the match status badge (default true). */
  showStatus?: boolean;
  /** Show the actual (played) score next to the official one; default: only when they differ. */
  showActual?: boolean;
  /** Extra badges / content under the score (e.g. a Countdown). */
  extra?: ReactNode;
  forceStarted?: boolean;
  compact?: boolean;
}

/** Team A vs Team B with logos, official score, Best Of, status and Blue/Red sides. Read-only. */
export function Scoreboard({ match, sides, gameNumber, showStatus = true, showActual, extra, forceStarted, compact }: ScoreboardProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const sideA = sideOf(sides, match.teamAId);
  const sideB = sideOf(sides, match.teamBId);
  const actualDiffers = match.actualTeamAScore !== match.teamAScore || match.actualTeamBScore !== match.teamBScore;
  const displayActual = showActual ?? actualDiffers;
  const winnerA = match.winnerTeamId === match.teamAId;
  const winnerB = match.winnerTeamId === match.teamBId;

  const team = (key: 'a' | 'b') => {
    const isA = key === 'a';
    const name = isA ? match.teamAName : match.teamBName;
    const logo = isA ? match.teamALogo : match.teamBLogo;
    const side = isA ? sideA : sideB;
    const winner = isA ? winnerA : winnerB;
    return (
      <div className={`scoreboard__team scoreboard__team--${key}${side ? ` scoreboard__team--${side.toLowerCase()}` : ''}`}>
        <TeamLogo src={logo} name={name} size={compact ? 32 : 44} />
        <div style={{ minWidth: 0 }}>
          <div className="scoreboard__name" title={name}>
            {name}
          </div>
          <div className="scoreboard__meta">
            <span className="subtle">{isA ? t('matches.teamA') : t('matches.teamB')}</span>
            <SideBadge side={side} />
            {winner && <Badge tone="success">{t('matches.scoreboard.winner')}</Badge>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={`scoreboard${compact ? ' scoreboard--compact' : ''}`}>
      {team('a')}
      <div className="scoreboard__center">
        <div className="scoreboard__score" aria-label={t('matches.scoreboard.official')}>
          <span className={winnerA ? 'scoreboard__score--winner' : undefined}>{match.teamAScore}</span>
          {' – '}
          <span className={winnerB ? 'scoreboard__score--winner' : undefined}>{match.teamBScore}</span>
        </div>
        <div className="scoreboard__sub">
          {labels.bestOf(match.bestOf)}
          {gameNumber ? ` · ${t('matches.scoreboard.currentGame', { number: gameNumber })}` : ''}
        </div>
        {displayActual && (
          <div className="scoreboard__sub" title={t('matches.scoreboard.actualHint')}>
            {t('matches.scoreboard.actual', { a: match.actualTeamAScore, b: match.actualTeamBScore })}
          </div>
        )}
        <div className="row" style={{ gap: 4, justifyContent: 'center', flexWrap: 'wrap' }}>
          {showStatus && <MatchStatusBadge status={match.status} />}
          <ResultTypeBadge resultType={match.resultType} />
          {forceStarted && <Badge tone="warning">{t('matches.scoreboard.forceStarted')}</Badge>}
        </div>
        {extra}
      </div>
      {team('b')}
    </div>
  );
}
