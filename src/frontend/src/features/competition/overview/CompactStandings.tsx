import { useTranslation } from 'react-i18next';
import { Badge, BadgeList, DataTable, type BadgeTone, type Column } from '@/components/ui';
import type { MatchSummaryDto } from '@/features/matches';
import { useFormat } from '@/i18n/helpers';
import { TeamCell } from '../components/TeamCell';
import { QUALIFICATION_TONE, signed, teamLabel, useCompetitionLabels } from '../labels';
import type { QualificationStatus, StandingsTableDto, TeamRef } from '../types';
import { compareRecords, records, swissStatus, type SwissStatus } from './model';

export interface OverviewRow {
  teamId: string;
  team: TeamRef;
  rank: number | null;
  played: number;
  wins: number;
  losses: number;
  gameDiff: number | null;
  points: number | null;
  qualification: QualificationStatus | null;
  pendingTieBreak: boolean;
}

const SWISS_TONE: Record<SwissStatus, BadgeTone> = { Active: 'info', Advanced: 'success', Eliminated: 'danger' };

/** Rows of a standings table (official order). */
export function rowsFromStandings(table: StandingsTableDto): OverviewRow[] {
  return [...table.rows]
    .sort((a, b) => a.effectiveRank - b.effectiveRank || a.calculatedRank - b.calculatedRank)
    .map((r) => ({
      teamId: r.teamId,
      team: r.team,
      rank: r.effectiveRank,
      played: r.matchesPlayed,
      wins: r.matchesWon,
      losses: r.matchesLost,
      gameDiff: r.gameDifference,
      points: r.rankingPoints,
      qualification: r.qualificationStatus,
      pendingTieBreak: r.isPendingTieBreak,
    }));
}

/** Fallback rows computed from the matches (standings not readable / not calculated): by record. */
export function rowsFromMatches(matches: readonly MatchSummaryDto[], ref: (id: string, name: string, logo: string | null) => TeamRef): OverviewRow[] {
  const names = new Map<string, { name: string; logo: string | null }>();
  matches.forEach((m) => {
    names.set(m.teamAId, { name: m.teamAName, logo: m.teamALogo });
    names.set(m.teamBId, { name: m.teamBName, logo: m.teamBLogo });
  });
  return [...records(matches).entries()]
    .sort(([, a], [, b]) => compareRecords(a, b))
    .map(([teamId, r]) => ({
      teamId,
      team: ref(teamId, names.get(teamId)?.name ?? '', names.get(teamId)?.logo ?? null),
      rank: null,
      played: r.wins + r.losses,
      wins: r.wins,
      losses: r.losses,
      gameDiff: null,
      points: null,
      qualification: null,
      pendingTieBreak: false,
    }));
}

/**
 * Compact read-only standings. `swiss` shows W–L with Advanced / Eliminated / Active (from the stage limits);
 * otherwise MP / W / L / GD / Pts. Qualification is shown when decided.
 */
export function CompactStandings({
  rows,
  loading,
  error,
  onRetry,
  swiss,
}: {
  rows: OverviewRow[] | undefined;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  swiss?: { winsToAdvance: number | null | undefined; lossesToEliminate: number | null | undefined };
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const labels = useCompetitionLabels();
  const num = (n: number | null) => (n === null ? '—' : fmt.number(n));

  const status = (r: OverviewRow) => {
    const s = swiss ? swissStatus(r, swiss.winsToAdvance, swiss.lossesToEliminate) : null;
    // Qualification adds information only when decided and not already said by the Swiss status.
    const sameAsSwiss = (s === 'Advanced' && r.qualification === 'Qualified') || (s === 'Eliminated' && r.qualification === 'Eliminated');
    const showQualification = r.qualification && r.qualification !== 'Pending' && !sameAsSwiss;
    return (
      <BadgeList>
        {s && <Badge tone={SWISS_TONE[s]}>{t(`competition.engine.swiss.statuses.${s}`)}</Badge>}
        {showQualification && <Badge tone={QUALIFICATION_TONE[r.qualification!]}>{labels.qualification(r.qualification!)}</Badge>}
        {/* Before any match every team ties; the live calculation flags them all as pending a tie-break. */}
        {r.pendingTieBreak && r.played > 0 && <Badge tone="warning">{t('competition.standings.pendingTieBreak')}</Badge>}
      </BadgeList>
    );
  };

  const columns: Column<OverviewRow>[] = [
    { key: 'rank', header: '#', className: 'num ov-rank', render: (r) => r.rank ?? '—' },
    { key: 'team', header: t('competition.standings.columns.team'), render: (r) => <TeamCell team={r.team} size={20} />, sortValue: (r) => teamLabel(r.team) },
    ...(swiss
      ? [
          {
            key: 'wl',
            header: <abbr title={t('competition.engine.swiss.recordLong')}>{t('competition.engine.swiss.record')}</abbr>,
            className: 'num nowrap comp-strong',
            render: (r: OverviewRow) => `${r.wins}–${r.losses}`,
            sortValue: (r: OverviewRow) => r.wins * 1000 - r.losses,
          },
        ]
      : [
          { key: 'mp', header: t('competition.standings.columns.mp'), className: 'num', render: (r: OverviewRow) => num(r.played), sortValue: (r: OverviewRow) => r.played },
          { key: 'w', header: t('competition.standings.columns.w'), className: 'num', render: (r: OverviewRow) => num(r.wins), sortValue: (r: OverviewRow) => r.wins },
          { key: 'l', header: t('competition.standings.columns.l'), className: 'num', render: (r: OverviewRow) => num(r.losses), sortValue: (r: OverviewRow) => r.losses },
        ]),
    { key: 'gd', header: t('competition.standings.columns.gd'), className: 'num', render: (r) => (r.gameDiff === null ? '—' : signed(r.gameDiff, fmt.number)), sortValue: (r) => r.gameDiff },
    ...(swiss ? [] : [{ key: 'pts', header: t('competition.standings.columns.pts'), className: 'num comp-strong', render: (r: OverviewRow) => num(r.points), sortValue: (r: OverviewRow) => r.points }]),
    { key: 'status', header: t('competition.overview.status'), render: status, sortable: false },
  ];

  return (
    <div className="comp-standings ov-standings">
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.teamId}
        loading={loading}
        error={error}
        onRetry={onRetry}
        empty={<p className="subtle ov-empty-line">{t('competition.standings.noTeams')}</p>}
        rowClassName={(r) => {
          const s = swiss ? swissStatus(r, swiss.winsToAdvance, swiss.lossesToEliminate) : null;
          return s === 'Eliminated' || r.qualification === 'Eliminated' ? 'comp-row--out' : undefined;
        }}
      />
    </div>
  );
}
