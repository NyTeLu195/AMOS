import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { MatchStatusBadge, type MatchStatus } from '@/features/matches';
import { NODE_STATE_TONE, useCompetitionLabels } from '../labels';
import type { BracketDto, BracketNodeDto, BracketSection, TeamRef } from '../types';
import { MatchLink } from './MatchLink';
import { TeamCell } from './TeamCell';

const SECTIONS: BracketSection[] = ['Upper', 'Lower', 'GrandFinal'];

function Slot({ team, seed, score, winner }: { team: TeamRef | null; seed: number | null; score: number | null; winner: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={`comp-node__slot${winner ? ' comp-node__slot--winner' : ''}`}>
      <span className="comp-node__seed">{seed ?? ''}</span>
      {team ? <TeamCell team={team} size={18} /> : <span className="subtle">{t('competition.engine.bracket.tbd')}</span>}
      <span className="comp-node__score">{score ?? ''}</span>
    </div>
  );
}

/** Elimination bracket by section and round; `actions` renders per-node controls (persisted brackets only). */
export function BracketView({ bracket, actions }: { bracket: BracketDto; actions?: (node: BracketNodeDto) => ReactNode }) {
  const { t } = useTranslation();
  const labels = useCompetitionLabels();
  const sections = SECTIONS.map((section) => {
    const nodes = bracket.nodes.filter((n) => n.section === section);
    const rounds = [...new Set(nodes.map((n) => n.round))].sort((a, b) => a - b);
    return { section, rounds: rounds.map((r) => ({ round: r, nodes: nodes.filter((n) => n.round === r).sort((a, b) => a.position - b.position) })) };
  }).filter((s) => s.rounds.length > 0);

  return (
    <div className="stack">
      {sections.map(({ section, rounds }) => (
        <div key={section} className="stack-sm">
          {sections.length > 1 && <h3 className="comp-subtitle">{labels.bracketSection(section)}</h3>}
          <div className="comp-bracket">
            {rounds.map(({ round, nodes }) => (
              <div key={round} className="comp-bracket__round">
                <div className="comp-round__title">{t('competition.engine.round', { round })}</div>
                <div className="comp-bracket__nodes">
                  {nodes.map((n) => {
                    const winnerId = n.winner?.teamId;
                    return (
                      <div key={n.code} className={`comp-node comp-node--${n.state.toLowerCase()}`}>
                        <div className="comp-node__head">
                          <span className="mono">{n.code}</span>
                          <Badge tone={NODE_STATE_TONE[n.state] ?? 'neutral'}>{labels.nodeState(n.state)}</Badge>
                        </div>
                        <Slot team={n.teamA} seed={n.seedA} score={n.teamAScore} winner={!!winnerId && winnerId === n.teamA?.teamId} />
                        <Slot team={n.teamB} seed={n.seedB} score={n.teamBScore} winner={!!winnerId && winnerId === n.teamB?.teamId} />
                        <div className="comp-node__foot">
                          {n.matchId && n.matchCode ? <MatchLink matchId={n.matchId} label={n.matchCode} /> : <span className="subtle">{t('competition.engine.bracket.noMatch')}</span>}
                          {n.matchStatus && <MatchStatusBadge status={n.matchStatus as MatchStatus} />}
                        </div>
                        {(n.winnerToCode || n.loserToCode) && (
                          <div className="comp-node__route subtle">
                            {n.winnerToCode && t('competition.engine.bracket.winnerTo', { code: n.winnerToCode, slot: n.winnerToSlot ?? '' })}
                            {n.loserToCode && ` · ${t('competition.engine.bracket.loserTo', { code: n.loserToCode, slot: n.loserToSlot ?? '' })}`}
                          </div>
                        )}
                        {n.warning && <div className="comp-node__warning">{labels.warning(n.warning)}</div>}
                        {actions && <div className="comp-node__actions">{actions(n)}</div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Completed / total playable nodes (byes and void slots excluded). */
export function bracketProgress(bracket: BracketDto) {
  const playable = bracket.nodes.filter((n) => n.state !== 'Bye' && n.state !== 'Void');
  return { done: playable.filter((n) => n.state === 'Completed').length, total: playable.length };
}
