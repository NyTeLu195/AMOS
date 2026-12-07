import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, BadgeList, Button, Card, DataTable, EmptyState, ErrorState, LoadingState, PageHeader, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePlayerRosters } from '@/features/tournaments/api';
import type { PlayerRosterRow } from '@/features/tournaments/types';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { participantRoots, teamsApi, usePlayer, useTransfers } from '../api';
import { PlayerFormModal } from '../components/PlayerFormModal';
import { asUtc, EntityImage, ImageUploadButton, useDateFormat } from '../components/shared';
import { TransferFormModal } from '../components/TransferFormModal';
import { TransfersTable } from '../components/TransfersTable';
import { statusTone, useTeamLabels } from '../labels';
import type { PlayerRequest } from '../types';

export function PlayerDetailView() {
  const { playerId = '' } = useParams();
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const fmt = useFormat();
  const date = useDateFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.PlayersManage);
  const canTransfer = hasPermission(Permissions.TransfersManage);
  const [editing, setEditing] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const player = usePlayer(playerId);
  const transfers = useTransfers({ playerId });
  const rosters = usePlayerRosters(playerId);

  const update = useInvalidatingMutation((body: PlayerRequest) => teamsApi.updatePlayer(playerId, body), participantRoots);
  const upload = useInvalidatingMutation((file: File) => teamsApi.uploadPlayerAvatar(playerId, file), participantRoots);
  const transfer = useInvalidatingMutation(teamsApi.recordTransfer, participantRoots);

  if (player.isLoading) return <LoadingState />;
  if (player.error || !player.data) return <ErrorState error={player.error} onRetry={() => void player.refetch()} />;
  const p = player.data;

  const rosterColumns: Column<PlayerRosterRow>[] = [
    {
      key: 'season',
      header: t('teams.teams.season'),
      sortValue: (r) => r.seasonName,
      render: (r) => (
        <>
          <Link to={`/tournaments/${r.tournamentId}/seasons/${r.seasonId}?tab=roster`}>{r.seasonName}</Link>
          <div className="table__cell-sub">{r.tournamentName}</div>
        </>
      ),
    },
    { key: 'team', header: t('teams.fields.team'), sortValue: (r) => r.teamShortName, render: (r) => <Link to={`/teams/${r.teamId}`}>{r.teamShortName ?? '—'}</Link> },
    { key: 'type', header: t('teams.fields.memberType'), sortValue: (r) => labels.memberType(r.memberType), render: (r) => labels.memberType(r.memberType) },
    {
      key: 'state',
      header: t('fields.status'),
      sortValue: (r) => `${r.removedAt ? t('teams.players.rosterRemoved') : r.isEligible ? t('teams.players.eligible') : t('teams.players.ineligible')}${r.isSuspended ? ` ${t('teams.players.suspended')}` : ''}`,
      render: (r) => (
        <BadgeList>
          {r.removedAt ? (
            <Badge tone="neutral" title={r.removedReason ?? undefined}>
              {t('teams.players.rosterRemoved')}
            </Badge>
          ) : r.isEligible ? (
            <Badge tone="success">{t('teams.players.eligible')}</Badge>
          ) : (
            <Badge tone="warning" title={r.eligibilityNote ?? undefined}>
              {t('teams.players.ineligible')}
            </Badge>
          )}
          {r.isSuspended && <Badge tone="danger">{t('teams.players.suspended')}</Badge>}
        </BadgeList>
      ),
    },
    {
      key: 'dates',
      header: t('teams.players.rosterPeriod'),
      className: 'nowrap',
      sortValue: (r) => r.addedAt,
      render: (r) => (
        <>
          {fmt.dateTime(asUtc(r.addedAt))}
          {r.removedAt && <div className="table__cell-sub">→ {fmt.dateTime(asUtc(r.removedAt))}</div>}
        </>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/teams/players">{t('teams.sections.players')}</Link>
        <span aria-hidden="true">/</span>
        <span>{p.inGameName}</span>
      </div>
      <PageHeader
        title={p.inGameName}
        subtitle={p.fullName}
        actions={
          <>
            {canTransfer && (
              <Button icon="sync" onClick={() => setTransferring(true)}>
                {t('teams.transfers.create')}
              </Button>
            )}
            {canManage && (
              <Button icon="edit" onClick={() => setEditing(true)}>
                {t('common.edit')}
              </Button>
            )}
          </>
        }
      />
      <Card
        title={t('teams.players.profile')}
        actions={canManage && <ImageUploadButton label={t('teams.players.uploadAvatar')} onUpload={(f) => upload.mutateAsync(f)} />}
      >
        <div className="profile">
          <EntityImage path={p.avatarPath} alt={p.inGameName} size={88} icon="user" round />
          <dl className="kv">
            <dt>{t('teams.fields.inGameName')}</dt>
            <dd className="strong">{p.inGameName}</dd>
            <dt>{t('teams.fields.fullName')}</dt>
            <dd>{p.fullName}</dd>
            <dt>{t('teams.fields.dateOfBirth')}</dt>
            <dd>{date(p.dateOfBirth)}</dd>
            <dt>{t('teams.fields.nationality')}</dt>
            <dd>{p.nationality ?? <span className="muted">—</span>}</dd>
            <dt>{t('teams.fields.primaryPosition')}</dt>
            <dd>{labels.position(p.primaryPosition)}</dd>
            <dt>{t('teams.fields.secondaryPosition')}</dt>
            <dd>{labels.position(p.secondaryPosition)}</dd>
            <dt>{t('teams.fields.currentTeam')}</dt>
            <dd>{p.currentTeamId ? <Link to={`/teams/${p.currentTeamId}`}>{p.currentTeamName}</Link> : <span className="muted">{t('teams.players.freeAgent')}</span>}</dd>
            <dt>{t('fields.status')}</dt>
            <dd>
              <Badge tone={statusTone(p.status)} dot>
                {labels.playerStatus(p.status)}
              </Badge>
            </dd>
          </dl>
        </div>
      </Card>
      <Card title={t('teams.players.rosters')} subtitle={t('teams.players.rostersHint')} flush>
        <DataTable
          columns={rosterColumns}
          rows={rosters.data}
          rowKey={(r) => r.id}
          loading={rosters.isLoading}
          error={rosters.error}
          onRetry={() => void rosters.refetch()}
          empty={<EmptyState icon="clipboard" title={t('teams.players.rostersEmpty')} />}
        />
      </Card>
      <Card title={t('teams.players.transferHistory')} flush>
        <TransfersTable rows={transfers.data} loading={transfers.isLoading} error={transfers.error} onRetry={() => void transfers.refetch()} hidePlayer />
      </Card>

      <PlayerFormModal
        open={editing}
        player={p}
        onClose={() => setEditing(false)}
        onSubmit={async (body) => {
          await update.mutateAsync(body);
          toast.success(t('teams.players.updated', { name: body.inGameName }));
        }}
      />
      <TransferFormModal
        open={transferring}
        player={p}
        onClose={() => setTransferring(false)}
        onSubmit={async (body) => {
          await transfer.mutateAsync(body);
          toast.success(t('teams.transfers.recorded', { name: p.inGameName }));
        }}
      />
    </div>
  );
}
