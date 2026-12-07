import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, EmptyState, Input, Pagination, useToast, type Column, toSortParams, type SortState } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { participantRoots, teamsApi, useTeams } from '../api';
import { EntityImage, useDebounced } from '../components/shared';
import { TeamFormModal } from '../components/TeamFormModal';
import { statusTone, useTeamLabels } from '../labels';
import type { TeamDto, TeamRequest } from '../types';
import { TeamsSectionHeader } from './TeamsSectionHeader';

const PAGE_SIZE = 50;
/** Columns the teams API sorts by (ParticipantService.ListTeamsAsync). */
const SORT_KEYS = ['team', 'code', 'country', 'account', 'status'];

export function TeamsListView() {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const toast = useToast();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TeamsManage);
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput.trim());
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [editing, setEditing] = useState<TeamDto | null | undefined>(undefined);

  useEffect(() => setPage(1), [search]);

  const query = useTeams({ search: search || undefined, page, pageSize: PAGE_SIZE, ...toSortParams(sort) });
  const create = useInvalidatingMutation(teamsApi.createTeam, participantRoots);
  const update = useInvalidatingMutation(({ id, body }: { id: string; body: TeamRequest }) => teamsApi.updateTeam(id, body), participantRoots);

  const submit = async (body: TeamRequest) => {
    if (editing) {
      const saved = await update.mutateAsync({ id: editing.id, body });
      toast.success(t('teams.teams.updated', { name: saved.shortName }));
    } else {
      const saved = await create.mutateAsync(body);
      toast.success(t('teams.teams.created', { name: saved.shortName }));
      navigate(`/teams/${saved.id}`);
    }
  };

  const columns: Column<TeamDto>[] = [
    {
      key: 'team',
      header: t('teams.teams.columns.team'),
      sortValue: (tm) => tm.shortName,
      render: (tm) => (
        <div className="entity-cell">
          <EntityImage path={tm.logoPath} alt={tm.shortName} />
          <div>
            <Link to={`/teams/${tm.id}`} className="strong">
              {tm.shortName}
            </Link>
            <div className="table__cell-sub">{tm.fullName}</div>
          </div>
        </div>
      ),
    },
    { key: 'code', header: t('teams.fields.code'), render: (tm) => <span className="mono">{tm.code}</span> },
    { key: 'country', header: t('teams.fields.countryRegion'), sortValue: (tm) => tm.countryRegion, render: (tm) => tm.countryRegion ?? <span className="muted">—</span> },
    {
      key: 'account',
      header: t('teams.fields.account'),
      sortValue: (tm) => tm.accountUserName ?? t('teams.teams.noAccount'),
      render: (tm) => (tm.accountUserName ? <span className="mono">{tm.accountUserName}</span> : <Badge tone="warning">{t('teams.teams.noAccount')}</Badge>),
    },
    {
      key: 'status',
      header: t('fields.status'),
      sortValue: (tm) => labels.teamStatus(tm.status),
      render: (tm) => (
        <Badge tone={statusTone(tm.status)} dot>
          {labels.teamStatus(tm.status)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (tm) => (
        <div className="row">
          {canManage && (
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(tm)}>
              {t('common.edit')}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon="chevronRight" onClick={() => navigate(`/teams/${tm.id}`)}>
            {t('common.details')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="page">
      <TeamsSectionHeader
        actions={
          canManage && (
            <Button variant="primary" icon="plus" onClick={() => setEditing(null)}>
              {t('teams.teams.create')}
            </Button>
          )
        }
      />
      <Card flush>
        <div className="toolbar">
          <div className="toolbar__search">
            <Input
              type="search"
              label={t('common.search')}
              placeholder={t('teams.teams.searchPlaceholder')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <div className="grow" />
          <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
            {t('common.refresh')}
          </Button>
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items}
          rowKey={(tm) => tm.id}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: SORT_KEYS }}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          empty={<EmptyState icon="users" title={search ? t('teams.teams.emptySearch') : t('teams.teams.empty')} />}
        />
        {query.data && query.data.totalCount > 0 && (
          <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.totalCount} onPage={setPage} />
        )}
      </Card>
      <TeamFormModal open={editing !== undefined} team={editing ?? null} onClose={() => setEditing(undefined)} onSubmit={submit} />
    </div>
  );
}
