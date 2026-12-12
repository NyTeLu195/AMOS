import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { MatchStatusBadge, useMatchLabels, type MatchStatus } from '@/features/matches';
import { NODE_STATE_TONE, useCompetitionLabels } from '../labels';
import { useMatchTimeFormat } from '../overview/time';
import type { BracketDto, BracketNodeDto, BracketSection, TeamRef } from '../types';
import { ConnectorCanvas, type Connection } from './Connectors';
import { MatchLink } from './MatchLink';
import { TeamCell } from './TeamCell';

const SECTIONS: BracketSection[] = ['Upper', 'Lower', 'GrandFinal'];
const NOT_STARTED = ['Scheduled', 'Postponed', 'Cancelled'];

function Slot({
  team,
  seed,
  score,
  winner,
  source,
}: {
  team: TeamRef | null;
  seed: number | null;
  score: number | null;
  winner: boolean;
  /** "Thắng UB-R1-M1" / "Thua …" while the team is not known yet. */
  source?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={`comp-node__slot${winner ? ' comp-node__slot--winner' : ''}`}>
      <span className="comp-node__seed">{seed ?? ''}</span>
      {team ? <TeamCell team={team} size={18} /> : <span className="subtle comp-node__tbd">{source ?? t('competition.engine.bracket.tbd')}</span>}
      <span className="comp-node__score">{score ?? ''}</span>
    </div>
  );
}

/**
 * Elimination bracket by section and round; `actions` renders per-node controls (persisted brackets only).
 * `showSchedule` adds the Best Of (planned for nodes without a match) and the scheduled time (local) of each node.
 */
