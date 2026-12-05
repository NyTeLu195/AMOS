import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TeamLogo, type MatchSummaryDto } from '@/features/matches';
import { ConnectorCanvas, type Connection } from '../components/Connectors';
import { MatchCard, MatchRow, type TeamLogos } from './MatchCard';
import { groupByRound } from './model';

export interface BoardSection {
  key: string;
  /** Pool title (e.g. Swiss record "2-1"); omitted for a plain round. */
  title?: ReactNode;
  matches: MatchSummaryDto[];
  /** Shown instead of match cards when the section has no match yet. */
  placeholder?: ReactNode;
  /** Connector anchor id (`data-conn`) for lines between sections. */
  connId?: string;
  /** Final record box (Swiss "3-0 advanced" / "0-3 eliminated") listing the teams instead of matches. */
  outcome?: { tone: 'advance' | 'eliminate'; teams: BoardTeam[] };
  /** Teams already in this pool (Swiss record reached) but not paired yet, listed after the matches. */
  waiting?: { teams: BoardTeam[]; note: ReactNode };
  /** Action in the pool title (e.g. "Pair" for the waiting teams). */
  action?: ReactNode;
}

export interface BoardTeam {
  id: string;
  name: string;
  logo: string | null | undefined;
}

function TeamChips({ teams, className }: { teams: BoardTeam[]; className?: string }) {
  return (
    <ul className={`ov-outcome${className ? ` ${className}` : ''}`}>
      {teams.map((tm) => (
        <li key={tm.id} className="ov-outcome__team" title={tm.name}>
          <TeamLogo src={tm.logo} name={tm.name} size={18} />
          <span>{tm.name}</span>
        </li>
      ))}
    </ul>
  );
}

export interface BoardColumn {
  key: string;
  title: ReactNode;
  subtitle?: ReactNode;
  sections: BoardSection[];
  /** Column not paired / scheduled yet (dimmed). */
  pending?: boolean;
}

/**
 * Rounds side by side; only this container scrolls horizontally (narrow screens). With `connections`, lines are
 * drawn between sections (Swiss: winners to the next better record, losers to the next worse record).
 */
export function RoundBoard({
  columns,
  defaultBestOf,
  logos,
  connections,
  compact,
}: {
  columns: BoardColumn[];
  defaultBestOf: number | null;
  logos?: TeamLogos;
  connections?: readonly Connection[];
  /** One line per match (Swiss diagram). */
  compact?: boolean;
}) {
  const cols = columns.map((c) => (
    <section key={c.key} className={`ov-board__col${c.pending ? ' ov-board__col--pending' : ''}`} role="listitem">
      <header className="ov-board__head">
        <span className="comp-round__title">{c.title}</span>
        {c.subtitle && <span className="subtle ov-board__sub">{c.subtitle}</span>}
      </header>
      <div className="ov-board__sections">
        {c.sections.map((s) => (
          <div key={s.key} className={`ov-pool${s.outcome ? ` ov-pool--outcome ov-pool--${s.outcome.tone}` : ''}`} data-conn={s.connId}>
            {(s.title || s.action) && (
              <div className="ov-pool__title">
                {s.title}
                {s.action && <span className="ov-pool__action">{s.action}</span>}
              </div>
            )}
            {s.outcome ? (
              s.outcome.teams.length > 0 ? (
                <TeamChips teams={s.outcome.teams} />
              ) : (
                s.placeholder && <div className="ov-pool__empty subtle">{s.placeholder}</div>
              )
            ) : s.matches.length > 0 || (s.waiting && s.waiting.teams.length > 0) ? (
              <>
                {s.matches.map((m) =>
                  compact ? <MatchRow key={m.id} match={m} logos={logos} /> : <MatchCard key={m.id} match={m} defaultBestOf={defaultBestOf} logos={logos} />,
                )}
                {s.waiting && s.waiting.teams.length > 0 && (
                  <div className="ov-waiting">
                    <TeamChips teams={s.waiting.teams} />
                    <span className="ov-waiting__note subtle">{s.waiting.note}</span>
                  </div>
                )}
              </>
            ) : (
              s.placeholder && <div className="ov-pool__empty subtle">{s.placeholder}</div>
            )}
          </div>
        ))}
      </div>
    </section>
  ));
  if (!connections || connections.length === 0) {
    return (
      <div className="ov-board" role="list">
        {cols}
      </div>
    );
  }
  return (
    <div className="ov-board ov-board--linked">
      <ConnectorCanvas connections={connections} className="ov-board__canvas">
        <div className="ov-board__row" role="list">
          {cols}
        </div>
      </ConnectorCanvas>
    </div>
  );
}

/** Plain rounds board: one column per round (matches without a round last). */
export function RoundsBoard({ matches, defaultBestOf, logos }: { matches: MatchSummaryDto[]; defaultBestOf: number | null; logos?: TeamLogos }) {
  const { t } = useTranslation();
  const columns: BoardColumn[] = groupByRound(matches).map(({ round, matches: list }) => ({
    key: String(round),
    title: round === null ? t('competition.overview.noRound') : t('competition.engine.round', { round }),
    subtitle: t('competition.overview.matchCount', { count: list.length }),
    sections: [{ key: 'all', matches: list }],
  }));
  return <RoundBoard columns={columns} defaultBestOf={defaultBestOf} logos={logos} />;
}
