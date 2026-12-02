import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { MatchStatusBadge, ResultTypeBadge, TeamLogo, useMatchLabels, type MatchSummaryDto } from '@/features/matches';
import { MatchLink } from '../components/MatchLink';
import { hasScore, isLive } from './model';
import { useMatchTimeFormat } from './time';

export interface TeamLogos {
  /** Season team logo by team id (match summaries carry a logo only once prepared). */
  logo: (teamId: string) => string | null | undefined;
}

function Side({ name, logo, score, showScore, winner, loser }: { name: string; logo: string | null | undefined; score: number; showScore: boolean; winner: boolean; loser: boolean }) {
  return (
    <div className={`ov-match__team${winner ? ' ov-match__team--winner' : ''}${loser ? ' ov-match__team--loser' : ''}`}>
      <TeamLogo src={logo} name={name} size={20} />
      <span className="ov-match__name" title={name}>
        {name}
      </span>
      <span className="ov-match__score">{showScore ? score : ''}</span>
    </div>
  );
}

/**
 * Read-only match card: teams (winner highlighted), score, Best Of (highlighted when it differs from the stage
 * default), scheduled time in local time, status and a link to the match.
 */
export function MatchCard({ match: m, defaultBestOf, logos }: { match: MatchSummaryDto; defaultBestOf: number | null; logos?: TeamLogos }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const time = useMatchTimeFormat();
  const showScore = hasScore(m);
  const live = isLive(m);
  const special = defaultBestOf !== null && m.bestOf !== defaultBestOf;
  const winnerA = !!m.winnerTeamId && m.winnerTeamId === m.teamAId;
  const winnerB = !!m.winnerTeamId && m.winnerTeamId === m.teamBId;
  return (
    <article className={`ov-match${live ? ' ov-match--live' : ''}${m.status === 'Completed' ? ' ov-match--done' : ''}`}>
      <div className="ov-match__head">
        <MatchLink matchId={m.id} label={m.code} />
        <span className="ov-match__badges">
          {m.kind !== 'Regular' && <Badge tone="warning">{labels.matchKind(m.kind)}</Badge>}
          <Badge tone={special ? 'primary' : 'neutral'} title={special ? t('competition.overview.bestOfDiffers', { n: defaultBestOf }) : labels.bestOfLong(m.bestOf)}>
            {labels.bestOf(m.bestOf)}
          </Badge>
        </span>
      </div>
      <Side
        name={m.teamAName}
        logo={m.teamALogo ?? logos?.logo(m.teamAId)}
        score={m.teamAScore}
        showScore={showScore}
        winner={winnerA}
        loser={winnerB}
      />
      <Side
        name={m.teamBName}
        logo={m.teamBLogo ?? logos?.logo(m.teamBId)}
        score={m.teamBScore}
        showScore={showScore}
        winner={winnerB}
        loser={winnerA}
      />
      <div className="ov-match__foot">
        <span className="ov-match__time" title={m.scheduledStartTime ? time.full(m.scheduledStartTime) : undefined}>
          {m.scheduledStartTime ? time.short(m.scheduledStartTime) : t('competition.overview.timeTbd')}
        </span>
        <span className="ov-match__badges">
          <ResultTypeBadge resultType={m.resultType} />
          <MatchStatusBadge status={m.status} />
        </span>
      </div>
    </article>
  );
}
