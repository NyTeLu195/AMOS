import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMatchLabels, type MatchSummaryDto } from '@/features/matches';
import { useGroups } from '@/features/tournaments/api';
import { Permissions } from '@/lib/auth/permissions';
import { useTournamentLabels } from '@/features/tournaments/labels';
import type { StageDto } from '@/features/tournaments/types';
import { useBracket, useStageCompetitionSettings, useStandings } from '../api';
import { BracketView } from '../components/BracketView';
import type { Connection } from '../components/Connectors';
import { useCompetitionLabels } from '../labels';
import type { StageCompetitionSettingsDto, TeamRef } from '../types';
import { CompactStandings, rowsFromMatches, rowsFromStandings } from './CompactStandings';
import { OVERVIEW_POLL_MS } from './hooks';
import type { TeamLogos } from './MatchCard';
import { UNASSIGNED_STAGE, compareRoundKeys, decided, expectedPools, recordKey, records, stageProgress, swissMaxRounds, swissRounds, swissStatus, swissWaiting, type WinLoss } from './model';
import { RoundBoard, RoundsBoard, type BoardColumn } from './RoundBoard';
import { SwissPoolPairingModal, type SwissPoolTarget } from './SwissPoolPairingModal';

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
  const { hasPermission } = useAuth();
  const canPair = hasPermission(Permissions.CompetitionManage) && stage.id !== UNASSIGNED_STAGE;
  const [pairing, setPairing] = useState<SwissPoolTarget | null>(null);

  const { columns, connections } = useMemo(() => {
    const isDecisive = (r: WinLoss) => (W !== null && r.wins === W - 1) || (L !== null && r.losses === L - 1);
    const poolTitle = (r: WinLoss) => (
      <>
        <span className="ov-pool__record">{recordKey(r)}</span>
        {isDecisive(r) && decisiveBo !== null && <span className="ov-pool__hint">{t('competition.overview.decisive')}</span>}
      </>
    );
    const played = swissRounds(matches);
    const cols: (BoardColumn & { round: number | null })[] = played.map(({ round, pools }) => ({
      round,
      key: String(round),
      title: round === null ? t('competition.overview.noRound') : t('competition.engine.round', { round }),
      subtitle: t('competition.overview.matchCount', { count: pools.reduce((n, p) => n + p.matches.length, 0) }),
      sections: pools.map((p) => ({
        key: p.record ? recordKey(p.record) : 'none',
        connId: p.record && round !== null ? `${round}:${recordKey(p.record)}` : undefined,
        title: p.record ? poolTitle(p.record) : undefined,
        matches: p.matches,
      })),
    }));
    // Rounds still to be paired (first to W / L: at most W + L − 1 rounds) while some team is still active.
    const max = swissMaxRounds(W, L);
    const lastRound = Math.max(0, ...played.map((r) => r.round ?? 0));
    const anyActive = matches.length === 0 || [...records(matches).values()].some((r) => swissStatus(r, W, L) === 'Active');
    if (max !== null && anyActive) {
      for (let round = lastRound + 1; round <= max; round++) {
        cols.push({
          round,
          key: `pending-${round}`,
          title: t('competition.engine.round', { round }),
          subtitle: t('competition.overview.notPaired'),
          pending: true,
          sections: expectedPools(round, W, L).map((r) => ({
            key: recordKey(r),
            connId: `${round}:${recordKey(r)}`,
            title: poolTitle(r),
            matches: [],
            placeholder: t('competition.overview.awaitingPairing'),
          })),
        });
      }
    }

    const names = new Map<string, string>();
    for (const m of matches) {
      names.set(m.teamAId, m.teamAName);
      names.set(m.teamBId, m.teamBName);
    }
    const team = (id: string) => ({ id, name: names.get(id) ?? id, logo: logos?.logo(id) });

    // A team shows in its next record pool as soon as its match is decided (1-0 / 0-1…), before the round is paired;
    // once paired it shows in the match instead. Pools of a round not paired yet keep their place (and lines).
    for (const c of cols) {
      if (c.round === null) continue;
      const waiting = swissWaiting(matches, c.round, W, L);
      for (const r of expectedPools(c.round, W, L)) {
        const key = recordKey(r);
        if (c.sections.some((s) => s.key === key)) continue;
        c.sections.push({
          key,
          connId: `${c.round}:${key}`,
          title: poolTitle(r),
          matches: [],
          placeholder: t('competition.overview.awaitingPairing'),
        });
      }
      for (const s of c.sections) {
        const ids = waiting.get(s.key);
        if (!ids?.length) continue;
        const teams = ids.map(team).sort((a, b) => a.name.localeCompare(b.name));
        s.waiting = { teams, note: t('competition.overview.awaitingPairing') };
        // Two or more teams waiting in a pool: they can be paired now, without waiting for the rest of the round.
        if (canPair && teams.length >= 2) {
          const target: SwissPoolTarget = { round: c.round, record: s.key, teamIds: teams.map((x) => x.id) };
          s.action = (
            <Button size="sm" variant="secondary" icon="plus" onClick={() => setPairing(target)}>
              {t('competition.overview.pairPool.button')}
            </Button>
          );
        }
      }
    }

    // Final records (Worlds / Major style Swiss diagram): "3-0", "3-1"… advance, "0-3", "1-3"… eliminated, drawn in
    // the column after the round that produces them (W + L − 1 rounds ⇒ one extra "results" column).
    const links: Connection[] = [];
    if (W !== null && L !== null && matches.some((m) => m.round !== null)) {
      const finals = records(matches, (m) => m.round !== null);
      const outcomes: { record: WinLoss; tone: 'advance' | 'eliminate' }[] = [];
      for (let l = 0; l < L; l++) outcomes.push({ record: { wins: W, losses: l }, tone: 'advance' });
      for (let w = W - 1; w >= 0; w--) outcomes.push({ record: { wins: w, losses: L }, tone: 'eliminate' });
      for (const o of outcomes) {
        const round = o.record.wins + o.record.losses + 1;
        let col = cols.find((c) => c.round === round);
        if (!col) {
          col = { round, key: `results-${round}`, title: t('competition.overview.results'), sections: [] };
          cols.push(col);
        }
        const teams = [...finals.entries()]
          .filter(([, r]) => r.wins === o.record.wins && r.losses === o.record.losses)
          .map(([id]) => team(id))
          .sort((a, b) => a.name.localeCompare(b.name));
        col.sections.push({
          key: `outcome-${recordKey(o.record)}`,
          connId: `${round}:${recordKey(o.record)}`,
          title: (
            <>
              <span className="ov-pool__record">{recordKey(o.record)}</span>
              <span className="ov-pool__hint">{t(o.tone === 'advance' ? 'competition.overview.advancedBox' : 'competition.overview.eliminatedBox')}</span>
            </>
          ),
          matches: [],
          placeholder: t('competition.overview.noTeamYet'),
          outcome: { tone: o.tone, teams },
        });
      }
      cols.sort((a, b) => (a.round ?? Number.MAX_SAFE_INTEGER) - (b.round ?? Number.MAX_SAFE_INTEGER));
      // Better records on top inside each column (advance boxes at the top, eliminated at the bottom).
      const rank = (connId: string | undefined) => {
        const [w, l] = (connId?.split(':')[1] ?? '0-0').split('-').map(Number);
        return { d: w - l, w };
      };
      for (const c of cols) {
        if (c.round === null) continue;
        c.sections.sort((a, b) => {
          const x = rank(a.connId);
          const y = rank(b.connId);
          return y.d - x.d || y.w - x.w;
        });
      }
      // Lines: from each record pool of round r to the pools of round r + 1 its winners / losers go to.
      const ids = new Set(cols.flatMap((c) => c.sections.map((x) => x.connId).filter(Boolean)));
      for (const c of cols) {
        if (c.round === null) continue;
        for (const sec of c.sections) {
          if (!sec.connId || sec.outcome) continue;
          const [w, l] = sec.connId.split(':')[1].split('-').map(Number);
          const winTo = `${c.round + 1}:${w + 1}-${l}`;
          const loseTo = `${c.round + 1}:${w}-${l + 1}`;
          const done = sec.matches.length > 0 && sec.matches.every(decided);
          if (ids.has(winTo)) links.push({ from: sec.connId, to: winTo, tone: 'win', dashed: !done });
          if (ids.has(loseTo)) links.push({ from: sec.connId, to: loseTo, tone: 'loss', dashed: !done });
        }
      }
    }
    return { columns: cols as BoardColumn[], connections: links };
  }, [matches, W, L, decisiveBo, t, logos, canPair]);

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
          {columns.length > 0 && <RoundBoard columns={columns} defaultBestOf={defaultBestOf} logos={logos} connections={connections} compact={connections.length > 0} />}
        </div>
        <aside className="ov-swiss__standings">
          <h3 className="comp-subtitle">{t('competition.standings.title')}</h3>
          <CompactStandings rows={rows} loading={standings.isLoading} swiss={{ winsToAdvance: W, lossesToEliminate: L }} />
        </aside>
      </div>
      {canPair && <SwissPoolPairingModal stageId={stage.id} target={pairing} onClose={() => setPairing(null)} />}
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
