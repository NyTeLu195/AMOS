import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, LoadingState, PageHeader, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { participantRoots, teamsApi, usePlayers, useTeam, useTeamHistory, useTransfers } from '../api';
import { EntityImage, ImageUploadButton } from '../components/shared';
import { TeamFormModal } from '../components/TeamFormModal';
import { TransferFormModal } from '../components/TransferFormModal';
import { TransfersTable } from '../components/TransfersTable';
import { statusTone, useTeamLabels } from '../labels';
import type { PlayerDto, TeamHistoryDto, TeamRequest, TransferRequest } from '../types';

export function TeamDetailView() {
  const { teamId = '' } = useParams();
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TeamsManage);
  const canTransfer = hasPermission(Permissions.TransfersManage);
  const [editing, setEditing] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const team = useTeam(teamId);
  const history = useTeamHistory(teamId);
  const players = usePlayers({ teamId, page: 1, pageSize: 100 });
  const transfers = useTransfers({ teamId });

  const update = useInvalidatingMutation((body: TeamRequest) => teamsApi.updateTeam(teamId, body), participantRoots);
  const upload = useInvalidatingMutation((file: File) => teamsApi.uploadTeamLogo(teamId, file), participantRoots);
  const transfer = useInvalidatingMutation(teamsApi.recordTransfer, participantRoots);

  if (team.isLoading) return <LoadingState />;
  if (team.error || !team.data) return <ErrorState error={team.error} onRetry={() => void team.refetch()} />;
  const tm = team.data;

  const playerColumns: Column<PlayerDto>[] = [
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
      key: 'position',
      header: t('teams.fields.primaryPosition'),
      sortValue: (p) => labels.position(p.primaryPosition),
      render: (p) => labels.position(p.primaryPosition),
    },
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
  ];

  const historyColumns: Column<TeamHistoryDto>[] = [
    { key: 'tournament', header: t('teams.teams.tournament'), sortValue: (h) => h.tournamentName, render: (h) => <Link to={`/tournaments/${h.tournamentId}`}>{h.tournamentName}</Link> },
    {
      key: 'season',
      header: t('teams.teams.season'),
      sortValue: (h) => h.seasonName,
      render: (h) => <Link to={`/tournaments/${h.tournamentId}/seasons/${h.seasonId}`}>{h.seasonName}</Link>,
    },
  ];

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/teams">{t('teams.sections.teams')}</Link>
        <span aria-hidden="true">/</span>
        <span>{tm.shortName}</span>
      </div>
      <PageHeader
        title={`${tm.shortName} · ${tm.fullName}`}
        subtitle={<span className="mono">{tm.code}</span>}
        actions={
          canManage && (
            <Button icon="edit" onClick={() => setEditing(true)}>
              {t('common.edit')}
            </Button>
          )
        }
      />
      <div className="grid-2">
        <Card
          title={t('teams.teams.profile')}
          actions={canManage && <ImageUploadButton label={t('teams.teams.uploadLogo')} onUpload={(f) => upload.mutateAsync(f)} />}
        >
          <div className="profile">
            <EntityImage path={tm.logoPath} alt={tm.shortName} size={88} />
            <dl className="kv">
              <dt>{t('teams.fields.code')}</dt>
              <dd className="mono">{tm.code}</dd>
              <dt>{t('teams.fields.fullName')}</dt>
              <dd>{tm.fullName}</dd>
              <dt>{t('teams.fields.shortName')}</dt>
              <dd>{tm.shortName}</dd>
              <dt>{t('teams.fields.countryRegion')}</dt>
              <dd>{tm.countryRegion ?? <span className="muted">—</span>}</dd>
              <dt>{t('fields.status')}</dt>
              <dd>
                <Badge tone={statusTone(tm.status)} dot>
                  {labels.teamStatus(tm.status)}
                </Badge>
              </dd>
              <dt>{t('teams.fields.account')}</dt>
              <dd>{tm.accountUserName ? <span className="mono">{tm.accountUserName}</span> : <Badge tone="warning">{t('teams.teams.noAccount')}</Badge>}</dd>
              <dt>{t('teams.fields.description')}</dt>
              <dd className="pre-wrap">{tm.description ?? <span className="muted">—</span>}</dd>
            </dl>
          </div>
          <p className="subtle">{t('teams.teams.historyNotice')}</p>
        </Card>
        <Card title={t('teams.teams.history')} subtitle={t('teams.teams.historyHint')} flush>
          <DataTable
            columns={historyColumns}
            rows={history.data}
            rowKey={(h) => h.seasonId}
            loading={history.isLoading}
            error={history.error}
            onRetry={() => void history.refetch()}
            empty={<EmptyState icon="trophy" title={t('teams.teams.historyEmpty')} />}
          />
        </Card>
      </div>
      <Card title={t('teams.teams.currentPlayers')} subtitle={t('teams.teams.currentPlayersHint')} flush>
        <DataTable
          columns={playerColumns}
          rows={players.data?.items}
          rowKey={(p) => p.id}
          serverPaged={players.data}
          loading={players.isLoading}
          error={players.error}
          onRetry={() => void players.refetch()}
          empty={<EmptyState icon="user" title={t('teams.teams.noPlayers')} />}
        />
      </Card>
      <Card
        title={t('teams.sections.transfers')}
        flush
        actions={
          canTransfer && (
            <Button size="sm" icon="plus" onClick={() => setTransferring(true)}>
              {t('teams.transfers.create')}
            </Button>
          )
        }
      >
        <TransfersTable rows={transfers.data} loading={transfers.isLoading} error={transfers.error} onRetry={() => void transfers.refetch()} />
      </Card>

      <TeamFormModal
        open={editing}
        team={tm}
        onClose={() => setEditing(false)}
        onSubmit={async (body) => {
          await update.mutateAsync(body);
          toast.success(t('teams.teams.updated', { name: body.shortName }));
        }}
      />
      <TransferFormModal
        open={transferring}
        defaultTeamId={teamId}
        onClose={() => setTransferring(false)}
        onSubmit={async (body: TransferRequest) => {
          const r = await transfer.mutateAsync(body);
          toast.success(t('teams.transfers.recorded', { name: r.playerName }));
        }}
      />
    </div>
  );
}
