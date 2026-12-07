import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, EmptyState, Input, Pagination, Select, useToast, type Column, toSortParams, type SortState } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { participantRoots, teamsApi, usePlayers, useTeams } from '../api';
import { PlayerFormModal } from '../components/PlayerFormModal';
import { EntityImage, useDebounced } from '../components/shared';
import { statusTone, useTeamLabels } from '../labels';
import type { PlayerDto, PlayerRequest } from '../types';
import { TeamsSectionHeader } from './TeamsSectionHeader';

const PAGE_SIZE = 50;
/** Columns the players API sorts by (ParticipantService.ListPlayersAsync). */
const SORT_KEYS = ['player', 'positions', 'team', 'nationality', 'status'];

export function PlayersListView() {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const toast = useToast();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.PlayersManage);
  const [params, setParams] = useSearchParams();
  const teamId = params.get('teamId') ?? '';
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput.trim());
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [editing, setEditing] = useState<PlayerDto | null | undefined>(undefined);

  useEffect(() => setPage(1), [search, teamId]);

  const teams = useTeams({ page: 1, pageSize: 200 });
  const query = usePlayers({ search: search || undefined, teamId: teamId || undefined, page, pageSize: PAGE_SIZE, ...toSortParams(sort) });
  const create = useInvalidatingMutation(teamsApi.createPlayer, participantRoots);
  const update = useInvalidatingMutation(({ id, body }: { id: string; body: PlayerRequest }) => teamsApi.updatePlayer(id, body), participantRoots);

  const submit = async (body: PlayerRequest) => {
    if (editing) {
      const saved = await update.mutateAsync({ id: editing.id, body });
      toast.success(t('teams.players.updated', { name: saved.inGameName }));
    } else {
      const saved = await create.mutateAsync(body);
      toast.success(t('teams.players.created', { name: saved.inGameName }));
    }
  };

  const columns: Column<PlayerDto>[] = [
    {
      key: 'player',
      header: t('teams.fields.player'),
      sortValue: (p) => p.inGameName,
      render: (p) => (
        <div className="entity-cell">
          <EntityImage path={p.avatarPath} alt={p.inGameName} icon="user" round />
          <div>
            <Link to={`/teams/players/${p.id}`} className="strong">
              {p.inGameName}
            </Link>
            <div className="table__cell-sub">{p.fullName}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'positions',
      header: t('teams.players.positions'),
      sortValue: (p) => labels.position(p.primaryPosition),
      render: (p) => (
        <>
          {labels.position(p.primaryPosition)}
          {p.secondaryPosition && <div className="table__cell-sub">{labels.position(p.secondaryPosition)}</div>}
        </>
      ),
    },
    {
      key: 'team',
      header: t('teams.fields.currentTeam'),
      sortValue: (p) => (p.currentTeamId ? p.currentTeamName : t('teams.players.freeAgent')),
      render: (p) => (p.currentTeamId ? <Link to={`/teams/${p.currentTeamId}`}>{p.currentTeamName}</Link> : <span className="muted">{t('teams.players.freeAgent')}</span>),
    },
    { key: 'nationality', header: t('teams.fields.nationality'), render: (p) => p.nationality ?? <span className="muted">—</span> },
    {
      key: 'status',
      header: t('fields.status'),
      sortValue: (p) => labels.playerStatus(p.status),
      render: (p) => (
        <Badge tone={statusTone(p.status)} dot>
          {labels.playerStatus(p.status)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (p) => (
        <div className="row">
          {canManage && (
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(p)}>
              {t('common.edit')}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon="chevronRight" onClick={() => navigate(`/teams/players/${p.id}`)}>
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
              {t('teams.players.create')}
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
              placeholder={t('teams.players.searchPlaceholder')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <Select
            label={t('teams.fields.currentTeam')}
            value={teamId}
            onChange={(e) => setParams(e.target.value ? { teamId: e.target.value } : {}, { replace: true })}
            options={[
              { value: '', label: t('teams.players.allTeams') },
              ...(teams.data?.items ?? []).map((tm) => ({ value: tm.id, label: `${tm.shortName} · ${tm.fullName}` })),
            ]}
          />
          <div className="grow" />
          <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
            {t('common.refresh')}
          </Button>
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items}
          rowKey={(p) => p.id}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: SORT_KEYS }}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          empty={<EmptyState icon="user" title={search || teamId ? t('teams.players.emptySearch') : t('teams.players.empty')} />}
        />
        {query.data && query.data.totalCount > 0 && (
          <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.totalCount} onPage={setPage} />
        )}
      </Card>
      <PlayerFormModal open={editing !== undefined} player={editing ?? null} onClose={() => setEditing(undefined)} onSubmit={submit} />
    </div>
  );
}