export function BracketView({
  bracket,
  actions,
  showSchedule,
}: {
  bracket: BracketDto;
  actions?: (node: BracketNodeDto) => ReactNode;
  showSchedule?: boolean;
}) {
  const { t } = useTranslation();
  const labels = useCompetitionLabels();
  const matchLabels = useMatchLabels();
  const time = useMatchTimeFormat();
  const sections = SECTIONS.map((section) => {
    const nodes = bracket.nodes.filter((n) => n.section === section);
    const rounds = [...new Set(nodes.map((n) => n.round))].sort((a, b) => a - b);
    return { section, rounds: rounds.map((r) => ({ round: r, nodes: nodes.filter((n) => n.round === r).sort((a, b) => a.position - b.position) })) };
  }).filter((s) => s.rounds.length > 0);

  // Where the team of each empty slot comes from ("Thắng UB-R1-M1" / "Thua …").
  const sources = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of bracket.nodes) {
      if (n.winnerToCode && n.winnerToSlot) map.set(`${n.winnerToCode}|${n.winnerToSlot}`, t('competition.engine.bracket.layout.fromWinner', { code: n.code }));
      if (n.loserToCode && n.loserToSlot) map.set(`${n.loserToCode}|${n.loserToSlot}`, t('competition.engine.bracket.layout.fromLoser', { code: n.code }));
    }
    return map;
  }, [bracket.nodes, t]);

  // Liquipedia-style lines: each match to the match its winner goes to (decided paths highlighted). The loser drops
  // would cross the whole bracket, so they are drawn only for the hovered match (dashed, above the cards); the empty
  // slots name their source instead.
  const [focus, setFocus] = useState<string | null>(null);
  const connections = useMemo<Connection[]>(
    () => [
      ...bracket.nodes
        .filter((n) => n.winnerToCode)
        .map((n) => ({ from: n.code, to: n.winnerToCode!, tone: n.state === 'Completed' ? ('done' as const) : ('muted' as const) })),
      ...bracket.nodes
        .filter((n) => n.loserToCode && focus && (n.code === focus || n.loserToCode === focus))
        .map((n) => ({ from: n.code, to: n.loserToCode!, tone: 'loss' as const, dashed: true, gutter: true, over: true })),
    ],
    [bracket.nodes, focus],
  );

  const renderSection = ({ section, rounds }: (typeof sections)[number]) => (
        <div key={section} className="stack-sm">
          {sections.length > 1 && <h3 className="comp-subtitle">{labels.bracketSection(section)}</h3>}
          <div className="comp-bracket">
            {rounds.map(({ round, nodes }) => (
              <div key={round} className="comp-bracket__round">
                <div className="comp-round__title">{t('competition.engine.round', { round })}</div>
                <div className="comp-bracket__nodes">
                  {nodes.map((n) => {
                    const winnerId = n.winner?.teamId;
                    // Scores of a match that has not started are 0–0 placeholders: hidden.
                    const scored = !!n.matchStatus && !NOT_STARTED.includes(n.matchStatus);
                    const route = [
                      n.winnerToCode && t('competition.engine.bracket.winnerTo', { code: n.winnerToCode, slot: n.winnerToSlot ?? '' }),
                      n.loserToCode && t('competition.engine.bracket.loserTo', { code: n.loserToCode, slot: n.loserToSlot ?? '' }),
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <div
                        key={n.code}
                        className={`comp-node comp-node--${n.state.toLowerCase()}`}
                        data-conn={n.code}
                        onMouseEnter={() => setFocus(n.code)}
                        onMouseLeave={() => setFocus((f) => (f === n.code ? null : f))}
                      >
                        <div className="comp-node__head" title={route || undefined}>
                          <span className="mono comp-node__code">{n.code}</span>
                          <span className="comp-node__badges">
                            {n.bestOf ? <Badge tone="neutral">{matchLabels.bestOf(n.bestOf)}</Badge> : null}
                            <Badge tone={NODE_STATE_TONE[n.state] ?? 'neutral'}>{labels.nodeState(n.state)}</Badge>
                          </span>
                        </div>
                        {n.name && <div className="comp-node__name">{n.name}</div>}
                        {showSchedule && (n.scheduledStartTime || (n.matchId && !scored)) && (
                          <div className="comp-node__schedule subtle" title={n.scheduledStartTime ? time.full(n.scheduledStartTime) : undefined}>
                            {n.scheduledStartTime ? time.short(n.scheduledStartTime) : t('competition.overview.timeTbd')}
                          </div>
                        )}
                        <Slot
                          team={n.teamA}
                          seed={n.seedA}
                          score={scored ? n.teamAScore : null}
                          winner={!!winnerId && winnerId === n.teamA?.teamId}
                          source={sources.get(`${n.code}|A`)}
                        />
                        <Slot
                          team={n.teamB}
                          seed={n.seedB}
                          score={scored ? n.teamBScore : null}
                          winner={!!winnerId && winnerId === n.teamB?.teamId}
                          source={sources.get(`${n.code}|B`)}
                        />
                        {n.matchId && (
                          <div className="comp-node__foot">
                            {n.matchCode ? <MatchLink matchId={n.matchId} label={n.matchCode} /> : <span />}
                            {n.matchStatus && <MatchStatusBadge status={n.matchStatus as MatchStatus} />}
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
  );

  const main = sections.filter((x) => x.section !== 'GrandFinal');
  const final = sections.find((x) => x.section === 'GrandFinal');
  return (
    <div className="comp-bracket-scroll">
      <ConnectorCanvas connections={connections} className="comp-bracket-canvas">
        <div className="comp-bracket-layout">
          <div className="comp-bracket-main">{main.map(renderSection)}</div>
          {final && <div className="comp-bracket-final">{renderSection(final)}</div>}
        </div>
      </ConnectorCanvas>
    </div>
  );
}

/** Completed / total playable nodes (byes and void slots excluded). */
export function bracketProgress(bracket: BracketDto) {
  const playable = bracket.nodes.filter((n) => n.state !== 'Bye' && n.state !== 'Void');
  return { done: playable.filter((n) => n.state === 'Completed').length, total: playable.length };
}
