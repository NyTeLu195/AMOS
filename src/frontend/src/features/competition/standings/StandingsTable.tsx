import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, BadgeList, Button, DataTable, Icon, type Column } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { TeamCell } from '../components/TeamCell';
import { QUALIFICATION_TONE, signed, teamLabel, useCompetitionLabels } from '../labels';
import type { StandingRowDto, StandingsTableDto } from '../types';

function Abbr({ k }: { k: string }) {
  const { t } = useTranslation();
  return <abbr title={t(`competition.standings.columnsLong.${k}`)}>{t(`competition.standings.columns.${k}`)}</abbr>;
}

/** Standings with every §32 metric, the three ranks (§34) and per-team flags. */
export function StandingsTable({
  table,
  loading,
  error,
  onRetry,
  onExplain,
  onRestoreRank,
}: {
  table: StandingsTableDto | undefined;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  onExplain: (row: StandingRowDto) => void;
  /** Present when the user may restore the automatic rank of one team. */
  onRestoreRank?: (row: StandingRowDto) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const labels = useCompetitionLabels();
  const rows = useMemo(
    () => (table ? [...table.rows].sort((a, b) => a.effectiveRank - b.effectiveRank || a.calculatedRank - b.calculatedRank) : undefined),
    [table],
  );

  const num = (n: number | null | undefined) => (n === null || n === undefined ? '—' : fmt.number(n));
  const tower = (r: StandingRowDto, n: number | null) =>
    r.towerDataComplete && n !== null ? (
      fmt.number(n)
    ) : (
      <span className="comp-incomplete" title={t('competition.standings.towerIncomplete')}>
        —<Icon name="alert" size={12} />
      </span>
    );

  const columns: Column<StandingRowDto>[] = [
    {
      key: 'rank',
      header: t('competition.standings.columns.rank'),
      className: 'comp-rank-cell',
      sortValue: (r) => r.effectiveRank,
      render: (r) => (
        <span className="comp-rank">
          {r.effectiveRank}
          {r.manualRank !== null && <span title={t('competition.standings.manualRankSet')}><Icon name="edit" size={12} /></span>}
        </span>
      ),
    },
    { key: 'team', header: t('competition.standings.columns.team'), render: (r) => <TeamCell team={r.team} showCode />, sortValue: (r) => teamLabel(r.team) },
    { key: 'mp', header: <Abbr k="mp" />, className: 'num', render: (r) => num(r.matchesPlayed), sortValue: (r) => r.matchesPlayed },
    { key: 'w', header: <Abbr k="w" />, className: 'num', render: (r) => num(r.matchesWon), sortValue: (r) => r.matchesWon },
    { key: 'l', header: <Abbr k="l" />, className: 'num', render: (r) => num(r.matchesLost), sortValue: (r) => r.matchesLost },
    { key: 'gw', header: <Abbr k="gw" />, className: 'num', render: (r) => num(r.gamesWon), sortValue: (r) => r.gamesWon },
    { key: 'gl', header: <Abbr k="gl" />, className: 'num', render: (r) => num(r.gamesLost), sortValue: (r) => r.gamesLost },
    { key: 'gd', header: <Abbr k="gd" />, className: 'num', render: (r) => signed(r.gameDifference, fmt.number), sortValue: (r) => r.gameDifference },
    { key: 'base', header: <Abbr k="base" />, className: 'num', render: (r) => num(r.basePoints), sortValue: (r) => r.basePoints },
    {
      key: 'ded',
      header: <Abbr k="ded" />,
      className: 'num',
      sortValue: (r) => -Math.abs(r.deductionPoints),
      render: (r) => (r.deductionPoints ? <span className="comp-neg">−{fmt.number(Math.abs(r.deductionPoints))}</span> : <span className="subtle">0</span>),
    },
    {
      key: 'adj',
      header: <Abbr k="adj" />,
      className: 'num',
      sortValue: (r) => r.adjustmentPoints,
      render: (r) =>
        r.adjustmentPoints ? (
          <span className={r.adjustmentPoints < 0 ? 'comp-neg' : 'comp-pos'}>{signed(r.adjustmentPoints, fmt.number)}</span>
        ) : (
          <span className="subtle">0</span>
        ),
    },
    { key: 'pts', header: <Abbr k="pts" />, className: 'num comp-strong', render: (r) => num(r.rankingPoints), sortValue: (r) => r.rankingPoints },
    { key: 'td', header: <Abbr k="td" />, className: 'num', render: (r) => tower(r, r.towersDestroyed), sortValue: (r) => (r.towerDataComplete ? r.towersDestroyed : null) },
    { key: 'tl', header: <Abbr k="tl" />, className: 'num', render: (r) => tower(r, r.towersLost), sortValue: (r) => (r.towerDataComplete ? r.towersLost : null) },
    { key: 'tdiff', header: <Abbr k="tdiff" />, className: 'num', render: (r) => (r.towerDifference === null ? tower(r, null) : signed(r.towerDifference, fmt.number)), sortValue: (r) => r.towerDifference },
    { key: 'calc', header: <Abbr k="calc" />, className: 'num', render: (r) => r.calculatedRank, sortValue: (r) => r.calculatedRank },
    {
      key: 'manual',
      header: <Abbr k="manual" />,
      className: 'num',
      sortValue: (r) => r.manualRank,
      render: (r) =>
        r.manualRank !== null ? (
          <span title={r.manualRankReason ?? undefined} className="comp-strong">
            {r.manualRank}
          </span>
        ) : (
          <span className="subtle">—</span>
        ),
    },
    {
      key: 'official',
      header: <Abbr k="official" />,
      className: 'num',
      sortValue: (r) => r.officialRank,
      render: (r) =>
        r.officialRank !== null ? (
          <span>
            {r.officialRank}
            {r.officialRankIsManual && (
              <span className="table__cell-sub">{t('competition.standings.officialManual')}</span>
            )}
          </span>
        ) : (
          <span className="subtle">—</span>
        ),
    },
    {
      key: 'flags',
      header: t('competition.standings.columns.flags'),
      sortValue: (r) =>
        [
          r.rankWarning && t('competition.standings.rankWarning'),
          r.isPendingTieBreak && t('competition.standings.pendingTieBreak'),
          r.isDisqualified && t('competition.standings.disqualified'),
          !r.towerDataComplete && t('competition.standings.towerIncompleteShort'),
        ]
          .filter(Boolean)
          .join(', '),
      render: (r) => (
        <BadgeList>
          {r.rankWarning && (
            <Badge tone="warning" title={t('competition.standings.rankWarningHint')}>
              {t('competition.standings.rankWarning')}
            </Badge>
          )}
          {r.isPendingTieBreak && (
            <Badge tone="danger" title={r.tieGroup !== null ? t('competition.standings.tieGroup', { group: r.tieGroup }) : undefined}>
              {t('competition.standings.pendingTieBreak')}
            </Badge>
          )}
          {r.isDisqualified && <Badge tone="danger">{t('competition.standings.disqualified')}</Badge>}
          {!r.towerDataComplete && <Badge tone="neutral">{t('competition.standings.towerIncompleteShort')}</Badge>}
        </BadgeList>
      ),
    },
    {
      key: 'qualification',
      header: t('competition.standings.columns.qualification'),
      sortValue: (r) => labels.qualification(r.qualificationStatus),
      render: (r) => (
        <span title={r.qualificationReason ?? undefined}>
          <Badge tone={QUALIFICATION_TONE[r.qualificationStatus]}>{labels.qualification(r.qualificationStatus)}</Badge>
          <span className="table__cell-sub">{labels.source(r.qualificationSource)}</span>
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (r) => (
        <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
          <Button size="sm" variant="ghost" icon="info" onClick={() => onExplain(r)}>
            {t('competition.standings.explain')}
          </Button>
          {onRestoreRank && r.manualRank !== null && (
            <Button size="sm" variant="ghost" icon="refresh" iconOnly label={t('competition.standings.restoreOne')} onClick={() => onRestoreRank(r)} />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="comp-standings">
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.teamId}
        loading={loading}
        error={error}
        onRetry={onRetry}
        empty={t('competition.standings.noTeams')}
        rowClassName={(r) =>
          [r.isPendingTieBreak ? 'comp-row--tie' : '', r.rankWarning ? 'comp-row--warn' : '', r.qualificationStatus === 'Eliminated' ? 'comp-row--out' : '']
            .filter(Boolean)
            .join(' ') || undefined
        }
      />
    </div>
  );
}
