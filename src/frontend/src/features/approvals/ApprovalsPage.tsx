import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, Pagination, Select, Tabs, type Column, toSortParams, type SortState } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMatch, useStaffNames } from '@/features/discipline/api';
import { useDateFormat } from '@/features/discipline/utils';
import { Permissions } from '@/lib/auth/permissions';
import { useApprovalsRealtime, useChangeRequests, usePendingCount } from './api';
import { ChangeRequestDetail, STATUS_TONE } from './ChangeRequestDetail';
import { CreateChangeRequestDialog } from './CreateChangeRequestDialog';
import { CHANGE_REQUEST_STATUSES, type ChangeRequestDto } from './types';
import './approvals.css';

const PAGE_SIZE = 25;
/** Columns the change requests API sorts by (ChangeRequestService.ListAsync). */
const SORT_KEYS = ['requestedAt', 'type', 'status'];

type View = 'pending' | 'history';

/** Change requests / approval workflow (§28): create, review (approve / reject), direct edit, history. */
export default function ApprovalsPage() {
  const { t } = useTranslation();
  const date = useDateFormat();
  const { hasPermission, me } = useAuth();
  const canReview = hasPermission(Permissions.ChangeRequestsReview);
  const canCreate = hasPermission(Permissions.ChangeRequestsCreate);
  const canDirect = hasPermission(Permissions.MatchesDirectEdit);
  const staff = useStaffNames();
  useApprovalsRealtime();

  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'history' ? 'history' : 'pending';
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [selected, setSelected] = useState<ChangeRequestDto | null>(null);
  const [creating, setCreating] = useState<'request' | 'direct' | null>(null);

  const query = useChangeRequests({ status: view === 'pending' ? 'Pending' : status || undefined, page, pageSize: PAGE_SIZE, ...toSortParams(sort) });
  const pendingCount = usePendingCount(true);
  // Prefer the latest list version of the selected request (it may have been reviewed meanwhile).
  const detail = (selected && query.data?.items.find((x) => x.id === selected.id)) ?? selected;

  const user = (id: string | null) => (!id ? '' : id === me?.id ? t('common.you') : (staff.data?.[id] ?? id.slice(0, 8)));

  const columns: Column<ChangeRequestDto>[] = [
    {
      key: 'requestedAt',
      header: t('approvals.columns.requestedAt'),
      render: (c) => (
        <>
          <span className="nowrap">{date(c.requestedAt)}</span>
          <div className="table__cell-sub">{user(c.requestedBy)}</div>
        </>
      ),
    },
    {
      key: 'type',
      header: t('approvals.fields.type'),
      sortValue: (c) => t(`approvals.types.${c.requestType}`),
      render: (c) => (
        <>
          {t(`approvals.types.${c.requestType}`)}
          {c.isDirectEdit && (
            <>
              {' '}
              <Badge tone="primary">{t('approvals.directEditBadge')}</Badge>
            </>
          )}
          <div className="table__cell-sub approvals-clamp">{c.reason}</div>
        </>
      ),
    },
    { key: 'match', header: t('approvals.fields.match'), render: (c) => <MatchCell matchId={c.matchId} />, sortable: false },
    {
      key: 'impact',
      header: t('approvals.columns.impact'),
      sortValue: (c) =>
        c.impact
          ? c.impact.affectsStandings || c.impact.affectsBracket
            ? t('approvals.impact.affectsStandings')
            : c.impact.affectsScore
              ? t('approvals.impact.affectsScore')
              : t('approvals.impact.noScore')
          : null,
      render: (c) =>
        c.impact ? (
          c.impact.affectsStandings || c.impact.affectsBracket ? (
            <Badge tone="danger">{t('approvals.impact.affectsStandings')}</Badge>
          ) : c.impact.affectsScore ? (
            <Badge tone="warning">{t('approvals.impact.affectsScore')}</Badge>
          ) : (
            <span className="subtle">{t('approvals.impact.noScore')}</span>
          )
        ) : (
          <span className="subtle">—</span>
        ),
    },
    {
      key: 'status',
      header: t('common.status'),
      sortValue: (c) => t(`approvals.statuses.${c.status}`),
      render: (c) => (
        <>
          <Badge tone={STATUS_TONE[c.status] ?? 'neutral'}>{t(`approvals.statuses.${c.status}`)}</Badge>
          {c.reviewedBy && !c.isDirectEdit && <div className="table__cell-sub">{user(c.reviewedBy)}</div>}
        </>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (c) => (
        <Button size="sm" variant={c.status === 'Pending' && canReview ? 'primary' : 'ghost'} icon="eye" onClick={() => setSelected(c)}>
          {c.status === 'Pending' && canReview ? t('approvals.review.review') : t('common.details')}
        </Button>
      ),
    },
  ];

  return (
    <div className="page approvals">
      <PageHeader
        title={t('approvals.title')}
        subtitle={canReview ? t('approvals.subtitleReviewer') : t('approvals.subtitleRequester')}
        actions={
          <>
            {canDirect && (
              <Button icon="edit" variant="danger-ghost" onClick={() => setCreating('direct')}>
                {t('approvals.create.direct')}
              </Button>
            )}
            {canCreate && (
              <Button icon="plus" variant="primary" onClick={() => setCreating('request')}>
                {t('approvals.create.open')}
              </Button>
            )}
          </>
        }
      />
      <Tabs
        items={[
          { id: 'pending', label: `${t('approvals.views.pending')}${pendingCount.data ? ` (${pendingCount.data})` : ''}` },
          { id: 'history', label: canReview ? t('approvals.views.history') : t('approvals.views.mine') },
        ]}
        value={view}
        onChange={(id) => {
          setPage(1);
          const next = new URLSearchParams(params);
          next.set('view', id);
          setParams(next, { replace: true });
        }}
      />
      <Card flush>
        {view === 'history' && (
          <div className="toolbar">
            <Select
              label={t('common.status')}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              options={[{ value: '', label: t('approvals.allStatuses') }, ...CHANGE_REQUEST_STATUSES.map((s) => ({ value: s, label: t(`approvals.statuses.${s}`) }))]}
            />
          </div>
        )}
        <DataTable
          columns={columns}
          rows={query.data?.items}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: SORT_KEYS }}
          rowKey={(c) => c.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowClassName={(c) => (c.status === 'Pending' && canReview ? 'table__row--highlight' : undefined)}
          empty={<EmptyState title={view === 'pending' ? t('approvals.emptyPending') : t('approvals.emptyHistory')} />}
        />
        {query.data && query.data.totalCount > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.totalCount} onPage={setPage} />}
      </Card>

      <ChangeRequestDetail request={detail} onClose={() => setSelected(null)} />
      <CreateChangeRequestDialog
        open={creating !== null}
        mode={creating ?? 'request'}
        onClose={() => setCreating(null)}
        onCreated={(cr) => {
          const target: View = cr.status === 'Pending' ? 'pending' : 'history';
          if (target !== view) {
            const next = new URLSearchParams(params);
            next.set('view', target);
            setParams(next, { replace: true });
          }
          setSelected(cr);
        }}
      />
    </div>
  );
}

function MatchCell({ matchId }: { matchId: string | null }) {
  const match = useMatch(matchId);
  if (!matchId) return <span className="subtle">—</span>;
  if (!match.data) return <span className="mono subtle">{matchId.slice(0, 8)}</span>;
  return (
    <>
      <span className="mono">{match.data.code}</span>
      <div className="table__cell-sub">
        {match.data.teamAName} – {match.data.teamBName}
      </div>
    </>
  );
}
