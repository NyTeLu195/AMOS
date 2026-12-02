import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { useMatchLabels, type MatchSummaryDto } from '@/features/matches';
import { useGroups } from '@/features/tournaments/api';
import { useTournamentLabels } from '@/features/tournaments/labels';
import type { StageDto } from '@/features/tournaments/types';
import { useBracket, useStageCompetitionSettings, useStandings } from '../api';
import { BracketView } from '../components/BracketView';
import { useCompetitionLabels } from '../labels';
import type { StageCompetitionSettingsDto, TeamRef } from '../types';
import { CompactStandings, rowsFromMatches, rowsFromStandings } from './CompactStandings';
import { OVERVIEW_POLL_MS } from './hooks';
import type { TeamLogos } from './MatchCard';
import { UNASSIGNED_STAGE, compareRoundKeys, expectedPools, recordKey, records, stageProgress, swissMaxRounds, swissRounds, swissStatus, type WinLoss } from './model';
import { RoundBoard, RoundsBoard, type BoardColumn } from './RoundBoard';

const POLL = { refetchInterval: OVERVIEW_POLL_MS } as const;

export interface StagePanelProps {
  seasonId: string;
  stage: StageDto;
  matches: MatchSummaryDto[];
  /** Effective Best Of of the stage (null while unknown). */
  defaultBestOf: number | null;
  logos: TeamLogos;
  /** Team reference by id (season teams), for rows computed from matches. */
  teamRef: (id: string, name: string, logo: string | null) => TeamRef;
}

// ------------------------------------------------------------------ header

/** "Swiss · first to 3 wins / 3 losses · BO3, decisive matches BO5 · top 8 advance" + progress. */
function StageHeader({ stage, matches, parts }: { stage: StageDto; matches: MatchSummaryDto[]; parts: (string | false | null | undefined)[] }) {
  const { t } = useTranslation();
  const stageLabels = useTournamentLabels();
  const progress = stageProgress(matches);
  const line = [stage.id !== UNASSIGNED_STAGE && stageLabels.stageType(stage.type), ...parts].filter((x): x is string => !!x).join(' · ');
  return (
    <div className="ov-stage-head">
      <p className="ov-format">{line}</p>
      <div className="ov-stage-head__stats">
        {progress.total > 0 && (
          <span className="muted">{t('competition.overview.progress', { done: progress.completed, total: progress.total })}</span>
        )}
        {progress.total > 0 && <progress className="comp-progress" max={Math.max(progress.total, 1)} value={progress.completed} />}
        {progress.live > 0 && (
          <Badge tone="danger" dot>
            {t('competition.overview.liveCount', { count: progress.live })}
          </Badge>
        )}
      </div>
    </div>
  );
}

function useFormatParts(settings: StageCompetitionSettingsDto | undefined, defaultBestOf: number | null) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  return {
    bestOf: defaultBestOf !== null ? labels.bestOf(defaultBestOf) : null,
    qualified: settings?.qualifiedCount ? t('competition.overview.format.topAdvance', { count: settings.qualifiedCount }) : null,
  };
}

// ------------------------------------------------------------------ Swiss

