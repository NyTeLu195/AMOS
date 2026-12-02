import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MatchSummaryDto } from '@/features/matches';
import { MatchCard, type TeamLogos } from './MatchCard';
import { groupByRound } from './model';

export interface BoardSection {
  key: string;
  /** Pool title (e.g. Swiss record "2-1"); omitted for a plain round. */
  title?: ReactNode;
  matches: MatchSummaryDto[];
  /** Shown instead of match cards when the section has no match yet. */
  placeholder?: ReactNode;
}

export interface BoardColumn {
  key: string;
  title: ReactNode;
  subtitle?: ReactNode;
  sections: BoardSection[];
  /** Column not paired / scheduled yet (dimmed). */
  pending?: boolean;
}

/** Rounds side by side; only this container scrolls horizontally (narrow screens). */
export function RoundBoard({ columns, defaultBestOf, logos }: { columns: BoardColumn[]; defaultBestOf: number | null; logos?: TeamLogos }) {
  return (
    <div className="ov-board" role="list">
      {columns.map((c) => (
        <section key={c.key} className={`ov-board__col${c.pending ? ' ov-board__col--pending' : ''}`} role="listitem">
          <header className="ov-board__head">
            <span className="comp-round__title">{c.title}</span>
            {c.subtitle && <span className="subtle ov-board__sub">{c.subtitle}</span>}
          </header>
          {c.sections.map((s) => (
            <div key={s.key} className="ov-pool">
              {s.title && <div className="ov-pool__title">{s.title}</div>}
              {s.matches.length > 0
                ? s.matches.map((m) => <MatchCard key={m.id} match={m} defaultBestOf={defaultBestOf} logos={logos} />)
                : s.placeholder && <div className="ov-pool__empty subtle">{s.placeholder}</div>}
            </div>
          ))}
        </section>
      ))}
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
