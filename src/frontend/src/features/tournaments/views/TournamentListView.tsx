import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, EmptyState, Input, PageHeader, Select, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { asUtc, EntityImage } from '@/features/teams/components/shared';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useTournaments } from '../api';
import { TournamentFormModal } from '../components/forms';
import { tournamentStatusTone, useTournamentLabels } from '../labels';
import { TOURNAMENT_STATUSES, type TournamentDto } from '../types';

export function TournamentListView() {
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const fmt = useFormat();
  const toast = useToast();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TournamentsManage);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);

  const query = useTournaments();
  const create = useInvalidatingMutation(tournamentsApi.create, [tournamentKeys.all]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return query.data?.filter(
      (x) =>
        (!status || x.status === status) &&
        (!s || x.name.toLowerCase().includes(s) || x.code.toLowerCase().includes(s) || (x.shortName ?? '').toLowerCase().includes(s)),
    );
  }, [query.data, search, status]);

  const columns: Column<TournamentDto>[] = [
    {
      key: 'name',
      header: t('tournaments.list.columns.tournament'),
      render: (x) => (
        <div className="entity-cell">
          <EntityImage path={x.logoPath} alt={x.name} icon="trophy" />
          <div>
            <Link to={`/tournaments/${x.id}`} className="strong">
              {x.name}
            </Link>
            {x.shortName && <div className="table__cell-sub">{x.shortName}</div>}
          </div>
        </div>
      ),
    },
    { key: 'code', header: t('tournaments.fields.code'), render: (x) => <span className="mono">{x.code}</span> },
    {
      key: 'status',
      header: t('fields.status'),
      sortValue: (x) => TOURNAMENT_STATUSES.indexOf(x.status),
      render: (x) => (
        <Badge tone={tournamentStatusTone(x.status)} dot>
          {labels.tournamentStatus(x.status)}
        </Badge>
      ),
    },
    { key: 'createdAt', header: t('tournaments.list.columns.createdAt'), className: 'nowrap', render: (x) => fmt.dateTime(asUtc(x.createdAt)) },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (x) => (
        <Button size="sm" variant="ghost" icon="chevronRight" onClick={() => navigate(`/tournaments/${x.id}`)}>
          {t('common.details')}
        </Button>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={t('nav.tournaments')}
        subtitle={t('tournaments.list.subtitle')}
        actions={
          <>
            <Button icon="lock" onClick={() => navigate('/tournaments/system-default')}>
              {t('tournaments.systemDefault.title')}
            </Button>
            {canManage && (
              <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
                {t('tournaments.list.create')}
              </Button>
            )}
          </>
        }
      />
      <Card flush>
        <div className="toolbar">
          <div className="toolbar__search">
            <Input type="search" label={t('common.search')} placeholder={t('tournaments.list.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select
            label={t('fields.status')}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[{ value: '', label: t('common.all') }, ...TOURNAMENT_STATUSES.map((s) => ({ value: s, label: labels.tournamentStatus(s) }))]}
          />
          <div className="grow" />
          <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
            {t('common.refresh')}
          </Button>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(x) => x.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          empty={
            <EmptyState
              icon="trophy"
              title={query.data?.length ? t('tournaments.list.emptySearch') : t('tournaments.list.empty')}
              description={!query.data?.length && !canManage ? t('tournaments.list.emptyReferee') : undefined}
            />
          }
        />
      </Card>
      <TournamentFormModal
        open={creating}
        tournament={null}
        onClose={() => setCreating(false)}
        onSubmit={async (body) => {
          const created = await create.mutateAsync(body);
          toast.success(t('tournaments.list.created', { name: created.name }));
          navigate(`/tournaments/${created.id}`);
        }}
      />
    </div>
  );
}
