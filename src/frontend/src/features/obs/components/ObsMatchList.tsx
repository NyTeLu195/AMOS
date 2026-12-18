import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, DataTable, Pagination, type Column, toSortParams, type SortState } from '@/components/ui';
import { MatchStatusBadge, ResultTypeBadge, TeamLogo, useMatches, useMatchLabels, type MatchStatus, type MatchSummaryDto } from '@/features/matches';
import { PendingBracketTable } from '@/features/competition/components/PendingBracketTable';
import { useFormat } from '@/i18n/helpers';

const PAGE_SIZE = 20;
/** Columns the matches API sorts by (ScheduleService.ListAsync). */
const SORT_KEYS = ['code', 'time', 'status'];

/** Match history (Completed) or upcoming schedule (Scheduled + prepared) for the OBS match selector (§36). */
export function ObsMatchList({ status, onSelect, selectedId }: { status: 'Completed' | MatchStatus[]; onSelect: (id: string) => void; selectedId: string | null }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const query = useMatches({ status, page, pageSize: PAGE_SIZE, ...toSortParams(sort) });

  const teamCell = (m: MatchSummaryDto) => (
    <div className="obs-list__teams">
      <TeamLogo src={m.teamALogo} name={m.teamAName} size={24} />
      <strong>{m.teamAName}</strong>
      <span className="obs-list__score">{status === 'Completed' ? `${m.teamAScore} – ${m.teamBScore}` : t('matches.vs')}</span>
      <strong>{m.teamBName}</strong>
      <TeamLogo src={m.teamBLogo} name={m.teamBName} size={24} />
    </div>
  );

  const columns: Column<MatchSummaryDto>[] = [
    { key: 'code', header: t('obs.list.code'), render: (m) => <span className="mono">{m.code}</span>, width: 160 },
    { key: 'teams', header: t('obs.list.teams'), sortValue: (m) => `${m.teamAName} ${m.teamBName}`, render: teamCell },
    { key: 'bo', header: t('obs.list.format'), sortValue: (m) => m.bestOf, render: (m) => labels.bestOf(m.bestOf), width: 70 },
    {
      key: 'time',
      header: status === 'Completed' ? t('obs.list.endedAt') : t('obs.list.scheduledAt'),
      sortValue: (m) => (status === 'Completed' ? (m.actualEndTime ?? m.scheduledStartTime) : m.scheduledStartTime),
      render: (m) => fmt.dateTime(status === 'Completed' ? (m.actualEndTime ?? m.scheduledStartTime) : m.scheduledStartTime),
      width: 180,
    },
    {
      key: 'status',
      header: t('common.status'),
      sortValue: (m) => labels.matchStatus(m.status),
      render: (m) => (
        <div className="row">
          <MatchStatusBadge status={m.status} />
          <ResultTypeBadge resultType={m.resultType} />
        </div>
      ),
      width: 200,
    },
    {
      key: 'actions',
      header: '',
      className: 'table__actions',
      render: (m) => (
        <Button size="sm" variant={m.id === selectedId ? 'primary' : 'secondary'} icon="eye" onClick={() => onSelect(m.id)}>
          {t('obs.list.view')}
        </Button>
      ),
      width: 110,
    },
  ];

  return (
    <div className="stack">
      <Card title={status === 'Completed' ? t('obs.tabs.history') : t('obs.tabs.schedule')} flush>
        <DataTable
          columns={columns}
          rows={query.data?.items}
          rowKey={(m) => m.id}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: SORT_KEYS }}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          empty={status === 'Completed' ? t('obs.list.emptyHistory') : t('obs.list.emptySchedule')}
        />
        {query.data && query.data.totalCount > PAGE_SIZE && (
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.totalCount} onPage={setPage} />
        )}
      </Card>
      {status !== 'Completed' && <PendingBracketTable />}
    </div>
  );
}