export function SwissStagePanel({ seasonId, stage, matches, defaultBestOf, logos, teamRef }: StagePanelProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const settings = useStageCompetitionSettings(stage.id, POLL).data;
  const standings = useStandings({ seasonId, stageId: stage.id, groupId: null }, POLL);
  const W = settings?.swissWinsToAdvance ?? null;
  const L = settings?.swissLossesToEliminate ?? null;
  const decisiveBo = settings?.swissDecisiveBestOf ?? null;
  const parts = useFormatParts(settings, defaultBestOf);

  const columns = useMemo<BoardColumn[]>(() => {
    const isDecisive = (r: WinLoss) => (W !== null && r.wins === W - 1) || (L !== null && r.losses === L - 1);
    const poolTitle = (r: WinLoss) => (
      <>
        <span className="ov-pool__record">{recordKey(r)}</span>
        {isDecisive(r) && decisiveBo !== null && <span className="ov-pool__hint">{t('competition.overview.decisive')}</span>}
      </>
    );
    const played = swissRounds(matches);
    const cols: BoardColumn[] = played.map(({ round, pools }) => ({
      key: String(round),
      title: round === null ? t('competition.overview.noRound') : t('competition.engine.round', { round }),
      subtitle: t('competition.overview.matchCount', { count: pools.reduce((n, p) => n + p.matches.length, 0) }),
      sections: pools.map((p) => ({ key: p.record ? recordKey(p.record) : 'none', title: p.record ? poolTitle(p.record) : undefined, matches: p.matches })),
    }));
    // Rounds still to be paired (first to W / L: at most W + L − 1 rounds) while some team is still active.
    const max = swissMaxRounds(W, L);
    const lastRound = Math.max(0, ...played.map((r) => r.round ?? 0));
    const anyActive = matches.length === 0 || [...records(matches).values()].some((r) => swissStatus(r, W, L) === 'Active');
    if (max !== null && anyActive) {
      for (let round = lastRound + 1; round <= max; round++) {
        cols.push({
          key: `pending-${round}`,
          title: t('competition.engine.round', { round }),
          subtitle: t('competition.overview.notPaired'),
          pending: true,
          sections: expectedPools(round, W, L).map((r) => ({ key: recordKey(r), title: poolTitle(r), matches: [], placeholder: t('competition.overview.awaitingPairing') })),
        });
      }
    }
    return cols;
  }, [matches, W, L, decisiveBo, t]);

  const rows = useMemo(() => {
    if (standings.data && standings.data.rows.length > 0) return rowsFromStandings(standings.data);
    if (standings.isLoading && !standings.error) return undefined;
    return rowsFromMatches(matches, teamRef);
  }, [standings.data, standings.isLoading, standings.error, matches, teamRef]);

  const formatParts = [
    W !== null && L !== null
      ? t('competition.overview.format.firstTo', { wins: W, losses: L })
      : W !== null
        ? t('competition.engine.swiss.advanceAt', { count: W })
        : L !== null
          ? t('competition.engine.swiss.eliminateAt', { count: L })
          : null,
    [parts.bestOf, decisiveBo !== null ? t('competition.overview.format.decisive', { bestOf: labels.bestOf(decisiveBo) }) : null].filter(Boolean).join(', '),
    parts.qualified,
  ];

  return (
    <div className="stack">
      <StageHeader stage={stage} matches={matches} parts={formatParts} />
      <div className="ov-swiss">
        <div className="ov-swiss__board">
          {matches.length === 0 && <Alert tone="info">{t('competition.overview.noMatches')}</Alert>}
          {columns.length > 0 && <RoundBoard columns={columns} defaultBestOf={defaultBestOf} logos={logos} />}
        </div>
        <aside className="ov-swiss__standings">
          <h3 className="comp-subtitle">{t('competition.standings.title')}</h3>
          <CompactStandings rows={rows} loading={standings.isLoading} swiss={{ winsToAdvance: W, lossesToEliminate: L }} />
        </aside>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ groups / round robin

function GroupSection({
  seasonId,
  stageId,
  groupId,
  title,
  matches,
  defaultBestOf,
  logos,
  teamRef,
  withStandings,
}: {
  seasonId: string;
  stageId: string;
  groupId: string | null;
  title?: ReactNode;
  matches: MatchSummaryDto[];
  defaultBestOf: number | null;
  logos: TeamLogos;
  teamRef: StagePanelProps['teamRef'];
  withStandings: boolean;
}) {
  const { t } = useTranslation();
  const standings = useStandings(withStandings ? { seasonId, stageId, groupId } : null, POLL);
  const rows = useMemo(() => {
    if (!withStandings) return undefined;
    if (standings.data) return rowsFromStandings(standings.data);
    if (standings.error) return rowsFromMatches(matches, teamRef);
    return undefined;
  }, [withStandings, standings.data, standings.error, matches, teamRef]);
  return (
    <section className="ov-group">
      {title && <h3 className="comp-subtitle">{title}</h3>}
      <div className="ov-group__body">
        {withStandings && (
          <div className="ov-group__standings">
            <CompactStandings rows={rows} loading={standings.isLoading} />
          </div>
        )}
        <div className="ov-group__rounds">
          {matches.length > 0 ? (
            <RoundsBoard matches={matches} defaultBestOf={defaultBestOf} logos={logos} />
          ) : (
            <p className="subtle ov-empty-line">{t('competition.overview.noMatches')}</p>
          )}
        </div>
      </div>
    </section>
  );
}

export function GroupsStagePanel({ seasonId, stage, matches, defaultBestOf, logos, teamRef }: StagePanelProps) {
  const { t } = useTranslation();
  const settings = useStageCompetitionSettings(stage.id, POLL).data;
  const groupsQuery = useGroups(stage.id);
  const parts = useFormatParts(settings, defaultBestOf);
  const groups = useMemo(() => [...(groupsQuery.data ?? [])].sort((a, b) => a.order - b.order), [groupsQuery.data]);

  if (groupsQuery.isLoading) return <LoadingState />;
  const ids = new Set(groups.map((g) => g.id));
  const ungrouped = matches.filter((m) => !m.groupId || !ids.has(m.groupId));

  return (
    <div className="stack">
      <StageHeader
        stage={stage}
        matches={matches}
        parts={[groups.length > 0 && t('competition.overview.format.groups', { count: groups.length }), parts.bestOf, parts.qualified]}
      />
      {groups.length === 0 ? (
        <GroupSection
          seasonId={seasonId}
          stageId={stage.id}
          groupId={null}
          matches={matches}
          defaultBestOf={defaultBestOf}
          logos={logos}
          teamRef={teamRef}
          withStandings
        />
      ) : (
        <>
          {groups.map((g) => (
            <GroupSection
              key={g.id}
              seasonId={seasonId}
              stageId={stage.id}
              groupId={g.id}
              title={g.name}
              matches={matches.filter((m) => m.groupId === g.id)}
              defaultBestOf={defaultBestOf}
              logos={logos}
              teamRef={teamRef}
              withStandings
            />
          ))}
          {ungrouped.length > 0 && (
            <GroupSection
              seasonId={seasonId}
              stageId={stage.id}
              groupId={null}
              title={t('competition.overview.noGroup')}
              matches={ungrouped}
              defaultBestOf={defaultBestOf}
              logos={logos}
              teamRef={teamRef}
              withStandings={false}
            />
          )}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ brackets

function useRoundKeyLabel() {
  const { t } = useTranslation();
  return (key: string) => {
    if (key === 'GF') return t('competition.engine.bracket.sections.GrandFinal');
    const m = /^(?:(UB|LB)-)?R(\d+)$/.exec(key);
    if (!m) return key;
    const round = Number(m[2]);
    if (m[1] === 'UB') return t('competition.overview.roundKey.upper', { round });
    if (m[1] === 'LB') return t('competition.overview.roundKey.lower', { round });
    return t('competition.engine.round', { round });
  };
}

export function BracketStagePanel({ stage, matches, defaultBestOf, logos }: StagePanelProps) {
  const { t } = useTranslation();
  const labels = useCompetitionLabels();
  const matchLabels = useMatchLabels();
  const roundLabel = useRoundKeyLabel();
  const settings = useStageCompetitionSettings(stage.id, POLL).data;
  const query = useBracket(stage.id, POLL);
  const parts = useFormatParts(settings, defaultBestOf);

  const planned = Object.entries(settings?.bracketBestOf ?? {}).sort(([a], [b]) => compareRoundKeys(a, b));
  const plannedText = planned.map(([k, bo]) => `${roundLabel(k)} ${matchLabels.bestOf(bo)}`).join(', ');
  const formatParts = [
    query.data?.format && query.data.format !== stage.type ? labels.bracketFormat(query.data.format) : null,
    planned.length > 0
      ? [plannedText, parts.bestOf ? t('competition.overview.format.otherRounds', { bestOf: parts.bestOf }) : null].filter(Boolean).join(', ')
      : parts.bestOf,
    parts.qualified,
  ];

  const bracket = query.data;
  const inBracket = new Set((bracket?.nodes ?? []).map((n) => n.matchId).filter(Boolean));
  const others = bracket ? matches.filter((m) => !inBracket.has(m.id)) : matches;

  return (
    <div className="stack">
      <StageHeader stage={stage} matches={matches} parts={formatParts} />
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : bracket ? (
        <div className="ov-bracket">
          <BracketView bracket={bracket} showSchedule />
        </div>
      ) : (
        <>
          {matches.length === 0 && (
            <EmptyState icon="trophy" title={t('competition.overview.bracketPendingTitle')} description={t('competition.overview.bracketPendingDescription')} />
          )}
          {(planned.length > 0 || defaultBestOf !== null) && (
            <div className="ov-planned">
              <h3 className="comp-subtitle">{t('competition.overview.plannedBestOf')}</h3>
              <ul className="ov-planned__list">
                {planned.map(([k, bo]) => (
                  <li key={k}>
                    <span>{roundLabel(k)}</span>
                    <Badge tone="primary">{matchLabels.bestOf(bo)}</Badge>
                  </li>
                ))}
                {defaultBestOf !== null && (
                  <li>
                    <span>{planned.length > 0 ? t('competition.overview.otherRoundsLabel') : t('competition.overview.allRounds')}</span>
                    <Badge tone="neutral">{matchLabels.bestOf(defaultBestOf)}</Badge>
                  </li>
                )}
              </ul>
            </div>
          )}
        </>
      )}
      {others.length > 0 && (
        <section className="ov-group">
          <h3 className="comp-subtitle">{bracket ? t('competition.overview.otherMatches') : t('competition.overview.matches')}</h3>
          <RoundsBoard matches={others} defaultBestOf={defaultBestOf} logos={logos} />
        </section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ default

export function RoundsStagePanel({ stage, matches, defaultBestOf, logos }: StagePanelProps) {
  const { t } = useTranslation();
  const settings = useStageCompetitionSettings(stage.id === UNASSIGNED_STAGE ? undefined : stage.id, POLL).data;
  const parts = useFormatParts(settings, defaultBestOf);
  return (
    <div className="stack">
      <StageHeader stage={stage} matches={matches} parts={[parts.bestOf, parts.qualified]} />
      {matches.length > 0 ? (
        <RoundsBoard matches={matches} defaultBestOf={defaultBestOf} logos={logos} />
      ) : (
        <EmptyState icon="calendar" title={t('competition.overview.noMatches')} />
      )}
    </div>
  );
}
