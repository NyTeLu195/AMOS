import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, DataTable, EmptyState, ErrorState, Input, LoadingState, type Column } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import {
  MatchStatusBadge,
  UPCOMING_MATCH_STATUSES,
  TeamLogo,
  useCurrentMatch,
  useMatch,
  useMatchLabels,
  useMatches,
  type Guid,
  type MatchStatus,
  type MatchSummaryDto,
} from '@/features/matches';
import { PendingBracketTable } from '@/features/competition/components/PendingBracketTable';
import { normalizeText } from '../logic';

function Teams({ m }: { m: MatchSummaryDto }) {
  const { t } = useTranslation();
  return (
    <span className="ref-teams">
      <TeamLogo src={m.teamALogo} name={m.teamAName} size={22} />
      <strong>{m.teamAName}</strong>
      <span className="subtle">{t('matches.vs')}</span>
      <TeamLogo src={m.teamBLogo} name={m.teamBName} size={22} />
      <strong>{m.teamBName}</strong>
    </span>
  );
}

/**
 * Match picker (§16, §45.1): the active match first (only one system-wide), then the scheduled matches of the
 * tournaments assigned to this Referee (the server filters by assignment).
 */
const UPCOMING: MatchStatus[] = [...UPCOMING_MATCH_STATUSES];

export function MatchPicker({ onOpen }: { onOpen: (matchId: Guid) => void }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const [search, setSearch] = useState('');
  const current = useCurrentMatch();
  const active = useMatch(current.data ?? null);
  // Prepared matches stay listed: they can be prepared while another is run (ADR-049).
  const scheduled = useMatches({ status: UPCOMING, pageSize: 100 });

  const rows = useMemo(() => {
    const q = normalizeText(search);
    return (scheduled.data?.items ?? []).filter(
      (m) => !q || normalizeText(`${m.code} ${m.teamAName} ${m.teamBName} ${m.description ?? ''}`).includes(q),
    );
  }, [scheduled.data, search]);

  const columns: Column<MatchSummaryDto>[] = [
    { key: 'code', header: t('referee.picker.code'), className: 'nowrap', render: (m) => <span className="mono">{m.code}</span> },
    { key: 'teams', header: t('referee.picker.teams'), sortValue: (m) => `${m.teamAName} ${m.teamBName}`, render: (m) => <Teams m={m} /> },
    {
      key: 'format',
      header: t('referee.picker.format'),
      className: 'nowrap',
      sortValue: (m) => m.bestOf,
      render: (m) => (
        <span>
          {labels.bestOf(m.bestOf)}
          <span className="table__cell-sub">{labels.matchKind(m.kind)}</span>
        </span>
      ),
    },
    {
      key: 'time',
      header: t('referee.picker.time'),
      className: 'nowrap',
      sortValue: (m) => m.scheduledStartTime,
      render: (m) => (m.scheduledStartTime ? fmt.dateTime(m.scheduledStartTime) : <span className="subtle">{t('referee.picker.noTime')}</span>),
    },
    { key: 'status', header: t('common.status'), sortValue: (m) => labels.matchStatus(m.status), render: (m) => <MatchStatusBadge status={m.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'table__actions',
      render: (m) => (
        <Button size="sm" variant="primary" icon="chevronRight" onClick={() => onOpen(m.id)}>
          {t('referee.picker.open')}
        </Button>
      ),
    },
  ];

  return (
    <div className="stack">
      <Card title={t('referee.picker.activeTitle')}>
        {current.isLoading || (current.data && active.isLoading) ? (
          <LoadingState />
        ) : current.data && active.data ? (
          <div className="ref-active">
            <div className="stack-sm">
              <Teams m={active.data} />
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span className="mono">{active.data.code}</span>
                <MatchStatusBadge status={active.data.status} />
                <span className="subtle">
                  {labels.bestOf(active.data.bestOf)} · {active.data.teamAScore} – {active.data.teamBScore}
                </span>
              </div>
            </div>
            <Button variant="primary" icon="whistle" onClick={() => onOpen(active.data!.id)}>
              {t('referee.picker.openActive')}
            </Button>
          </div>
        ) : current.data && active.error ? (
          <ErrorState error={active.error} onRetry={() => void active.refetch()} />
        ) : (
          <div className="subtle">{t('referee.picker.noActive')}</div>
        )}
      </Card>
      <Card title={t('referee.picker.scheduledTitle')} subtitle={t('referee.picker.scheduledHint')} flush>
        <div className="toolbar">
          <div className="toolbar__search">
            <Input type="search" placeholder={t('referee.picker.search')} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('common.search')} />
          </div>
        </div>
        {scheduled.error && !scheduled.data ? (
          <ErrorState error={scheduled.error} onRetry={() => void scheduled.refetch()} />
        ) : scheduled.isLoading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(m) => m.id}
            serverPaged={scheduled.data}
            empty={<EmptyState icon="calendar" title={t('referee.picker.empty')} />}
          />
        )}
      </Card>
      <PendingBracketTable filter={{ search }} />
    </div>
  );
}
